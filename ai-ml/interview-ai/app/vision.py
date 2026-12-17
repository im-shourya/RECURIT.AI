"""
Interview snapshots: count faces locally with OpenCV's YuNet detector, and
re-encode the image so nothing but pixels is stored.

Presence only: the result is a number. Nothing identifies who a face belongs
to, and no face measurements are stored. Images never leave this server.
Phones are found the same way, locally, with NanoDet-Plus (COCO "cell phone").
Models (opencv_zoo):
  artifacts/face_detection_yunet_2023mar.onnx (MIT)
  artifacts/object_detection_nanodet_2022nov.onnx (Apache-2.0, 3.8MB)
    sha256 4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186
"""

import logging
import os
import threading
from pathlib import Path

# A 1MB JPEG can claim 65k x 65k pixels; cap decoding before cv2 is imported.
os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", str(4_000_000))

log = logging.getLogger("interview_ai.vision")

MODEL = Path(__file__).resolve().parent.parent / "artifacts" / "face_detection_yunet_2023mar.onnx"
MIN_SCORE = 0.8

PHONE_MODEL = Path(__file__).resolve().parent.parent / "artifacts" / "object_detection_nanodet_2022nov.onnx"
# Webcam frames score a phone far lower than close-up photos: phones lying on a lap
# or cut off at the edge scored 0.08-0.24, and the same scene without them <=0.09.
# A hit only flags the snapshot for a person to review, so a false alarm is cheap.
PHONE_SCORE = 0.1
_PHONE_CLASS = 67  # COCO 80-class index of "cell phone"
_SIZE, _STRIDES, _REG_MAX = 416, (8, 16, 32, 64), 7

_detector = None
_detector_lock = threading.Lock()
_phone_net = None
_phone_lock = threading.Lock()


def _get_detector(w: int, h: int):
    """One shared detector (the model loads once). Caller holds _detector_lock."""
    global _detector
    import cv2

    if _detector is None:
        _detector = cv2.FaceDetectorYN.create(str(MODEL), "", (w, h), MIN_SCORE)
    _detector.setInputSize((w, h))
    return _detector


def count_phones(frame) -> int:
    """Phones in a BGR frame (NanoDet-Plus, 416x416 letterbox). Raises on failure."""
    global _phone_net
    import cv2
    import numpy as np

    h, w = frame.shape[:2]
    r = _SIZE / max(h, w)
    nw, nh = max(1, round(w * r)), max(1, round(h * r))
    canvas = np.zeros((_SIZE, _SIZE, 3), np.float32)
    canvas[:nh, :nw] = cv2.resize(frame, (nw, nh))
    canvas = (canvas - np.array([103.53, 116.28, 123.675], np.float32)) / np.array(
        [57.375, 57.12, 58.395], np.float32
    )
    with _phone_lock:  # setInput and forward share state
        if _phone_net is None:
            _phone_net = cv2.dnn.readNet(str(PHONE_MODEL))
        _phone_net.setInput(cv2.dnn.blobFromImage(canvas))
        outs = _phone_net.forward(_phone_net.getUnconnectedOutLayersNames())

    boxes, scores = [], []
    # Output order differs between OpenCV versions: pick by width (80 classes, 4x8 box bins).
    cls_outs = sorted((o for o in outs if o.shape[-1] == 80), key=lambda o: -o.shape[1])
    reg_outs = sorted((o for o in outs if o.shape[-1] == 4 * (_REG_MAX + 1)), key=lambda o: -o.shape[1])
    for stride, cls, reg in zip(_STRIDES, cls_outs, reg_outs):
        cls, reg = cls.reshape(-1, 80)[:, _PHONE_CLASS], reg.reshape(-1, 4, _REG_MAX + 1)
        n = _SIZE // stride
        keep = np.flatnonzero(cls >= PHONE_SCORE)
        if not keep.size:
            continue
        e = np.exp(reg[keep] - reg[keep].max(axis=2, keepdims=True))
        d = (e / e.sum(axis=2, keepdims=True) @ np.arange(_REG_MAX + 1)) * stride
        cx = (keep % n) * stride + 0.5 * (stride - 1)
        cy = (keep // n) * stride + 0.5 * (stride - 1)
        x1, y1 = cx - d[:, 0], cy - d[:, 1]
        boxes += np.column_stack([x1, y1, cx + d[:, 2] - x1, cy + d[:, 3] - y1]).tolist()
        scores += cls[keep].tolist()
    return len(cv2.dnn.NMSBoxes(boxes, scores, PHONE_SCORE, 0.6)) if boxes else 0


def analyse_snapshot(image: bytes) -> tuple[bytes, int | None, int | None] | None:
    """
    (re-encoded JPEG without metadata, face count, phone count) or None if
    unreadable. Each count is None when its own detection fails.
    """
    cleaned = clean_jpeg(image, with_frame=True)
    if cleaned is None:
        return None
    jpeg, faces, frame = cleaned
    try:
        phones = count_phones(frame)
    except Exception as exc:  # a detector failure must not lose the snapshot
        log.warning("phone count failed", extra={"error": str(exc)[:200]})
        phones = None
    return jpeg, faces, phones


def clean_jpeg(image: bytes, with_frame: bool = False):
    """
    (re-encoded JPEG without metadata, face count) or None if unreadable.
    The face count is None when detection itself fails. with_frame adds the
    decoded frame as a third item (used by analyse_snapshot).
    """
    try:
        import cv2
        import numpy as np

        frame = cv2.imdecode(np.frombuffer(image, np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            return None
        ok, encoded = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if not ok:
            return None
    except Exception as exc:  # oversized or corrupt image
        log.warning("snapshot decode failed", extra={"error": str(exc)[:200]})
        return None

    try:
        h, w = frame.shape[:2]
        with _detector_lock:  # setInputSize and detect share state
            detector = _get_detector(w, h)
            _, faces = detector.detect(frame)
        count = 0 if faces is None else len(faces)
    except Exception as exc:  # a detector failure must not lose the snapshot
        log.warning("face count failed", extra={"error": str(exc)[:200]})
        count = None
    return (encoded.tobytes(), count, frame) if with_frame else (encoded.tobytes(), count)


def count_faces(image: bytes) -> int | None:
    """Number of faces, or None when the image cannot be read."""
    cleaned = clean_jpeg(image)
    return cleaned[1] if cleaned else None

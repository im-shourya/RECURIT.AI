"""
Interview snapshots: count faces locally with OpenCV's YuNet detector, and
re-encode the image so nothing but pixels is stored.

Presence only: the result is a number. Nothing identifies who a face belongs
to, and no face measurements are stored. Images never leave this server.
Model: assets/face_detection_yunet_2023mar.onnx (MIT, opencv_zoo).
"""

import logging
import os
import threading
from pathlib import Path

# A 1MB JPEG can claim 65k x 65k pixels; cap decoding before cv2 is imported.
os.environ.setdefault("OPENCV_IO_MAX_IMAGE_PIXELS", str(4_000_000))

log = logging.getLogger("recruit.face_count")

MODEL = Path(__file__).resolve().parent.parent / "assets" / "face_detection_yunet_2023mar.onnx"
MIN_SCORE = 0.8

_detector = None
_detector_lock = threading.Lock()


def _get_detector(w: int, h: int):
    """One shared detector (the model loads once). Caller holds _detector_lock."""
    global _detector
    import cv2

    if _detector is None:
        _detector = cv2.FaceDetectorYN.create(str(MODEL), "", (w, h), MIN_SCORE)
    _detector.setInputSize((w, h))
    return _detector


def clean_jpeg(image: bytes) -> tuple[bytes, int | None] | None:
    """
    (re-encoded JPEG without metadata, face count) or None if unreadable.
    The face count is None when detection itself fails.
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
    return encoded.tobytes(), count


def count_faces(image: bytes) -> int | None:
    """Number of faces, or None when the image cannot be read."""
    cleaned = clean_jpeg(image)
    return cleaned[1] if cleaned else None

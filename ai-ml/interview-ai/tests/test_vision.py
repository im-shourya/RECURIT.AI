"""Snapshot checks: local YuNet face count, NanoDet-Plus phone detection, EXIF removal."""
# tests/phone_cc0.jpg: "Black smartphone in hand (Unsplash)", Wikimedia Commons, CC0. No face.
from pathlib import Path

import cv2
import numpy as np

from app import vision


def jpeg(color=(200, 200, 200)) -> bytes:
    img = np.full((240, 320, 3), color, np.uint8)
    return cv2.imencode(".jpg", img)[1].tobytes()


def test_blank_frame_has_no_face():
    assert vision.count_faces(jpeg()) == 0


def test_unreadable_image_is_none():
    assert vision.count_faces(b"not an image") is None
    assert vision.analyse_snapshot(b"not an image") is None


def test_detector_is_created_once(monkeypatch):
    created = []
    real = cv2.FaceDetectorYN.create
    monkeypatch.setattr(vision, "_detector", None)
    monkeypatch.setattr(
        cv2.FaceDetectorYN, "create", staticmethod(lambda *a: created.append(1) or real(*a))
    )
    assert vision.count_faces(jpeg()) == 0
    assert vision.count_faces(jpeg()) == 0
    assert len(created) == 1


def test_snapshot_is_reencoded_without_metadata():
    raw = jpeg()
    with_exif = raw[:2] + b"\xff\xe1\x00\x10Exif\x00\x00GPS-HERE" + raw[2:]
    cleaned, faces = vision.clean_jpeg(with_exif)
    assert b"GPS-HERE" not in cleaned and faces == 0


def test_blank_image_has_no_phone():
    assert vision.count_phones(np.full((240, 320, 3), 200, np.uint8)) == 0
    _, faces, phones = vision.analyse_snapshot(jpeg())
    assert (faces, phones) == (0, 0)


def test_phone_in_hand_is_found():
    frame = cv2.imread(str(Path(__file__).parent / "phone_cc0.jpg"))
    assert vision.count_phones(frame) >= 1


def test_phone_detector_failure_is_none_and_keeps_the_snapshot(monkeypatch):
    def boom(frame):
        raise RuntimeError("model missing")

    monkeypatch.setattr(vision, "count_phones", boom)
    cleaned, faces, phones = vision.analyse_snapshot(jpeg())
    assert cleaned.startswith(b"\xff\xd8") and phones is None


def test_packaged_models_match_their_checksums():
    import hashlib

    manifest = (Path(__file__).resolve().parent.parent / "artifacts" / "MODELS.md").read_text()
    for model in (vision.MODEL, vision.PHONE_MODEL):
        digest = hashlib.sha256(model.read_bytes()).hexdigest()
        assert f"`{model.name}`" in manifest and digest in manifest, model.name

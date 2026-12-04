"""Phone detection in camera snapshots (local NanoDet-Plus, COCO "cell phone")."""
# tests/phone_cc0.jpg: "Black smartphone in hand (Unsplash)", Wikimedia Commons, CC0. No face.
import io
from pathlib import Path

import numpy as np
import pytest
from fastapi import UploadFile

from app.models.documents import Applicant
from app.routers import interviews
from app.services import face_count, storage_service
from tests.test_interview_ai import _jpeg, _started


def test_blank_image_has_no_phone():
    import cv2

    assert face_count.count_phones(np.full((240, 320, 3), 200, np.uint8)) == 0
    jpeg, faces, phones = face_count.analyse_snapshot(_jpeg())
    assert (faces, phones) == (0, 0)


def test_phone_in_hand_is_found():
    import cv2

    frame = cv2.imread(str(Path(__file__).parent / "phone_cc0.jpg"))
    assert face_count.count_phones(frame) >= 1


def test_phone_detector_failure_is_none_and_keeps_the_snapshot(monkeypatch):
    def boom(frame):
        raise RuntimeError("model missing")

    monkeypatch.setattr(face_count, "count_phones", boom)
    jpeg, faces, phones = face_count.analyse_snapshot(_jpeg())
    assert jpeg.startswith(b"\xff\xd8") and phones is None
    assert face_count.analyse_snapshot(b"not an image") is None


@pytest.mark.asyncio
async def test_phone_raises_event_and_is_stored(applicant, monkeypatch):
    monkeypatch.setattr(storage_service, "is_configured", lambda: True)
    monkeypatch.setattr(storage_service, "upload_snapshot", lambda i, kind, data: f"snapshots/{i}/{kind}-1.jpg")
    monkeypatch.setattr(face_count, "count_phones", lambda frame: 1)
    await _started(applicant, "v-phone")

    await interviews.upload_snapshot("v-phone", UploadFile(io.BytesIO(_jpeg()), filename="s.jpg"), kind="camera")

    iv = (await Applicant.get(applicant.id)).interview
    assert iv.snapshots[0]["phones"] == 1
    assert [e["type"] for e in iv.proctor_events] == ["no_face", "phone_detected"]

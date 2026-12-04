# Packaged models

Both models are pre-trained and used as published. Nothing here is trained or
fine-tuned. They are small enough (4MB together) to ship inside the service, so
production never downloads them. `tests/test_vision.py` fails if a file no longer
matches its checksum below.

| File | Model | Version | Source | Licence | Size | sha256 |
|:--|:--|:--|:--|:--|:--|:--|
| `face_detection_yunet_2023mar.onnx` | YuNet face detector | 2023-03 | [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) | MIT | 227KB | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| `object_detection_nanodet_2022nov.onnx` | NanoDet-Plus-m 416, COCO 80 classes | 2022-11 | [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet) | Apache-2.0 | 3.8MB | `4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186` |

## Inputs and outputs (`app/vision.py`)

- **Input:** one JPEG snapshot, at most 1MB and 4 megapixels (larger images
  are refused before decoding).
- **Preprocessing:** decoded with OpenCV to BGR. YuNet runs at the image's own
  size. NanoDet gets a 416×416 letterbox.
- **YuNet:** a face counts when its score is at least 0.8. Output: the number of
  faces.
- **NanoDet-Plus:** only COCO class 67 ("cell phone"), score at least 0.4, then
  non-maximum suppression at IoU 0.6. Output: the number of phones. The 0.4
  threshold was tuned on public-domain phone-in-hand photos.
- **Re-encoding:** the image is written back to JPEG from pixels, so EXIF and
  other metadata in the upload are never stored.
- Counts are integrity **signals** for a person to review. Nothing identifies
  who a face belongs to, and no face measurements are kept.

## Changing a model

1. Download the new file from its source and check its licence.
2. Replace the file, then update this table (version, size, sha256).
3. Run `pytest`: the checksum test and the detector tests must pass, including
   `test_phone_in_hand_is_found`.
4. Update `THIRD_PARTY_NOTICES.md` at the repository root.

## Hosted models

Text and voice models are not packaged. They are called over HTTPS and chosen
with settings: `GEMINI_MODEL`, `GROQ_MODEL`, `GEMINI_TTS_MODEL`,
`GROQ_STT_MODEL` (see `.env.example`). The optional self-hosted voice
(`requirements-voice.txt`) downloads its Kokoro files on first use and refuses
any file whose sha256 differs from the value pinned in `app/local_voice.py`.

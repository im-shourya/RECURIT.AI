# Third-party notices

RECRUIT.AI is proprietary software, copyright (c) 2026 Shourya Parashar (see
[LICENSE](LICENSE)). It includes and depends on third-party work that remains
the property of its owners and is used under the licences listed here. Nothing
in this repository's LICENSE changes those terms.

Versions are the ones pinned at the time of writing; the lockfiles and
`requirements*.txt` files are the source of truth. Licence identifiers are SPDX
where the package declares one.

## Files included in this repository

These third-party files are committed to the repository itself.

| File | What it is | Source | Owner | Licence | Modified |
|:--|:--|:--|:--|:--|:--|
| `ai-ml/interview-ai/artifacts/face_detection_yunet_2023mar.onnx` | YuNet face-detection model | [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) | Shiqi Yu and the YuNet authors | MIT | No |
| `ai-ml/interview-ai/artifacts/object_detection_nanodet_2022nov.onnx` | NanoDet-Plus object-detection model (used to detect phones) | [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet), based on [NanoDet](https://github.com/RangiLyu/nanodet) | RangiLyu and the NanoDet authors | Apache-2.0 | No |
| `ai-ml/interview-ai/tests/phone_cc0.jpg` | Test photo, "Black smartphone in hand (Unsplash)" (tests only) | Wikimedia Commons | Dedicated to the public domain | CC0-1.0 | Not recorded |
| `frontend/components/ui/*` | UI components created with shadcn/ui (`components.json`) and then edited | [shadcn/ui](https://github.com/shadcn-ui/ui) | shadcn | MIT | Yes |

**Apache-2.0 notice for NanoDet-Plus.** The model is redistributed unmodified
under the Apache License 2.0 (<https://www.apache.org/licenses/LICENSE-2.0>).
It was trained on the COCO dataset; COCO annotations are CC BY 4.0, and the
images belong to their Flickr owners.

**MIT notice** (YuNet, shadcn/ui, and the MIT packages below): permission is
granted under the MIT License, <https://opensource.org/license/mit>. The
copyright notice of each MIT component is kept in its own source distribution.

## Model

Metron, our own text model, is built on [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) by the Qwen team (Apache-2.0), with a fine-tuned LoRA adapter added. It is served with [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT). The training data and its licences are listed in the model card.

## Fonts

Downloaded from Google Fonts by `next/font` at build time and served by this
site.

| Font | Owner | Licence |
|:--|:--|:--|
| Inter | Rasmus Andersson and the Inter project authors | OFL-1.1 |
| JetBrains Mono | JetBrains s.r.o. | OFL-1.1 |

Apple's SF Pro and SF Symbols are **not** included: the interface asks for the
device's system font, and SF Symbols are licensed for Apple platforms only.

## Icons and images

- Interface icons come from **lucide-react** (ISC). Lucide includes icons derived
  from Feather (MIT).
- The RECRUIT.AI logo, app icons (`frontend/public/icon*`, `favicon.ico`,
  `apple-touch-icon.png`) and the social preview image `og-image.png` were
  added to this repository by its owner. How each was made (drawn, or
  generated and with which tool) is not recorded here. The animated pipeline
  on the landing page is drawn in code.

## Frontend dependencies (`frontend/package.json`)

Direct runtime dependencies:

| Package | Version | Licence |
|:--|:--|:--|
| next | 16.5.0 | MIT |
| react, react-dom | 19.2.4 | MIT |
| @radix-ui/react-* (avatar, checkbox, dialog, dropdown-menu, label, popover, progress, scroll-area, select, separator, slider, slot, switch) | various | MIT |
| class-variance-authority | 0.7.1 | Apache-2.0 |
| clsx | 2.1.1 | MIT |
| date-fns | 4.1.0 | MIT |
| figma-squircle | 1.1.0 | MIT |
| framer-motion | 12.38.0 | MIT |
| lucide-react | 0.564.0 | ISC |
| next-themes | 0.4.6 | MIT |
| qrcode.react | 4.2.0 | ISC |
| recharts | 2.15.0 | MIT |
| sonner | 1.7.4 | MIT |
| tailwind-merge | 3.5.0 | MIT |

Across all 144 installed production packages, licences are MIT (116), ISC (15),
Apache-2.0 (6), BSD-3-Clause (3), 0BSD (1), MIT AND ISC (1), plus the two below
that carry conditions:

- **caniuse-lite** (CC-BY-4.0): browser support data by Alexis Deveria,
  <https://caniuse.com>, used by the build tooling. Attribution is given here.
- **@img/sharp-libvips-\*** (LGPL-3.0-or-later): the libvips image library used
  by Next.js image optimisation on the server. It is used as an unmodified,
  dynamically linked prebuilt binary. Source: <https://github.com/libvips/libvips>.

Development tools (TypeScript, ESLint, Tailwind CSS, PostCSS, Vitest) are MIT
or Apache-2.0 and are not shipped to users.

## Backend dependencies (`backend/requirements.txt`)

| Package | Version | Licence |
|:--|:--|:--|
| fastapi | 0.135.3 | MIT |
| uvicorn | 0.42.0 | BSD-3-Clause |
| beanie | 1.30.0 | Apache-2.0 |
| motor | 3.7.1 | Apache-2.0 |
| PyJWT | 2.15.1 | MIT |
| cryptography | 51.0.1 | Apache-2.0 OR BSD-3-Clause |
| bcrypt | 5.0.0 | Apache-2.0 |
| pyotp | 2.9.0 | MIT |
| python-multipart | 0.0.31 | Apache-2.0 |
| pydantic | 2.12.5 | MIT |
| pydantic-settings | 2.14.2 | MIT |
| python-dotenv | 1.2.2 | BSD-3-Clause |
| boto3 | 1.42.81 | Apache-2.0 |
| redis | 6.4.0 | MIT |
| httpx | 0.28.1 | BSD-3-Clause |
| sentry-sdk | 2.77.0 | MIT |

Transitive packages are permissive (MIT, BSD, Apache-2.0, ISC, PSF-2.0,
Unlicense), except **certifi** (MPL-2.0), which is used unmodified as a CA
certificate bundle. Source: <https://github.com/certifi/python-certifi>.

## Interview AI (`ai-ml/interview-ai/requirements.txt`)

| Package | Version | Licence |
|:--|:--|:--|
| fastapi | 0.135.3 | MIT |
| uvicorn | 0.42.0 | BSD-3-Clause |
| pydantic | 2.12.5 | MIT |
| pydantic-settings | 2.14.2 | MIT |
| python-multipart | 0.0.31 | Apache-2.0 |
| httpx | 0.28.1 | BSD-3-Clause |
| opencv-python-headless | 5.1.0.95 | Apache-2.0 (the wheel bundles third-party libraries under their own licences) |
| numpy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 |
| pypdf | 7.2.0 | BSD-3-Clause |
| python-docx | 1.2.0 | MIT |
| e2b | 2.67.1 | MIT |

### Optional local voice (`ai-ml/interview-ai/requirements-voice.txt`)

Not installed by default, and not installed by `render.yaml`.

| Package | Version | Licence |
|:--|:--|:--|
| faster-whisper | 1.2.1 | MIT |
| av (PyAV) | 15.1.0 | BSD-3-Clause; its wheels bundle FFmpeg (LGPL) |
| kokoro-onnx | 0.6.1 | MIT; Kokoro model weights Apache-2.0 |

**kokoro-onnx depends on `phonemizer` and `espeakng-loader`, which bundles the
espeak-ng speech engine. Both are licensed GPL-3.0.** Running them on your own
server is not distribution. Shipping them to someone else, for example in an
on-premises package or a Docker image, brings the GPL's obligations. Review
this before distributing any build with `LOCAL_VOICE` enabled.

## Git Analyzer (`ai-ml/git-analyzer/requirements.txt`)

| Package | Version | Licence |
|:--|:--|:--|
| fastapi | 0.135.3 | MIT |
| uvicorn | 0.42.0 | BSD-3-Clause |
| websockets | 14.2 | BSD-3-Clause |
| SQLAlchemy | 2.0.25 | MIT |
| aiosqlite | 0.19.0 | MIT |
| pydantic | 2.12.5 | MIT |
| httpx | 0.28.1 | BSD-3-Clause |
| python-dotenv | 1.2.2 | BSD-3-Clause |
| google-genai | 3.6.1 | Apache-2.0 |
| slowapi | 0.1.9 | MIT |
| greenlet | 3.5.6 | MIT AND PSF-2.0 |

## External services

These are called over their APIs and are not redistributed. Their own terms
of service apply to each deployment's account: MongoDB Atlas, Redis (Render),
Amazon S3 or another S3-compatible store, Resend, Google Gemini, Groq, Google
and GitHub sign-in, Sentry, Vercel and Render.

## Trademarks

Product names and logos named in this repository (for example Next.js, React,
FastAPI, MongoDB, AWS, Resend, Gemini, Groq, GitHub, Google, Vercel and
Render) are trademarks of their respective owners. Their use here identifies
the technology and does not imply endorsement.

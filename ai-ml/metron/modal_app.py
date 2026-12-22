"""Serve Metron on Modal with llama.cpp: an OpenAI-compatible /v1/chat/completions endpoint.

Not yet deployed or timed. Once only:
  modal secret create metron-api-key LLM_API_KEY=<long random value>
  modal volume create metron-model
  modal volume put metron-model ai-ml/models/v1.0.0/Qwen3.5-4B.Q4_K_M.gguf metron.gguf
Then: modal deploy ai-ml/metron/modal_app.py
Set LLM_BASE_URL=<the url>/v1 and LLM_API_KEY on the interview service.
"""

import os
import subprocess

import modal

app = modal.App("metron")
volume = modal.Volume.from_name("metron-model")
image = modal.Image.from_registry("ghcr.io/ggml-org/llama.cpp:server-cuda", add_python="3.12").entrypoint([])


@app.function(
    image=image,
    gpu="L4",
    volumes={"/model": volume},
    secrets=[modal.Secret.from_name("metron-api-key")],
    # shortcut: one warm container always; a cold start would miss the app's 28 s limit.
    # Set to 0 outside a drive to stay inside the free credit.
    min_containers=1,
    scaledown_window=300,
    max_containers=1,
)
@modal.web_server(8000, startup_timeout=300)
def serve():
    subprocess.Popen(
        ["/app/llama-server", "-m", "/model/metron.gguf", "-c", "16384", "-ngl", "99", "--jinja",
         "--host", "0.0.0.0", "--port", "8000", "--api-key", os.environ["LLM_API_KEY"],
         "--alias", "metron:1.0"]
    )

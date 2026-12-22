#!/bin/sh
# Build the release files and create a DRAFT GitHub release. Publishing is a separate, manual step.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
model="$here/../models/v1.0.0"
[ -f "$model/Qwen3.5-4B.Q4_K_M.gguf" ] || { echo "download the trained model into ai-ml/models/v1.0.0 first"; exit 1; }
! grep -q RESULTS_PENDING "$here/README.md" || { echo "add the test results to README.md first"; exit 1; }
(cd "$model" && shasum -a 256 -c SHA256SUMS)
out="$(mktemp -d)"
split -b 1900m "$model/Qwen3.5-4B.Q4_K_M.gguf" "$out/metron-1.0.0.Q4_K_M.gguf.part-"
(cd "$model" && zip -qr "$out/metron-1.0.0-adapter.zip" adapter)
cp "$here/README.md" "$out/MODEL_CARD.md"
cp "$here/Modelfile" "$here/LICENSE-MODEL" "$out/"
sum="$(shasum -a 256 "$model/Qwen3.5-4B.Q4_K_M.gguf" | cut -d' ' -f1)"
printf '%s  metron-1.0.0.Q4_K_M.gguf\n' "$sum" > "$out/SHA256SUMS"
# --latest=false keeps the app's newest version marked as latest.
gh release create metron-v1.0.0 "$out"/* --draft --latest=false --title "Metron 1.0" --notes-file "$here/RELEASE_NOTES.md"

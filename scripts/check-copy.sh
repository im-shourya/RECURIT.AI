#!/bin/sh
# Fails on words and dashes that make product text read as machine-written.
# Comments, empty-value placeholders ("—") and CSS class names are ignored.
cd "$(dirname "$0")/.." || exit 1
FILES="frontend/app frontend/components backend/app/services/email_templates.py"
WORDS='seamless|cutting-edge|revolutioni[sz]e|unlock|empower|leverage|streamline|game-changer|world-class|holistic|delve|unbiased|in today.s|state-of-the-art|supercharge|next-level'
prose() { grep -rnE "$1" $FILES --include='*.tsx' --include='*.py' \
  | grep -vE '^[^:]+:[0-9]+:\s*(//|\*|/\*|#|\{/\*)' | grep -vE '"—"|'"'—'"'|>—<|^[^:]+:2:'; }
out="$(prose "$WORDS"; prose '—')"
[ -z "$out" ] && exit 0
echo "$out"; echo "Reword these lines (see the banned list in the copy notes)."; exit 1

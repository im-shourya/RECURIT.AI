"""Fail if a Markdown link points at a missing file or heading. Web links are not checked."""

import re
import subprocess
import sys
from pathlib import Path

LINK = re.compile(r"\]\(([^)\s]+)\)")


def text(path: Path) -> str:
    return re.sub(r"```.*?```", "", path.read_text(), flags=re.S)


def anchors(path: Path) -> set[str]:
    """Heading links as GitHub makes them."""
    out, seen = set(), {}
    for title in re.findall(r"^#{1,6} (.+)$", text(path), re.M):
        title = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", title)
        slug = re.sub(r"[^\w\- ]", "", title.strip().lower()).replace(" ", "-")
        n = seen[slug] = seen.get(slug, -1) + 1
        out.add(f"{slug}-{n}" if n else slug)
    return out


files = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "*.md"], capture_output=True, text=True, check=True).stdout.split("\n")
broken = []
for file in (Path(f) for f in files if f and Path(f).exists()):
    for link in LINK.findall(text(file)):
        if re.match(r"[a-z]+:", link):
            continue
        name, _, heading = link.partition("#")
        target = file.parent / name if name else file
        if not target.exists():
            broken.append(f"{file}: {link} (no such file)")
        elif heading and target.suffix == ".md" and heading not in anchors(target):
            broken.append(f"{file}: {link} (no such heading)")
print("\n".join(broken) or "All links work.")
sys.exit(bool(broken))

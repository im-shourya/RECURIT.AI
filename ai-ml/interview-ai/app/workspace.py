"""
The coding workspace: one E2B sandbox (a small cloud VM) per interview's build
phase. The candidate's code only ever runs inside it, never on our servers,
and no secret is ever placed in it.

This service stays stateless: the backend keeps the sandbox id and the
baseline commit and passes them back on every call.

Grading never trusts the candidate's sandbox (they had a shell there): their
diff is applied to a fresh copy of the challenge in a new sandbox with the
internet off, the challenge's own runner files are restored, and only then
are the hidden tests copied in and run.
"""

import asyncio
import json
import logging
import re
import shlex
from functools import lru_cache
from pathlib import Path

from e2b import AsyncSandbox, CommandExitException, SandboxException

from app.config import get_settings

log = logging.getLogger("interview_ai.workspace")

CHALLENGES = Path(__file__).resolve().parent.parent / "challenges"
WORKDIR = "/home/user/repo"
MAX_OUTPUT = 20_000           # bytes of command output kept (cut in the sandbox)
MAX_DIFF = 200_000
MAX_FILE_CHARS = 200_000      # largest file the editor opens or saves
MAX_FILES = 2_000
CREATE_SECONDS = 270          # clone + setup; below the backend's 300 s wait
STEP_SECONDS = 240
RUN_SECONDS = 120
GITHUB_REPO = re.compile(r"^https://github\.com/[\w.-]+/[\w.-]+?(\.git)?/?$")
GIT_REF = re.compile(r"^[\w./-]{1,100}$")
SHA = re.compile(r"^[0-9a-f]{7,40}$")
SKIP = re.compile(r"(^|/)(\.git|node_modules|\.venv|venv|__pycache__)(/|$)")
CLEAN_ENV = "env -i HOME=/home/user PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8"


def enabled() -> bool:
    return bool(get_settings().E2B_API_KEY)


@lru_cache
def starters() -> dict[str, dict]:
    """Ready-made challenges shipped with the service, keyed by id."""
    out = {}
    for spec in sorted(CHALLENGES.glob("*/challenge.json")):
        data = json.loads(spec.read_text(encoding="utf-8"))
        out[spec.parent.name] = data | {"id": spec.parent.name}
    return out


def _grade_dir(starter_id: str) -> Path:
    """Hidden tests live outside git: GRADE_DIR/<id>, else challenges/<id>/grade (gitignored)."""
    root = get_settings().GRADE_DIR
    return Path(root).expanduser() / starter_id if root else CHALLENGES / starter_id / "grade"


def _files(folder: Path) -> list[dict]:
    return [{"path": str(p.relative_to(folder)), "data": p.read_bytes()}
            for p in sorted(folder.rglob("*")) if p.is_file() and not SKIP.search(str(p.relative_to(folder)))]


def _safe(path: str) -> str:
    """A path inside the repo, or ValueError. Never absolute, never .git, never upward."""
    given = Path(path.strip())
    parts = [p for p in given.parts if p != "."]
    if not parts or given.is_absolute() or ".." in parts or ".git" in parts:
        raise ValueError("path must stay inside the repository")
    return f"{WORKDIR}/{'/'.join(parts)}"


async def _open(sandbox_id: str) -> AsyncSandbox:
    return await AsyncSandbox.connect(sandbox_id, api_key=get_settings().E2B_API_KEY)


async def _sh(box: AsyncSandbox, cmd: str, timeout: float = RUN_SECONDS, limit: int = MAX_OUTPUT) -> dict:
    """
    Run one shell command in the repo; a non-zero exit is a result, not an
    error. Output is cut inside the sandbox, so a flood never reaches this
    process's memory; stdout and stderr arrive merged, as in a terminal.
    """
    wrapped = f"bash -o pipefail -c {shlex.quote(f'( {cmd} ) 2>&1 | head -c {limit}')}"
    try:
        r = await box.commands.run(wrapped, cwd=WORKDIR, timeout=timeout)
    except CommandExitException as failed:  # carries stdout and exit_code too
        r = failed
    return {"stdout": r.stdout or "", "stderr": "", "exit_code": r.exit_code}


async def _kill(box: AsyncSandbox) -> None:
    # Shielded: a cancelled request must still not leave a VM running.
    try:
        await asyncio.shield(box.kill())
    except Exception:  # noqa: BLE001 - best effort; the sandbox timeout is the backstop
        log.warning("sandbox kill failed")


async def _checkout(starter: dict | None, repo_url: str, ref: str, minutes: int) -> tuple[AsyncSandbox, dict]:
    """
    A new sandbox holding the challenge, set up and committed as a baseline,
    with the internet switched off afterwards. Returns it and the setup result.
    """
    s = get_settings()
    box = await AsyncSandbox.create(template=s.E2B_TEMPLATE, timeout=minutes * 60,
                                    api_key=s.E2B_API_KEY, metadata={"service": "recruit-workspace"})
    try:
        async with asyncio.timeout(CREATE_SECONDS):
            if starter:
                files = _files(CHALLENGES / starter["id"] / "repo")
                await box.files.write_files([{"path": f"{WORKDIR}/{f['path']}", "data": f["data"]} for f in files])
            else:
                branch = f"--branch {shlex.quote(ref)} " if ref else ""
                # Raises CommandExitException on failure; the sandbox is killed below.
                await box.commands.run(
                    f"git clone --depth 1 {branch}{shlex.quote(repo_url)} {WORKDIR}", timeout=STEP_SECONDS)
            setup = await _sh(box, "test -f setup.sh && bash setup.sh || true", STEP_SECONDS)
            await _sh(box, "git init -q 2>/dev/null; git add -A && git -c user.name=workspace "
                           "-c user.email=workspace@recruit.ai commit -qm baseline --allow-empty")
            # Installs are done: from here the sandbox cannot reach the internet.
            if not s.WORKSPACE_INTERNET:
                await box.update_network({"allow_internet_access": False})
    except BaseException:
        await _kill(box)
        raise
    return box, setup


def _challenge(starter_id: str, repo_url: str, ref: str) -> dict | None:
    starter = starters().get(starter_id) if starter_id else None
    if starter_id and not starter:
        raise ValueError("unknown starter challenge")
    if not starter and not GITHUB_REPO.match(repo_url or ""):
        raise ValueError("repo_url must be a public https://github.com/owner/repo URL")
    if ref and not GIT_REF.match(ref):
        raise ValueError("invalid git ref")
    return starter


async def create(starter_id: str = "", repo_url: str = "", ref: str = "", minutes: int = 0) -> dict:
    """
    The candidate's sandbox: the challenge repo, set up and committed as the
    baseline the final diff is taken against.
    """
    starter = _challenge(starter_id, repo_url, ref)
    minutes = max(1, min(minutes or get_settings().WORKSPACE_MINUTES, get_settings().WORKSPACE_MINUTES))
    box, setup = await _checkout(starter, repo_url, ref, minutes)
    try:
        base = (await _sh(box, "git rev-parse HEAD"))["stdout"].strip()
        readme = f"{WORKDIR}/README.md"
        statement = await box.files.read(readme) if await box.files.exists(readme) else ""
    except BaseException:
        await _kill(box)
        raise
    return {
        "sandbox_id": box.sandbox_id,
        "base_sha": base,
        "statement": statement[:MAX_FILE_CHARS],
        "port": (starter or {}).get("port", 8000),
        "setup_ok": setup["exit_code"] == 0,
    }


async def list_files(sandbox_id: str) -> list[str]:
    box = await _open(sandbox_id)
    out = await _sh(box, "git ls-files -co --exclude-standard", limit=MAX_DIFF)
    return [p for p in out["stdout"].splitlines() if p and not SKIP.search(p)][:MAX_FILES]


async def read_file(sandbox_id: str, path: str) -> str:
    box = await _open(sandbox_id)
    target = _safe(path)
    if (await box.files.get_info(target)).size > MAX_FILE_CHARS:
        raise ValueError("file is too large to open")
    return await box.files.read(target)


async def write_file(sandbox_id: str, path: str, content: str) -> None:
    if len(content) > MAX_FILE_CHARS:
        raise ValueError("file is too large to save")
    box = await _open(sandbox_id)
    await box.files.write(_safe(path), content)


async def run(sandbox_id: str, command: str, timeout: float = RUN_SECONDS) -> dict:
    box = await _open(sandbox_id)
    return await _sh(box, command, min(timeout, RUN_SECONDS))


async def diff(sandbox_id: str, base_sha: str) -> str:
    """Everything changed since the baseline commit (not HEAD: history can be rewritten)."""
    if not SHA.match(base_sha or ""):
        raise ValueError("invalid baseline commit")
    box = await _open(sandbox_id)
    out = await _sh(box, f"git add -A -N . && git --no-pager diff --no-color {base_sha}", limit=MAX_DIFF)
    return out["stdout"]


async def grade(diff_text: str, starter_id: str = "", repo_url: str = "", ref: str = "",
                test_cmd: str = "") -> dict:
    """
    Grade a submission in a fresh sandbox: apply the candidate's diff to a
    clean copy, restore the files the tests depend on, copy the hidden tests
    in, run them with a clean environment and no internet, destroy the sandbox.
    """
    starter = _challenge(starter_id, repo_url, ref)
    if starter:
        test_cmd = starter["grade_cmd"]
        hidden = _files(_grade_dir(starter["id"]))
        if not hidden:
            raise ValueError("this starter's grading tests are not installed")
    if not test_cmd:
        return {"ran": False}
    box, _ = await _checkout(starter, repo_url, ref, minutes=10)
    try:
        await box.files.write("/tmp/candidate.patch", diff_text)
        applied = await _sh(box, "git apply --whitespace=nowarn /tmp/candidate.patch" if diff_text.strip() else "true")
        if starter:
            protect = " ".join(shlex.quote(p) for p in starter.get("protect", []))
            if protect:
                # The runner and the tests' fixtures stay as shipped, whatever the diff did to them.
                await _sh(box, f"git checkout HEAD -- {protect}")
            await box.files.write_files([{"path": f"{WORKDIR}/{f['path']}", "data": f["data"]} for f in hidden])
        out = await _sh(box, f"{CLEAN_ENV} {test_cmd}", RUN_SECONDS)
    finally:
        await _kill(box)
    return {"ran": True, "applied": applied["exit_code"] == 0, "passed": out["exit_code"] == 0,
            **_counts(out["stdout"]), "output": out["stdout"]}


def _counts(text: str) -> dict:
    """Test totals from unittest/Django ("Ran 7 tests ... FAILED (failures=2)") or pytest output."""
    if m := re.search(r"Ran (\d+) tests?", text):
        total = int(m.group(1))
        bad = sum(int(n) for n in re.findall(r"(?:failures|errors)=(\d+)", text))
        return {"total": total, "failed": bad}
    passed = re.search(r"(\d+) passed", text)
    failed = re.search(r"(\d+) (?:failed|error)", text)
    if passed or failed:
        p, f = int(passed.group(1)) if passed else 0, int(failed.group(1)) if failed else 0
        return {"total": p + f, "failed": f}
    return {}


async def preview_url(sandbox_id: str, port: int) -> str:
    box = await _open(sandbox_id)
    return f"https://{box.get_host(port)}"


async def destroy(sandbox_id: str) -> bool:
    try:
        return await AsyncSandbox.kill(sandbox_id, api_key=get_settings().E2B_API_KEY)
    except SandboxException:
        return False

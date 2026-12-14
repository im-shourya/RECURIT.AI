"""The coding workspace, against a fake sandbox: no E2B account or network."""

import pytest
from e2b import CommandExitException
from fastapi.testclient import TestClient

from app import workspace
from app.config import get_settings
from app.main import app

client = TestClient(app)
STARTER = "django-linkup-sessions"
WD = workspace.WORKDIR


class FakeSandbox:
    """Just enough of e2b.AsyncSandbox: an in-memory file system and a command log."""

    live: dict[str, "FakeSandbox"] = {}
    made: list["FakeSandbox"] = []
    outputs: dict[str, tuple[int, str]] = {}  # command substring -> (exit code, output), for every sandbox

    def __init__(self):
        self.sandbox_id = f"sbx-{len(self.made)}"
        self.files = self
        self.commands = self
        self.store: dict[str, bytes | str] = {}
        self.ran: list[str] = []
        self.internet = True
        self.live[self.sandbox_id] = self
        self.made.append(self)

    @classmethod
    async def create(cls, **_):
        return cls()

    @classmethod
    async def connect(cls, sandbox_id, **_):
        return cls.live[sandbox_id]

    def kill(self_or_id, **_):
        """box.kill() on an instance, or AsyncSandbox.kill(sandbox_id) on the class."""
        sid = self_or_id.sandbox_id if isinstance(self_or_id, FakeSandbox) else self_or_id
        return _kill_by_id(sid)

    async def update_network(self, network):
        self.internet = network.get("allow_internet_access", True)

    def get_host(self, port):
        return f"{port}-{self.sandbox_id}.e2b.app"

    # files
    async def write_files(self, entries):
        for e in entries:
            self.store[e["path"]] = e["data"]

    async def write(self, path, data):
        self.store[path] = data

    async def read(self, path):
        data = self.store[path]
        return data.decode() if isinstance(data, bytes) else data

    async def exists(self, path):
        return path in self.store

    async def get_info(self, path):
        return type("Info", (), {"size": len(self.store[path])})()

    # commands
    async def run(self, cmd, cwd=None, timeout=None):
        self.ran.append(cmd)
        if "rev-parse HEAD" in cmd:
            return type("Result", (), {"stdout": "0123456789abcdef\n", "stderr": "", "exit_code": 0})()
        code, out = next(((c, o) for k, (c, o) in self.outputs.items() if k in cmd), (0, ""))
        if code:
            raise CommandExitException(stderr="", stdout=out, exit_code=code, error="exit")
        return type("Result", (), {"stdout": out, "stderr": "", "exit_code": 0})()


async def _kill_by_id(sandbox_id, **_):
    return FakeSandbox.live.pop(sandbox_id, None) is not None


@pytest.fixture
def e2b(monkeypatch, tmp_path):
    FakeSandbox.live.clear()
    FakeSandbox.made.clear()
    FakeSandbox.outputs = {}
    monkeypatch.setattr(get_settings(), "E2B_API_KEY", "e2b_test")
    # The real hidden tests are not in git; grading reads a private copy.
    hidden = tmp_path / STARTER / "accounts"
    hidden.mkdir(parents=True)
    (hidden / "tests_grade.py").write_text("# hidden\n")
    monkeypatch.setattr(get_settings(), "GRADE_DIR", str(tmp_path))
    monkeypatch.setattr(workspace, "AsyncSandbox", FakeSandbox)
    return FakeSandbox


def test_paths_stay_inside_the_repo():
    assert workspace._safe(".env") == f"{WD}/.env"
    assert workspace._safe("./accounts/views.py") == f"{WD}/accounts/views.py"
    for bad in ("/etc/passwd", "../secret", "a/../../b", ".git/config", "", "   "):
        with pytest.raises(ValueError):
            workspace._safe(bad)


def test_starters_are_listed_without_their_grading_details():
    assert workspace.starters()[STARTER]["grade_cmd"]
    r = client.post("/v1/workspace/starters")
    listed = {s["id"]: s for s in r.json()["result"]}
    assert listed[STARTER]["title"] and "grade_cmd" not in listed[STARTER] and "protect" not in listed[STARTER]


def test_the_hidden_tests_are_not_shipped_in_the_repo_folder():
    assert not any("tests_grade" in str(p) for p in (workspace.CHALLENGES / STARTER / "repo").rglob("*"))


def test_without_a_provider_every_workspace_call_is_null():
    r = client.post("/v1/workspace/create", json={"starter_id": STARTER})
    assert r.status_code == 200 and r.json() == {"result": None}


async def test_create_loads_the_starter_commits_a_baseline_and_cuts_the_internet(e2b):
    made = await workspace.create(starter_id=STARTER, minutes=33)
    box = e2b.live[made["sandbox_id"]]
    assert f"{WD}/accounts/views.py" in box.store
    assert not any("tests_grade" in p for p in box.store)
    assert any("setup.sh" in c for c in box.ran) and any("commit" in c for c in box.ran)
    assert box.internet is False
    assert made["base_sha"] == "0123456789abcdef" and made["statement"].startswith("# LinkUp")


async def test_a_failed_setup_never_leaves_a_sandbox_running(e2b, monkeypatch):
    async def boom(*a, **k):
        raise RuntimeError("network down")
    monkeypatch.setattr(FakeSandbox, "update_network", boom)
    with pytest.raises(RuntimeError):
        await workspace.create(starter_id=STARTER)
    assert e2b.made and not e2b.live


def test_only_public_github_repos_can_be_cloned(e2b):
    for url in ("file:///etc", "https://evil.example/x/y", "git@github.com:a/b.git", "https://github.com/a/b;rm -rf /"):
        r = client.post("/v1/workspace/create", json={"repo_url": url})
        assert r.status_code == 400, url


async def test_command_output_is_cut_inside_the_sandbox(e2b):
    made = await workspace.create(starter_id=STARTER)
    e2b.outputs["pytest"] = (1, "1 failed")
    out = await workspace.run(made["sandbox_id"], "pytest")
    assert out == {"stdout": "1 failed", "stderr": "", "exit_code": 1}
    sent = e2b.live[made["sandbox_id"]].ran[-1]
    assert "pipefail" in sent and f"head -c {workspace.MAX_OUTPUT}" in sent


async def test_files_round_trip_and_reject_escapes_and_huge_files(e2b):
    sid = (await workspace.create(starter_id=STARTER))["sandbox_id"]
    await workspace.write_file(sid, "accounts/views.py", "fixed = True\n")
    assert await workspace.read_file(sid, "accounts/views.py") == "fixed = True\n"
    e2b.live[sid].store[f"{WD}/big.log"] = "x" * (workspace.MAX_FILE_CHARS + 1)
    with pytest.raises(ValueError):
        await workspace.read_file(sid, "big.log")
    r = client.post("/v1/workspace/file/read", json={"sandbox_id": sid, "path": "../../etc/passwd"})
    assert r.status_code == 400


async def test_diff_is_against_the_baseline_commit_not_head(e2b):
    sid = (await workspace.create(starter_id=STARTER))["sandbox_id"]
    await workspace.diff(sid, "0123456789abcdef")
    assert "diff --no-color 0123456789abcdef" in e2b.live[sid].ran[-1]
    with pytest.raises(ValueError):
        await workspace.diff(sid, "HEAD; rm -rf /")


async def test_grading_runs_in_a_fresh_offline_sandbox_and_destroys_it(e2b):
    candidate = (await workspace.create(starter_id=STARTER))["sandbox_id"]
    e2b.outputs["tests_grade"] = (1, "Ran 6 tests in 0.01s\n\nFAILED (failures=4)")
    result = await workspace.grade("diff --git a/x b/x\n", starter_id=STARTER)

    grader = e2b.made[-1]
    assert grader.sandbox_id != candidate and grader.sandbox_id not in e2b.live  # destroyed
    assert grader.internet is False
    assert f"{WD}/accounts/tests_grade.py" in grader.store  # hidden tests only here
    assert not any("tests_grade" in p for p in e2b.live[candidate].store)
    sent = " | ".join(grader.ran)
    assert "git apply" in sent and "git checkout HEAD -- manage.py linkup" in sent and "env -i" in sent
    assert result["ran"] and not result["passed"] and result["total"] == 6 and result["failed"] == 4


async def test_grading_refuses_when_the_hidden_tests_are_missing(e2b, monkeypatch, tmp_path):
    monkeypatch.setattr(get_settings(), "GRADE_DIR", str(tmp_path / "empty"))
    with pytest.raises(ValueError):
        await workspace.grade("", starter_id=STARTER)


async def test_preview_and_destroy(e2b):
    sid = (await workspace.create(starter_id=STARTER))["sandbox_id"]
    assert await workspace.preview_url(sid, 8000) == f"https://8000-{sid}.e2b.app"
    assert await workspace.destroy(sid) is True
    assert sid not in e2b.live


def test_test_counts_from_unittest_and_pytest_output():
    assert workspace._counts("Ran 9 tests in 0.01s\n\nOK") == {"total": 9, "failed": 0}
    assert workspace._counts("FAILED (failures=2, errors=1)\nRan 5 tests") == {"total": 5, "failed": 3}
    assert workspace._counts("==== 3 passed, 1 failed in 0.2s ====") == {"total": 4, "failed": 1}
    assert workspace._counts("no tests here") == {}

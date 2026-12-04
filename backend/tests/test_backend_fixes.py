"""Concurrent answers, sent-mail body drop, drive closing, migrations, cascade retry, health."""

import asyncio
from datetime import date, datetime, timedelta, timezone

import pytest

from app import db as dbmod
from app.models.documents import (
    Applicant, Drive, DriveStatus, EmailLogEntry, EmailOutbox, EmailStatus, EmailType,
    Interview, User,
)
from app.models.schemas import InterviewAnswerRequest
from app.routers.interviews import MAX_CLOSING_TURNS, MAX_TRANSCRIPT_ENTRIES, QUESTIONS, submit_answer
from app.services import cascade, email_outbox


async def test_concurrent_answers_are_both_stored(applicant):
    applicant.interview = Interview(
        token="conc", started_at=datetime.now(timezone.utc),
        expires_at=datetime.now(timezone.utc) + timedelta(days=1),
    )
    await applicant.save()

    await asyncio.gather(*(
        submit_answer("conc", InterviewAnswerRequest(answer_text=f"a{i}")) for i in range(2)
    ))

    transcript = (await Applicant.get(applicant.id)).interview.transcript
    assert sorted(t["answer"] for t in transcript) == ["a0", "a1"]
    assert [t["question"] for t in transcript] == [q for _, q in QUESTIONS[:2]]


async def test_answers_stop_at_the_size_guard(applicant):
    applicant.interview = Interview(
        token="full", started_at=datetime.now(timezone.utc),
        # Every question answered and every closing turn used.
        transcript=[{"round": "x", "question": "q", "answer": "a"}] * MAX_TRANSCRIPT_ENTRIES
        + [{"round": "closing", "question": "q", "answer": "a"}] * MAX_CLOSING_TURNS,
    )
    await applicant.save()
    with pytest.raises(Exception) as exc:
        await submit_answer("full", InterviewAnswerRequest(answer_text="more"))
    assert exc.value.status_code == 409


async def test_sent_mail_drops_its_body_but_failed_mail_keeps_it(db, monkeypatch):
    async def ok(**_):
        return "msg-1"
    monkeypatch.setattr("app.services.email_service.send_email", ok)
    row = await email_outbox.enqueue(to_email="a@example.com", subject="s", html="<p>x</p>", text="t")
    await email_outbox.deliver(row.id)
    sent = await EmailOutbox.get(row.id)
    assert sent.status == EmailStatus.SENT and sent.html == "" and sent.text == ""

    async def bad(**_):
        return "failed"
    monkeypatch.setattr("app.services.email_service.send_email", bad)
    row = await email_outbox.enqueue(to_email="a@example.com", subject="s", html="<p>x</p>", text="t")
    await email_outbox.deliver(row.id)
    assert (await EmailOutbox.get(row.id)).html == "<p>x</p>"


async def test_sweeper_closes_expired_drives_only(org, drive):
    drive.apply_deadline = date.today() - timedelta(days=2)
    await drive.save()
    live = Drive(
        org_id=org.id, name="Live", domain="d", task_type=drive.task_type,
        apply_deadline=date.today() + timedelta(days=5), link_token="live-link",
    )
    await live.insert()

    await email_outbox.close_expired_drives()

    assert (await Drive.get(drive.id)).status == DriveStatus.CLOSED
    assert (await Drive.get(live.id)).status == DriveStatus.ACTIVE


async def test_migration_backfills_org_id_and_runs_once(db, org, applicant):
    entry = EmailLogEntry(type=EmailType.RESULT)
    applicant.email_logs.append(entry)
    await applicant.save()
    legacy = EmailOutbox(id=entry.outbox_id, to_email="a@example.com", subject="s", html="h")
    system = EmailOutbox(to_email="sys@example.com", subject="s", html="h")
    await legacy.insert()
    await system.insert()

    database = db["recruit_ai_test"]
    assert await dbmod.run_migrations(database, 0) == len(dbmod.MIGRATIONS)

    assert (await EmailOutbox.get(legacy.id)).org_id == org.id
    assert (await EmailOutbox.get(system.id)).org_id is None

    # Already applied: nothing is touched again.
    await EmailOutbox.find_all().update({"$set": {"org_id": None}})
    await dbmod.run_migrations(database, len(dbmod.MIGRATIONS))
    assert (await EmailOutbox.get(legacy.id)).org_id is None


async def test_org_delete_removes_backfilled_outbox_rows(db, org, applicant):
    entry = EmailLogEntry(type=EmailType.RESULT)
    applicant.email_logs.append(entry)
    await applicant.save()
    await EmailOutbox(id=entry.outbox_id, to_email="a@example.com", subject="s", html="h").insert()

    await dbmod.run_migrations(db["recruit_ai_test"], 0)
    await cascade.delete_organisation(org)

    assert await EmailOutbox.find_all().count() == 0


def test_index_fingerprint_is_stable():
    assert dbmod.index_fingerprint() == dbmod.index_fingerprint()


async def test_org_cascade_retry_after_midway_failure_leaves_nothing(org, owner, applicant, monkeypatch):
    real_find = User.find

    def boom(*a, **k):
        raise RuntimeError("db went away")

    monkeypatch.setattr(User, "find", boom)
    with pytest.raises(RuntimeError):
        await cascade.delete_organisation(org)
    monkeypatch.setattr(User, "find", real_find)

    # The organisation is still there, so the same call can simply be repeated.
    await cascade.delete_organisation(org)
    assert await Applicant.find_all().count() == 0
    assert await User.find_all().count() == 0


async def test_bulk_decision_survives_one_failed_write(org, drive, monkeypatch):
    from fastapi import BackgroundTasks

    from app.models.documents import AuditLog
    from app.routers.applicant_admin import BulkDecisionRequest, bulk_decision

    ids = []
    for i in range(3):
        a = Applicant(drive_id=drive.id, org_id=org.id, name=f"C{i}", email=f"c{i}@example.com",
                      reg_no=f"R{i}", submit_token=f"f-{i}")
        await a.insert()
        ids.append(a.id)

    real = Applicant.find_one
    calls = {"n": 0}

    def flaky(*a, **k):
        q = real(*a, **k)
        calls["n"] += 1
        if calls["n"] == 2:
            async def boom(*_a, **_k):
                raise RuntimeError("write failed")
            q.update = boom
        return q

    monkeypatch.setattr(Applicant, "find_one", flaky)
    tasks = BackgroundTasks()
    res = await bulk_decision(BulkDecisionRequest(applicant_ids=ids, decision="rejected"), tasks, org=org)

    assert res.updated == 2 and len(res.skipped) == 1 and len(tasks.tasks) == 2
    assert await AuditLog.find(AuditLog.org_id == org.id).count() == 2


async def test_health_does_not_expose_failed_mail_count(db, monkeypatch):
    from fastapi import Response

    from app import main

    async def ping():
        return True
    monkeypatch.setattr(main.db, "ping", ping)
    body = await main.health_check(Response())
    assert "failed_emails" not in body["checks"]

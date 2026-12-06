"""
Create a verified owner account with sample drives and applicants for local testing.

Refuses to run unless MONGODB_URL points at this machine, so it can never
write to the hosted database. Writes the login to backend/.local-login
(git-ignored) instead of printing the password.

    MONGODB_URL=mongodb://localhost:27017 MONGODB_DB=recruit_ai_local \
        venv/bin/python -m scripts.seed_local
"""

import asyncio
import secrets
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from app import db
from app.config import get_settings
from app.models.documents import (
    Applicant, ApplicantStatus, Drive, DriveStatus, Interview, Notification,
    NotificationKind, Organisation,
    QuestionLevel, Submission, TaskType, User, UserRole,
)
from app.services.auth_service import hash_password

EMAIL = "owner@example.com"
LOGIN_FILE = Path(__file__).resolve().parent.parent / ".local-login"


async def main() -> None:
    url = get_settings().MONGODB_URL
    if not url.startswith(("mongodb://localhost", "mongodb://127.0.0.1")):
        raise SystemExit("Refusing to seed: MONGODB_URL is not a local database.")

    await db.connect()
    existing = await User.find_one(User.email == EMAIL)
    if existing:
        print(f"{EMAIL} already exists; login is in {LOGIN_FILE}")
        org = await Organisation.get(existing.org_id)
        if not await Drive.find_one(Drive.org_id == org.id):
            await seed_sample_data(org)
        elif await User.find(User.org_id == org.id).count() == 1:
            await seed_team(org)
        if not await Notification.find_one(Notification.org_id == org.id):
            await seed_notifications(org, existing)
        return

    password = secrets.token_urlsafe(12)
    org = Organisation(
        name="Local Test Co", email=EMAIL,
        description="A sample company for trying RECRUIT.AI locally.",
        domain_tags=["Backend", "Frontend", "Data"],
    )
    await org.insert()
    await User(
        org_id=org.id,
        name="Local Owner",
        email=EMAIL,
        password_hash=hash_password(password),
        role=UserRole.OWNER,
        email_verified=True,
    ).insert()

    LOGIN_FILE.write_text(f"email: {EMAIL}\npassword: {password}\n")
    LOGIN_FILE.chmod(0o600)
    print(f"Created {EMAIL}; login written to {LOGIN_FILE}")
    await seed_sample_data(org)
    await seed_notifications(org, await User.find_one(User.email == EMAIL))


async def seed_sample_data(org: Organisation) -> None:
    """Three drives and applicants at every stage, so each dashboard view has something."""
    today = date.today()
    now = datetime.now(timezone.utc)
    drives = [
        Drive(org_id=org.id, name="Backend Engineer", domain="Backend", task_type=TaskType.GITHUB,
              task_description="Build a small REST API with tests and share the repository.",
              question_level=QuestionLevel.INTERMEDIATE, apply_deadline=today + timedelta(days=14),
              task_deadline=today + timedelta(days=21), link_token=secrets.token_urlsafe(8)),
        Drive(org_id=org.id, name="Frontend Intern", domain="Frontend", task_type=TaskType.TASK,
              task_description="Recreate the attached screen as a responsive page.",
              apply_deadline=today + timedelta(days=7), task_deadline=today + timedelta(days=10),
              link_token=secrets.token_urlsafe(8)),
        Drive(org_id=org.id, name="Data Analyst", domain="Data", task_type=TaskType.TASK,
              task_description="Clean the sample dataset and summarise three findings.",
              apply_deadline=today - timedelta(days=10), link_token=secrets.token_urlsafe(8),
              status=DriveStatus.CLOSED, created_at=now - timedelta(days=30), closed_at=now - timedelta(days=9)),
    ]
    for d in drives:
        await d.insert()

    S = ApplicantStatus
    people = [  # (drive index, name, status, skills, total score if interviewed)
        (0, "Aarav Sharma", S.APPLIED, ["Python", "FastAPI"], None),
        (0, "Diya Patel", S.TASK_SENT, ["Go", "PostgreSQL"], None),
        (0, "Kabir Mehta", S.SUBMITTED, ["Python", "Django"], None),
        (0, "Ananya Iyer", S.INTERVIEW_SENT, ["Node.js", "MongoDB"], None),
        (0, "Rohan Gupta", S.INTERVIEWED, ["Python", "Redis"], 82),
        (0, "Meera Nair", S.INTERVIEWED, ["Java", "Spring"], 64),
        (0, "Vihaan Reddy", S.SELECTED, ["Python", "AWS"], 91),
        (0, "Ishaan Joshi", S.REJECTED, ["PHP"], 38),
        (1, "Saanvi Kapoor", S.APPLIED, ["React", "CSS"], None),
        (1, "Arjun Verma", S.APPLIED, ["Vue"], None),
        (1, "Tara Singh", S.SUBMITTED, ["React", "TypeScript"], None),
        (1, "Neel Bose", S.INTERVIEWED, ["Next.js", "Tailwind"], 76),
        (2, "Riya Das", S.SELECTED, ["SQL", "Pandas"], 88),
        (2, "Aditya Rao", S.REJECTED, ["Excel"], 45),
        (2, "Kavya Menon", S.REJECTED, ["Python", "Tableau"], 59),
    ]
    reached = {s: i for i, s in enumerate([S.APPLIED, S.TASK_SENT, S.SUBMITTED, S.INTERVIEW_SENT, S.INTERVIEWED])}
    for n, (di, name, status, skills, score) in enumerate(people):
        drive = drives[di]
        stage = reached.get(status, 4)
        a = Applicant(
            drive_id=drive.id, org_id=org.id, name=name,
            email=name.lower().replace(" ", ".") + "@example.com",
            reg_no=f"R{2400 + n}", submit_token=secrets.token_urlsafe(16), skills=skills, primary_domain=drive.domain, status=status,
            applied_at=now - timedelta(days=12 - n % 10, hours=n),
        )
        if stage >= 2:
            a.submission = Submission(
                github_url=f"https://github.com/example/{name.split()[0].lower()}-task"
                if drive.task_type == TaskType.GITHUB else "",
                description="Followed the brief; notes on trade-offs are in the README.",
                submitted_at=a.applied_at + timedelta(days=2),
            )
        if stage >= 3:
            a.interview = Interview(token=secrets.token_urlsafe(16), expires_at=now + timedelta(days=5))
        if score is not None:
            parts = [min(100, score + 6), score, max(0, score - 6)]
            a.interview.started_at = a.applied_at + timedelta(days=4)
            a.interview.ended_at = a.interview.started_at + timedelta(minutes=18)
            a.interview.score_intro, a.interview.score_project, a.interview.score_domain = parts
            a.interview.total_score = score
            a.interview.score_source = "ai"
            a.interview.ai_feedback = {
                "intro": {"reason": "Clear, structured introduction tied to the role."},
                "project": {"reason": "Explained the main design choice and one trade-off."},
                "domain": {"reason": "Solid on fundamentals; thinner on scaling questions."},
            }
            a.interview.transcript = [
                {"round": "intro", "question": "Tell me about yourself and why this role.",
                 "answer": f"I'm {name.split()[0]}, I've been building {skills[0]} projects for two years."},
                {"round": "project", "question": "Walk me through the task you submitted.",
                 "answer": "I kept the API small, added tests first, and documented the edge cases."},
                {"round": "domain", "question": f"How would you scale a {drive.domain.lower()} service under load?",
                 "answer": "Cache hot reads, move slow work to a queue, and measure before changing anything."},
            ]
        await a.insert()
    print(f"Added {len(drives)} drives and {len(people)} applicants")
    await seed_team(org)


async def seed_team(org: Organisation) -> None:
    """Teammates in each role and state, so the Team page has rows to show."""
    now = datetime.now(timezone.utc)
    team = [  # (name, role, accepted invite, last sign-in days ago)
        ("Priya Shah", UserRole.ADMIN, True, 0),
        ("Dev Malhotra", UserRole.ADMIN, True, 3),
        ("Nisha Rao", UserRole.MEMBER, True, 12),
        ("Omar Khan", UserRole.MEMBER, False, None),
    ]
    for name, role, accepted, days in team:
        await User(
            org_id=org.id, name=name, email=name.lower().replace(" ", ".") + "@example.com",
            role=role, email_verified=accepted,
            # A pending invitation has no password yet, exactly as the app makes it.
            password_hash=hash_password(secrets.token_urlsafe(16)) if accepted else None,
            last_login_at=now - timedelta(days=days) if days is not None else None,
            created_at=now - timedelta(days=40 - len(name)),
        ).insert()
    print(f"Added {len(team)} teammates")


async def seed_notifications(org: Organisation, owner: User) -> None:
    """A few bell notifications, the older ones already read by the owner."""
    now = datetime.now(timezone.utc)
    K = NotificationKind
    items = [  # (kind, title, body, minutes ago, read)
        (K.APPLICATION_RECEIVED, "New application", "Aarav Sharma applied to Backend Engineer.", 12, False),
        (K.INTERVIEW_COMPLETED, "Interview completed", "Rohan Gupta finished the Backend Engineer interview.", 95, False),
        (K.SUBMISSION_RECEIVED, "Task submitted", "Tara Singh submitted the Frontend Intern task.", 60 * 20, True),
        (K.APPLICATION_RECEIVED, "New application", "Saanvi Kapoor applied to Frontend Intern.", 60 * 48, True),
    ]
    for kind, title, body, minutes, read in items:
        await Notification(
            org_id=org.id, kind=kind, title=title, body=body, link="/dashboard/applicants",
            read_by=[owner.id] if read else [], created_at=now - timedelta(minutes=minutes),
        ).insert()
    print(f"Added {len(items)} notifications")


if __name__ == "__main__":
    asyncio.run(main())

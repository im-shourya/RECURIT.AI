"""
RECRUIT.AI — Database Connection
Motor client and Beanie initialisation.

Motor is async and holds its own connection pool, so there is no per-request
session to open and close: documents are fetched through the model classes
directly.
"""

import hashlib
import logging
from datetime import timezone
from typing import Optional

from beanie import init_beanie
from motor.motor_asyncio import AsyncIOMotorClient

from app.config import get_settings
from app.models.documents import ALL_DOCUMENTS

settings = get_settings()
log = logging.getLogger("recruit.db")

_client: Optional[AsyncIOMotorClient] = None

# True on a replica set (Atlas), where multi-document transactions work.
transactions_supported = False


def get_client() -> AsyncIOMotorClient:
    """The process-wide Motor client."""
    if _client is None:
        raise RuntimeError("MongoDB client is not initialised; call connect() first")
    return _client


async def connect() -> None:
    """
    Open the connection pool and register the document models.

    init_beanie also creates the indexes declared on each model. That is the
    closest thing MongoDB has to running a migration, and it is why the
    uniqueness rules that used to be table constraints still hold: they are
    now unique indexes, created here on every boot.
    """
    global _client, transactions_supported

    _client = AsyncIOMotorClient(
        settings.MONGODB_URL,
        uuidRepresentation="standard",
        # Datetimes read back aware (UTC), so they compare with now(utc).
        tz_aware=True,
        tzinfo=timezone.utc,
        serverSelectionTimeoutMS=settings.MONGODB_TIMEOUT_MS,
    )

    database = _client[settings.MONGODB_DB]
    state = await database[STATE_COLLECTION].find_one({"_id": "state"}) or {}
    # Index work only runs when the declared indexes changed since last boot.
    fingerprint = index_fingerprint()
    reindex = state.get("indexes") != fingerprint
    if reindex:
        await drop_superseded_indexes(database)
    await init_beanie(
        database=database, document_models=ALL_DOCUMENTS, skip_indexes=not reindex
    )
    await database[STATE_COLLECTION].update_one(
        {"_id": "state"}, {"$set": {"indexes": fingerprint}}, upsert=True
    )
    try:
        transactions_supported = "setName" in await database.command("hello")
    except Exception:
        transactions_supported = False
    log.info("connected to MongoDB", extra={"database": settings.MONGODB_DB})


# Indexes a model used to declare and no longer does. init_beanie only ever
# creates indexes, so without this a retired unique index keeps enforcing its
# rule in every existing deployment.
SUPERSEDED_INDEXES = {
    # Email was unique across the whole deployment, which stopped anyone
    # belonging to two organisations. Now unique per organisation.
    "users": ["email_1"],
    # Single-field org_id indexes, now prefixes of org-first compound indexes.
    "drives": ["org_id_1"],
    "applicants": ["org_id_1"],
    # A plain created_at index, replaced by a TTL index on the same key that
    # gives the audit log a retention period.
    "audit_log": ["created_at_-1", "org_id_1"],
}


async def drop_superseded_indexes(database) -> None:
    """Drop retired indexes that are still present. Safe to run on every boot."""
    for collection, names in SUPERSEDED_INDEXES.items():
        try:
            existing = await database[collection].index_information()
        except Exception as exc:
            log.error(
                "could not read indexes",
                extra={"collection": collection, "error": type(exc).__name__},
            )
            continue
        for name in names:
            if name in existing:
                await database[collection].drop_index(name)
                log.info("dropped superseded index", extra={"collection": collection, "index": name})


STATE_COLLECTION = "schema_migrations"


def index_fingerprint() -> str:
    """Changes whenever a declared (or retired) index changes.

    Indexes must be declared in Settings.indexes: Indexed() fields are not covered.
    """
    declared = [
        f"{d.__name__}:{m.document}"
        for d in ALL_DOCUMENTS
        for m in getattr(d.Settings, "indexes", [])
    ]
    return hashlib.sha256(repr((sorted(declared), SUPERSEDED_INDEXES)).encode()).hexdigest()


async def _backfill_outbox_org_id(database) -> None:
    """
    Older outbox rows were written without org_id, so deleting an organisation
    could not find them. Derive it from the applicant whose email log names the
    row. Rows no applicant owns are system mail (resets, invites) and stay.
    """
    async for applicant in database["applicants"].find(
        {"email_logs.outbox_id": {"$exists": True}}, {"org_id": 1, "email_logs.outbox_id": 1}
    ):
        ids = [e["outbox_id"] for e in applicant["email_logs"] if e.get("outbox_id")]
        await database["email_outbox"].update_many(
            {"_id": {"$in": ids}, "org_id": None}, {"$set": {"org_id": applicant["org_id"]}}
        )


# Append only: a migration's position is its version number. Every migration
# must be idempotent: the version is stored only after all succeed, so a crash
# reruns them.
MIGRATIONS = [_backfill_outbox_org_id]


async def run_migrations(database, applied: int) -> int:
    """Run migrations newer than `applied`; returns the new version."""
    for number, migration in enumerate(MIGRATIONS, start=1):
        if number > applied:
            await migration(database)
            log.info("migration applied", extra={"migration": migration.__name__})
    return len(MIGRATIONS)


async def migrate() -> None:
    """Run pending migrations; meant for a background task so boot stays fast. Never raises."""
    try:
        database = _client[settings.MONGODB_DB]
        state = await database[STATE_COLLECTION].find_one({"_id": "state"}) or {}
        version = await run_migrations(database, state.get("version", 0))
        await database[STATE_COLLECTION].update_one(
            {"_id": "state"}, {"$set": {"version": version}}, upsert=True
        )
    except Exception as exc:
        log.error("migration failed", extra={"error": type(exc).__name__})


async def disconnect() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None


async def ping() -> bool:
    """True when the server answers. Used by the health check."""
    if _client is None:
        return False
    await _client.admin.command("ping")
    return True

"""
Analyses are kept ANALYSIS_RETENTION_DAYS (default 30), then deleted with all
their rows. The backend keeps the summary it needs, so nothing is lost there.
"""
import asyncio
import os
from datetime import datetime, timedelta

from sqlalchemy import delete, select

import app.models.schemas  # noqa: F401  registers every table on Base.metadata
from app.db.database import Base, engine
from app.utils.logger import get_logger

logger = get_logger(__name__)
DAY_SECONDS = 24 * 60 * 60


def retention_days() -> int:
    return int(os.getenv("ANALYSIS_RETENTION_DAYS", "30"))


async def purge_old_analyses(days: int | None = None) -> int:
    """Delete repositories analysed more than `days` ago, children first. Returns how many."""
    cutoff = datetime.utcnow() - timedelta(days=retention_days() if days is None else days)
    repos = Base.metadata.tables["repositories"]
    async with engine.begin() as conn:
        ids = [row[0] for row in await conn.execute(select(repos.c.id).where(repos.c.analyzed_at < cutoff))]
        if not ids:
            return 0
        for table in reversed(Base.metadata.sorted_tables):
            if "repo_id" in table.c:
                await conn.execute(delete(table).where(table.c.repo_id.in_(ids)))
        await conn.execute(delete(repos).where(repos.c.id.in_(ids)))
    logger.info(f"Deleted {len(ids)} analyses older than the retention period")
    return len(ids)


async def run_daily() -> None:
    """Purge now, then once a day. Failures are logged and retried next day."""
    while True:
        try:
            await purge_old_analyses()
        except Exception as exc:  # a failed purge must not stop the service
            logger.error(f"Analysis retention purge failed: {type(exc).__name__}")
        await asyncio.sleep(DAY_SECONDS)

"""Analyses older than the retention period are deleted with all their rows."""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import create_async_engine

from app.db import retention
from app.db.database import Base
from app.models.schemas import AnalysisSummary, Repository, TechStack


@pytest.mark.asyncio
async def test_old_analyses_are_purged_with_their_rows(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/r.db")
    monkeypatch.setattr(retention, "engine", engine)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        now = datetime.utcnow()
        for rid, age in (("old", 31), ("new", 2)):
            await conn.execute(Repository.__table__.insert().values(
                id=rid, repo_url=f"https://github.com/x/{rid}", owner="x", name=rid,
                analyzed_at=now - timedelta(days=age)))
            await conn.execute(AnalysisSummary.__table__.insert().values(
                repo_id=rid, summary="s", purpose="p", architecture_pattern="a", data_flow="d"))
            await conn.execute(TechStack.__table__.insert().values(id=f"t-{rid}", repo_id=rid, name="Python", category="language"))

    assert await retention.purge_old_analyses(30) == 1
    async with engine.connect() as conn:
        assert [r[0] for r in await conn.execute(select(Repository.id))] == ["new"]
        assert (await conn.execute(select(func.count()).select_from(TechStack))).scalar() == 1
        assert (await conn.execute(select(func.count()).select_from(AnalysisSummary))).scalar() == 1
    assert await retention.purge_old_analyses(30) == 0
    await engine.dispose()


def test_retention_defaults_to_30_days(monkeypatch):
    monkeypatch.delenv("ANALYSIS_RETENTION_DAYS", raising=False)
    assert retention.retention_days() == 30

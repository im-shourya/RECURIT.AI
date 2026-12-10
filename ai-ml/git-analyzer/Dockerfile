# GitHub repository analyser. Build: docker build -t recruit-ai-git-analyzer ai-ml/git-analyzer
# Python 3.11: the pinned SQLAlchemy does not run on 3.13. SQLite is written to /srv.
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8000
WORKDIR /srv

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

RUN useradd --system --uid 10001 --no-create-home appuser && chown appuser /srv
USER appuser

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]

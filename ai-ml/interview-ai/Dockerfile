# Interview AI service. Build: docker build -t recruit-ai-interview ai-ml/interview-ai
# Local speech (requirements-voice.txt) is not installed; it needs ~800MB RAM.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8000
WORKDIR /srv

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app
COPY artifacts ./artifacts
COPY challenges ./challenges

RUN useradd --system --uid 10001 --no-create-home appuser && chown appuser /srv
USER appuser

EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]

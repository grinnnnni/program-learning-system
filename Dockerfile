# CodeFlow — 화면(React) + 분석 서버(FastAPI)를 이미지 하나로 묶는다.
#   docker build -t codeflow .
#   docker run -p 8000:8000 codeflow        → http://localhost:8000
# 환경 변수: PORT(기본 8000), DATABASE_URL 또는 CODEFLOW_DATABASE_URL(없으면 컨테이너 안 SQLite)

# ---------- 1) 화면 빌드 ----------
FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---------- 2) 분석 서버 ----------
FROM python:3.12-slim AS app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/home/app
RUN useradd --create-home --uid 10001 app && mkdir /app && chown app:app /app
WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install -r requirements.txt

COPY --chown=app:app backend/app ./app
COPY --chown=app:app backend/samples ./samples
COPY --chown=app:app --from=web /web/dist ./static

USER app
# Tree-sitter 문법을 이미지 안에 미리 받아 둔다 (서버 시작 시 다운로드 없음)
RUN python -c "from app.analysis.tsutil import prefetch; print('grammars:', prefetch())"

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/v1/health', timeout=4)"
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]

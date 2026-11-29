"""CodeFlow API 서버

실행: uvicorn app.main:app --reload --port 8000
문서: http://localhost:8000/docs
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from .analysis.tsutil import prefetch
from .api.projects import router as projects_router
from .config import settings
from .db import engine, init_db

logging.basicConfig(level=logging.INFO)
_state: dict = {}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    try:
        _state["parsers"] = prefetch()
    except Exception as e:  # noqa: BLE001 — 파서 다운로드 실패 시에도 서버는 뜬다
        _state["parsers"] = []
        _state["parser_error"] = str(e)
    yield


app = FastAPI(title="CodeFlow API", version="0.2.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])
app.add_middleware(GZipMiddleware, minimum_size=2048)
app.include_router(projects_router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["system"])
def health():
    return {
        "status": "ok",
        "database": engine.dialect.name,
        "parsers": _state.get("parsers", []),
        "parserError": _state.get("parser_error"),
        "languages": ["Java (Spring MVC, Spring Data JPA)", "JSP/HTML", "MyBatis XML", "JavaScript", "TypeScript",
                      "React (JSX/TSX)", "Express", "NestJS", "Next.js API", "Prisma", "Mongoose", "TypeORM", "SQL"],
    }

"""CodeFlow API 서버

실행: uvicorn app.main:app --reload --port 8000
문서: http://localhost:8000/docs
"""
import logging
import mimetypes
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse

from .analysis.tsutil import prefetch
from .ai.ask import AskError, ai_status
from .ai.learn import LearnRequest, learn
from .api.projects import router as projects_router
from .config import settings
from .db import engine, init_db

logging.basicConfig(level=logging.INFO)
mimetypes.add_type("font/woff2", ".woff2")  # 글꼴 파일을 올바른 형식으로 보낸다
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


@app.get("/api/v1/ai/status", tags=["system"])
def ai_status_endpoint():
    """AI 질문 사용 가능 여부 (키가 없으면 enabled=false)"""
    return ai_status()


@app.post("/api/v1/ai/learn", tags=["system"])
def ai_learn_endpoint(req: LearnRequest):
    """AI 학습: 질문(+ 고른 코드)으로 프롬프트를 만들어 Claude에게 묻고 답만 돌려준다"""
    try:
        return learn(req)
    except AskError as e:
        raise HTTPException(503 if not ai_status()["enabled"] else 502, str(e)) from e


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


# ---------------------------------------------------------------------------
# 화면(빌드된 React 앱) 함께 제공 — Docker 이미지 / 배포용.
# /api 가 아닌 경로는 파일이 있으면 그 파일, 없으면 index.html (클라이언트 라우팅: /v2/syntax 등)
# ---------------------------------------------------------------------------
_static = settings.static_dir.resolve()
if (_static / "index.html").is_file():
    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404)
        target = (_static / full_path).resolve()
        if full_path and target.is_file() and target.is_relative_to(_static):
            # 해시가 붙은 빌드 파일은 오래 캐시
            cache = "public, max-age=31536000, immutable" if full_path.startswith("assets/") else "public, max-age=604800" if full_path.startswith("fonts/") else "no-cache"
            return FileResponse(target, headers={"Cache-Control": cache})
        return FileResponse(_static / "index.html", headers={"Cache-Control": "no-cache"})

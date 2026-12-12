"""/api/v1/projects — 프로젝트 등록(업로드 · ZIP · 붙여넣기 · GitHub · 샘플), 분석 상태, 결과, 파일, 심볼 검색"""
import hashlib
import re

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .. import models
from ..config import settings
from ..db import get_db
from ..ai.ask import AskError, ai_status, ask_project
from ..schemas import AskRequest, FileDetail, FileInfo, GithubRequest, PasteRequest, ProjectSummary
from ..services import projects as svc

router = APIRouter(prefix="/projects", tags=["projects"])


_KEY_RE = re.compile(r"^[A-Za-z0-9-]{16,128}$")


def owner_of(x_client_key: str | None = Header(default=None)) -> str | None:
    """브라우저마다 다른 키(X-Client-Key)를 해시해 프로젝트 소유자로 쓴다. 키 자체는 저장하지 않는다."""
    if not x_client_key or not _KEY_RE.match(x_client_key):
        return None
    return hashlib.sha256(x_client_key.encode()).hexdigest()


def _get(db: Session, project_id: int, owner: str | None) -> models.Project:
    p = db.get(models.Project, project_id)
    # 다른 브라우저의 프로젝트는 존재 여부도 알리지 않는다
    if p is None or (p.owner_key is not None and p.owner_key != owner):
        raise HTTPException(404, "프로젝트를 찾을 수 없습니다.")
    return p


@router.get("", response_model=list[ProjectSummary])
def list_projects(db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    shared = models.Project.owner_key.is_(None)
    visible = shared if owner is None else or_(models.Project.owner_key == owner, shared)
    rows = db.scalars(select(models.Project).where(visible).order_by(models.Project.id.desc()).limit(100)).all()
    return [svc.summary(p) for p in rows]


@router.get("/samples")
def list_samples():
    return [{"id": k, **v} for k, v in svc.SAMPLES.items() if svc.sample_dir_exists(k)]


@router.post("/samples/{sample_id}", response_model=ProjectSummary, status_code=202)
def create_from_sample(sample_id: str, bg: BackgroundTasks, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    if not svc.sample_dir_exists(sample_id):
        raise HTTPException(404, "샘플을 찾을 수 없습니다.")
    p = svc.create_project(db, svc.SAMPLES[sample_id]["name"], "sample", owner=owner)
    bg.add_task(svc.run_analysis, p.id, svc.sample_items(sample_id))
    return svc.summary(p)


@router.post("/upload", response_model=ProjectSummary, status_code=202)
async def upload(
    bg: BackgroundTasks,
    files: list[UploadFile] = File(..., description="소스 파일들 또는 .zip"),
    paths: list[str] = Form(default=[], description="files와 같은 순서의 상대 경로 (폴더 업로드 시)"),
    name: str = Form(default="업로드한 프로젝트"),
    db: Session = Depends(get_db),
    owner: str | None = Depends(owner_of),
):
    if len(files) > settings.max_files * 2:
        raise HTTPException(413, f"파일이 너무 많습니다 (최대 {settings.max_files}개).")
    uploads: list[tuple[str, bytes]] = []
    total = 0
    for i, f in enumerate(files):
        data = await f.read()
        total += len(data)
        if total > settings.max_archive_bytes:
            raise HTTPException(413, "업로드 용량이 너무 큽니다.")
        uploads.append((paths[i] if i < len(paths) and paths[i] else (f.filename or f"file{i}"), data))
    is_zip = any(pth.lower().endswith(".zip") for pth, _ in uploads)
    try:
        items = svc.items_from_uploads(uploads)
    except Exception:  # noqa: BLE001
        raise HTTPException(400, "ZIP 파일을 읽을 수 없습니다.")
    p = svc.create_project(db, name, "zip" if is_zip else "upload", owner=owner)
    bg.add_task(svc.run_analysis, p.id, items)
    return svc.summary(p)


@router.post("/paste", response_model=ProjectSummary, status_code=202)
def paste(req: PasteRequest, bg: BackgroundTasks, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    p = svc.create_project(db, req.name, "paste", owner=owner)
    bg.add_task(svc.run_analysis, p.id, [(f.path, f.content) for f in req.files])
    return svc.summary(p)


@router.post("/github", response_model=ProjectSummary, status_code=202)
def from_github(req: GithubRequest, bg: BackgroundTasks, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    parsed = svc.parse_github(req.url)
    if parsed is None:
        raise HTTPException(400, "https://github.com/소유자/저장소 형식의 저장소 주소를 입력하세요.")
    gh_owner, repo, branch = parsed
    p = svc.create_project(db, f"{gh_owner}/{repo}", "github", req.url, owner=owner)
    token = req.token.get_secret_value().strip() if req.token else None
    bg.add_task(svc.run_analysis, p.id, None, (gh_owner, repo, req.branch or branch, token or None))
    return svc.summary(p)


@router.get("/{project_id}", response_model=ProjectSummary)
def get_project(project_id: int, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    return svc.summary(_get(db, project_id, owner))


@router.get("/{project_id}/analysis")
def get_analysis(project_id: int, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    """화면에 필요한 분석 결과 전체 (프론트 Project 모델과 같은 구조, 파일 내용 포함)"""
    p = _get(db, project_id, owner)
    if p.status != "DONE":
        raise HTTPException(409, f"분석이 끝나지 않았습니다 (상태: {p.status}).")
    data = svc.analysis_payload(db, p)
    if data is None:
        raise HTTPException(404, "분석 결과가 없습니다.")
    return JSONResponse(data)


@router.post("/{project_id}/analyze", response_model=ProjectSummary, status_code=202)
def reanalyze(project_id: int, bg: BackgroundTasks, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    p = _get(db, project_id, owner)
    if p.status == "RUNNING":
        raise HTTPException(409, "이미 분석 중입니다.")
    p.status = "PENDING"
    db.commit()
    bg.add_task(svc.run_analysis, p.id)
    return svc.summary(p)


@router.get("/{project_id}/files", response_model=list[FileInfo])
def list_files(project_id: int, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    _get(db, project_id, owner)
    rows = db.scalars(select(models.ProjectFile).where(models.ProjectFile.project_id == project_id).order_by(models.ProjectFile.path)).all()
    return [FileInfo(id=f.id, path=f.path, language=f.language, layer=f.layer, size=f.size) for f in rows]


@router.get("/{project_id}/files/{file_id}", response_model=FileDetail)
def get_file(project_id: int, file_id: int, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    _get(db, project_id, owner)
    f = db.get(models.ProjectFile, file_id)
    if f is None or f.project_id != project_id:
        raise HTTPException(404, "파일을 찾을 수 없습니다.")
    return FileDetail(id=f.id, path=f.path, language=f.language, layer=f.layer, size=f.size, content=f.content)


@router.get("/{project_id}/symbols")
def search_symbols(project_id: int, q: str = "", kind: str | None = None, limit: int = 50, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    """함수 · 클래스 · 컴포넌트 검색"""
    _get(db, project_id, owner)
    stmt = select(models.CodeSymbol).where(models.CodeSymbol.project_id == project_id)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(models.CodeSymbol.symbol_name.ilike(like), models.CodeSymbol.symbol_key.ilike(like)))
    if kind:
        stmt = stmt.where(models.CodeSymbol.symbol_type == kind)
    rows = db.scalars(stmt.limit(min(limit, 200))).all()
    return [{"id": s.symbol_key, "kind": s.symbol_type, "name": s.symbol_name, "file": s.file_path,
             "start": s.start_line, "end": s.end_line, "layer": s.layer} for s in rows]


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: int, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    p = _get(db, project_id, owner)
    db.delete(p)
    db.commit()


@router.post("/{project_id}/ask")
def ask(project_id: int, req: AskRequest, db: Session = Depends(get_db), owner: str | None = Depends(owner_of)):
    """AI 질문: 질문에 해당하는 코드 위치를 찾는다 (Anthropic API 사용)"""
    p = _get(db, project_id, owner)
    if p.status != "DONE":
        raise HTTPException(409, "분석이 끝난 뒤에 질문할 수 있습니다.")
    data = svc.analysis_payload(db, p)
    if data is None:
        raise HTTPException(404, "분석 결과가 없습니다.")
    data["name"] = p.name
    try:
        return ask_project(data, req.question)
    except AskError as e:
        raise HTTPException(503 if not ai_status()["enabled"] else 502, str(e)) from e

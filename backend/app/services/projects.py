"""프로젝트 생성 · 분석 실행 · 결과 저장/조회"""
from __future__ import annotations

import hashlib
import logging
import re
from datetime import datetime, timezone

import httpx
from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from .. import models
from ..analysis import analyze_project
from ..analysis.loader import collect, read_zip
from ..config import BASE_DIR, settings
from ..db import SessionLocal

log = logging.getLogger("codeflow")

SAMPLES_DIR = BASE_DIR / "samples"
SAMPLES = {
    "fullstack-users": {
        "name": "회원 관리 풀스택 샘플 (React + Express + Prisma)",
        "description": "React 화면 → axios API 클라이언트 → Express 라우터·미들웨어 → 컨트롤러 → 서비스 → 리포지토리 → Prisma",
        "stacks": ["React", "TypeScript", "Express", "Prisma"],
    },
}
GITHUB_RE = re.compile(r"^https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:/tree/([\w./-]+))?/?$")

Items = list[tuple[str, bytes | str]]


def create_project(db: Session, name: str, source: str, source_url: str | None = None, owner: str | None = None) -> models.Project:
    p = models.Project(name=name[:200] or "프로젝트", source=source, source_url=source_url, status="PENDING", stats={}, owner_key=owner)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def sample_items(sample_id: str) -> Items:
    root = SAMPLES_DIR / sample_id
    return [(p.relative_to(root).as_posix(), p.read_bytes()) for p in sorted(root.rglob("*")) if p.is_file()]


def items_from_uploads(uploads: list[tuple[str, bytes]]) -> Items:
    items: Items = []
    for path, data in uploads:
        if path.lower().endswith(".zip"):
            items.extend(read_zip(data))
        else:
            items.append((path, data))
    return items


def parse_github(url: str) -> tuple[str, str, str | None] | None:
    m = GITHUB_RE.match(url.strip())
    return (m.group(1), m.group(2), m.group(3)) if m else None


def download_github(owner: str, repo: str, branch: str | None) -> Items:
    """공개 저장소의 ZIP 아카이브를 내려받는다 (크기 제한)."""
    ref = f"/{branch}" if branch else ""
    url = f"https://api.github.com/repos/{owner}/{repo}/zipball{ref}"
    buf = bytearray()
    with httpx.Client(follow_redirects=True, timeout=60, headers={"User-Agent": "codeflow-analyzer"}) as client:
        with client.stream("GET", url) as r:
            if r.status_code == 404:
                raise ValueError("저장소를 찾을 수 없습니다. 공개 저장소인지, 주소와 브랜치가 맞는지 확인하세요.")
            r.raise_for_status()
            for chunk in r.iter_bytes():
                buf.extend(chunk)
                if len(buf) > settings.max_archive_bytes:
                    raise ValueError("저장소 아카이브가 너무 큽니다.")
    return read_zip(bytes(buf))


def run_analysis(project_id: int, items: Items | None = None, github: tuple[str, str, str | None] | None = None) -> None:
    """백그라운드 실행. items가 없으면 DB에 저장된 파일로 재분석한다."""
    db = SessionLocal()
    try:
        p = db.get(models.Project, project_id)
        if p is None:
            return
        p.status, p.error = "RUNNING", None
        db.commit()
        if github is not None:
            items = download_github(*github)
        if items is None:
            items = [(f.path, f.content) for f in db.scalars(select(models.ProjectFile).where(models.ProjectFile.project_id == project_id))]
        res = collect(items)
        result = analyze_project(p.name, res.files, p.source)
        _save(db, p, res.files, result, res.skipped, res.reasons)
    except Exception as e:  # noqa: BLE001
        log.exception("analysis failed")
        db.rollback()
        p = db.get(models.Project, project_id)
        if p is not None:
            p.status, p.error = "FAILED", str(e)[:1000]
            db.commit()
    finally:
        db.close()


def _save(db: Session, p: models.Project, files, result: dict, skipped: int, reasons: dict) -> None:
    pid = p.id
    for model in (models.ProjectFile, models.CodeSymbol, models.CallRelation, models.Dependency, models.BusinessFlow, models.AnalysisResult):
        db.execute(delete(model).where(model.project_id == pid))
    if files:
        db.execute(insert(models.ProjectFile), [{
            "project_id": pid, "path": f.path, "language": f.language, "layer": f.layer, "size": len(f.content.encode()),
            "content_hash": hashlib.sha256(f.content.encode()).hexdigest(), "content": f.content,
        } for f in files])
    syms = [s for s in result["symbols"] if s["kind"] != "file"]
    if syms:
        db.execute(insert(models.CodeSymbol), [{
            "project_id": pid, "symbol_key": s["id"], "symbol_type": s["kind"], "symbol_name": s["name"][:300],
            "file_path": s["file"], "start_line": s["start"], "end_line": s["end"], "layer": s["layer"],
            "parent_symbol_key": s.get("owner"),
        } for s in syms])
    if result["calls"]:
        db.execute(insert(models.CallRelation), [{
            "project_id": pid, "caller_key": c["from"], "callee_key": c["to"], "line": c["line"], "text": c["text"],
        } for c in result["calls"]])
    if result["deps"]:
        db.execute(insert(models.Dependency), [{
            "project_id": pid, "source_key": d["from"], "target_key": d["to"], "dependency_type": d["type"],
            "injection_type": d.get("injection"),
        } for d in result["deps"]])
    names = {f["id"]: f["name"] for f in result["features"]}
    if result["flows"]:
        db.execute(insert(models.BusinessFlow), [{
            "project_id": pid, "feature_key": k, "name": names.get(k, k)[:300], "generated": v["generated"], "data": v,
        } for k, v in result["flows"].items()])
    stats = {**result.pop("stats"), "skipped": skipped, "skipReasons": reasons}
    snapshot = {k: v for k, v in result.items() if k != "files"}  # 파일 내용은 project_files에서 붙인다
    db.add(models.AnalysisResult(project_id=pid, analysis_type="full", analysis_status="DONE", result_data=snapshot))
    p.status = "DONE"
    p.stats = stats
    p.analyzed_at = datetime.now(timezone.utc)
    db.commit()


def analysis_payload(db: Session, p: models.Project) -> dict | None:
    ar = db.scalars(select(models.AnalysisResult).where(models.AnalysisResult.project_id == p.id)
                    .order_by(models.AnalysisResult.id.desc())).first()
    if ar is None:
        return None
    files = db.scalars(select(models.ProjectFile).where(models.ProjectFile.project_id == p.id).order_by(models.ProjectFile.path)).all()
    data = dict(ar.result_data)
    data["id"] = p.id
    data["files"] = [{"id": f.id, "path": f.path, "name": f.path.rsplit("/", 1)[-1], "language": f.language,
                      "layer": f.layer, "content": f.content} for f in files]
    return data


def summary(p: models.Project) -> dict:
    return {"id": p.id, "name": p.name, "source": p.source, "sourceUrl": p.source_url, "status": p.status,
            "error": p.error, "stats": p.stats or {}, "createdAt": p.created_at, "analyzedAt": p.analyzed_at}


def sample_dir_exists(sample_id: str) -> bool:
    return sample_id in SAMPLES and (SAMPLES_DIR / sample_id).is_dir()

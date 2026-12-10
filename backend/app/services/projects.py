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


def _github_refusal(r: httpx.Response, has_token: bool) -> str:
    """403 · 429 응답의 원인을 GitHub가 보낸 헤더 · 메시지로 구분한다 (토큰은 응답에 들어 있지 않다)."""
    try:
        r.read()
        msg = str((r.json() or {}).get("message", ""))
    except Exception:  # noqa: BLE001
        msg = ""
    low = msg.lower()
    if r.headers.get("x-ratelimit-remaining") == "0" or r.status_code == 429 or "rate limit" in low:
        reset = r.headers.get("x-ratelimit-reset")
        when = ""
        if reset and reset.isdigit():
            when = f" {datetime.fromtimestamp(int(reset)).astimezone().strftime('%H:%M')} 이후 다시 시도하세요."
        return ("GitHub 요청 한도를 넘었습니다." + when +
                ("" if has_token else " 토큰을 넣으면 한도가 시간당 5,000회로 늘어납니다."))
    if "saml" in low or r.headers.get("x-github-sso"):
        return "이 저장소의 조직이 SSO(SAML)를 사용합니다. GitHub 토큰 설정에서 이 조직에 대해 'Configure SSO → Authorize'를 눌러 토큰을 승인하세요."
    if "not accessible" in low or "personal access token" in low:
        return ("토큰으로 이 저장소에 접근할 수 없습니다. Fine-grained 토큰이면 Repository access에 이 저장소를 넣고 "
                "Permissions → Contents를 Read-only로 주세요. 조직 저장소면 조직이 fine-grained 토큰을 허용하는지도 확인하세요.")
    detail = f" (GitHub: {msg[:200]})" if msg else ""
    return "GitHub가 요청을 거절했습니다. 토큰에 이 저장소의 Contents 읽기 권한이 있는지 확인하세요." + detail


def download_github(owner: str, repo: str, branch: str | None, token: str | None = None) -> Items:
    """저장소 ZIP 아카이브를 내려받는다 (크기 제한). token이 있으면 API로 받아 비공개 저장소도 받고,
    없으면 API 요청 한도를 쓰지 않는 일반 다운로드 주소로 공개 저장소를 받는다.

    token은 Authorization 헤더로만 보낸다 (URL · DB · 로그 · 오류 메시지에 넣지 않는다).
    GitHub는 내려받기용 주소(codeload)로 리다이렉트하는데, httpx는 다른 호스트로 갈 때 Authorization 헤더를 떼어 낸다.
    """
    if token:
        ref = f"/{branch}" if branch else ""
        url = f"https://api.github.com/repos/{owner}/{repo}/zipball{ref}"
        headers = {"User-Agent": "codeflow-analyzer", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
                   "Authorization": f"Bearer {token}"}
    else:
        # 토큰이 없으면 API(zipball)를 쓰지 않는다: 비인증 API는 IP당 시간당 60회라 금방 403이 난다.
        # 일반 다운로드 주소(github.com/…/archive)는 API 요청 한도에 들어가지 않는다. HEAD = 기본 브랜치
        url = f"https://github.com/{owner}/{repo}/archive/{branch or 'HEAD'}.zip"
        headers = {"User-Agent": "codeflow-analyzer"}
    buf = bytearray()
    with httpx.Client(follow_redirects=True, timeout=60, headers=headers) as client:
        with client.stream("GET", url) as r:
            if r.status_code == 401:
                raise ValueError("GitHub 토큰이 올바르지 않거나 만료되었습니다.")
            if r.status_code in (403, 429):
                raise ValueError(_github_refusal(r, bool(token)))
            if r.status_code == 404:
                raise ValueError(
                    "저장소를 찾을 수 없습니다. 주소와 브랜치를 확인하세요. 비공개 저장소라면 이 저장소에 접근할 수 있는 토큰이 필요합니다."
                    if not token else
                    "저장소를 찾을 수 없습니다. 주소 · 브랜치가 맞는지, 토큰에 이 저장소 접근 권한(Contents: Read)이 있는지 확인하세요."
                )
            if r.status_code >= 400:
                raise ValueError(f"GitHub에서 저장소를 내려받지 못했습니다 (HTTP {r.status_code}).")
            for chunk in r.iter_bytes():
                buf.extend(chunk)
                if len(buf) > settings.max_archive_bytes:
                    raise ValueError("저장소 아카이브가 너무 큽니다.")
    return read_zip(bytes(buf))


def run_analysis(project_id: int, items: Items | None = None, github: tuple[str, str, str | None, str | None] | None = None) -> None:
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

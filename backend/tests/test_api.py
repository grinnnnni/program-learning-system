"""API 흐름 검증: 등록 → (백그라운드) 분석 → 상태 → 결과 · 파일 · 심볼 검색 · 삭제"""
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from .conftest import FULLSTACK_SAMPLE, load_dir


@pytest.fixture(scope="module")
def client():
    from app.db import Base, engine
    from app.main import app

    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c


def test_health(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert set(r.json()["parsers"]) >= {"java", "typescript", "tsx", "javascript"}


def test_sample_project(client):
    samples = client.get("/api/v1/projects/samples").json()
    assert samples[0]["id"] == "fullstack-users"
    r = client.post("/api/v1/projects/samples/fullstack-users")
    assert r.status_code == 202
    pid = r.json()["id"]
    # TestClient는 응답 후 백그라운드 작업을 끝까지 실행한다
    s = client.get(f"/api/v1/projects/{pid}").json()
    assert s["status"] == "DONE", s
    a = client.get(f"/api/v1/projects/{pid}/analysis").json()
    assert a["id"] == pid
    assert any(f["path"] == "frontend/src/pages/SignupPage.tsx" and "handleSubmit" in f["content"] for f in a["files"])
    assert len(a["features"]) == 2
    assert a["calls"][0].keys() >= {"from", "to", "line", "text"}
    found = client.get(f"/api/v1/projects/{pid}/symbols", params={"q": "register"}).json()
    assert any(x["name"] == "register" for x in found)
    files = client.get(f"/api/v1/projects/{pid}/files").json()
    detail = client.get(f"/api/v1/projects/{pid}/files/{files[0]['id']}").json()
    assert detail["content"]


def test_upload_folder_and_zip(client):
    items = load_dir(FULLSTACK_SAMPLE)
    # 폴더 업로드: 파일 + 상대 경로 (node_modules는 서버에서도 제외)
    files = [("files", (p.rsplit("/", 1)[-1], data)) for p, data in items] + [("files", ("x.js", b"junk"))]
    paths = [f"myapp/{p}" for p, _ in items] + ["myapp/node_modules/x/x.js"]
    r = client.post("/api/v1/projects/upload", files=files, data={"paths": paths, "name": "myapp"})
    assert r.status_code == 202
    s = client.get(f"/api/v1/projects/{r.json()['id']}").json()
    assert s["status"] == "DONE" and s["stats"]["files"] == len(items) and s["stats"]["skipped"] == 1

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for p, data in items:
            zf.writestr(f"repo-main/{p}", data)
    r = client.post("/api/v1/projects/upload", files=[("files", ("repo.zip", buf.getvalue()))], data={"name": "repo"})
    s = client.get(f"/api/v1/projects/{r.json()['id']}").json()
    assert s["source"] == "zip" and s["status"] == "DONE" and s["stats"]["features"] == 2


def test_paste_and_reanalyze_and_delete(client):
    body = {"name": "붙여넣기", "files": [
        {"path": "routes.js", "content": "const express = require('express')\nconst app = express()\napp.get('/ping', (req, res) => { res.json({ ok: true }) })\n"},
    ]}
    pid = client.post("/api/v1/projects/paste", json=body).json()["id"]
    a = client.get(f"/api/v1/projects/{pid}/analysis").json()
    assert a["features"][0]["http"] == {"method": "GET", "path": "/ping"}
    assert client.post(f"/api/v1/projects/{pid}/analyze").status_code == 202
    assert client.get(f"/api/v1/projects/{pid}").json()["status"] == "DONE"
    assert client.delete(f"/api/v1/projects/{pid}").status_code == 204
    assert client.get(f"/api/v1/projects/{pid}").status_code == 404


def test_github_validation(client):
    r = client.post("/api/v1/projects/github", json={"url": "https://example.com/x"})
    assert r.status_code == 400


def test_projects_are_separated_by_browser(client):
    """다른 브라우저(X-Client-Key)가 올린 프로젝트는 목록 · 조회 · 분석 · 삭제할 수 없다."""
    alice = {"X-Client-Key": "alice-0000-0000-0000-000000000001"}
    bob = {"X-Client-Key": "bob-00000-0000-0000-000000000002"}
    files = [{"path": "src/A.java", "content": "public class A { void run() {} }"}]
    pid = client.post("/api/v1/projects/paste", json={"name": "alice", "files": files}, headers=alice).json()["id"]

    assert pid in [p["id"] for p in client.get("/api/v1/projects", headers=alice).json()]
    assert pid not in [p["id"] for p in client.get("/api/v1/projects", headers=bob).json()]
    assert pid not in [p["id"] for p in client.get("/api/v1/projects").json()]
    for url in (f"/api/v1/projects/{pid}", f"/api/v1/projects/{pid}/analysis", f"/api/v1/projects/{pid}/files"):
        assert client.get(url, headers=bob).status_code == 404
        assert client.get(url).status_code == 404
    assert client.delete(f"/api/v1/projects/{pid}", headers=bob).status_code == 404
    assert client.get(f"/api/v1/projects/{pid}/analysis", headers=alice).status_code == 200
    assert client.delete(f"/api/v1/projects/{pid}", headers=alice).status_code == 204


def test_github_token_is_used_but_never_stored(client, monkeypatch):
    """비공개 저장소 토큰: 내려받기에만 전달되고, 응답 · DB · 오류 메시지에 남지 않는다."""
    from app import models
    from app.db import SessionLocal
    from app.services import projects as svc

    secret = "github_pat_TEST_SECRET_0123456789"
    seen = {}

    def fake_download(owner, repo, branch, token=None):
        seen.update(owner=owner, repo=repo, branch=branch, token=token)
        return [("src/A.java", b"public class A { void run() {} }")]

    monkeypatch.setattr(svc, "download_github", fake_download)
    r = client.post("/api/v1/projects/github", json={"url": "https://github.com/me/private-repo", "token": secret})
    assert r.status_code == 202 and secret not in r.text
    pid = r.json()["id"]
    assert seen == {"owner": "me", "repo": "private-repo", "branch": None, "token": secret}
    assert client.get(f"/api/v1/projects/{pid}").json()["status"] == "DONE"
    with SessionLocal() as db:
        p = db.get(models.Project, pid)
        assert secret not in repr((p.name, p.source_url, p.error, p.stats))
    assert secret not in client.get(f"/api/v1/projects/{pid}/analysis").text

    # 실패해도 오류 메시지에 토큰이 들어가지 않는다
    def failing(owner, repo, branch, token=None):
        raise ValueError("GitHub 토큰이 올바르지 않거나 만료되었습니다.")

    monkeypatch.setattr(svc, "download_github", failing)
    pid2 = client.post("/api/v1/projects/github", json={"url": "https://github.com/me/private-repo", "token": secret}).json()["id"]
    body = client.get(f"/api/v1/projects/{pid2}").json()
    assert body["status"] == "FAILED" and secret not in str(body)

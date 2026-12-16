"""AI 질문: 키가 없으면 꺼짐 · 도구 루프 · 위치 검증 (실제 Anthropic API는 부르지 않는다)"""
import json
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

from app.ai import ask as ask_mod
from app.config import settings


@pytest.fixture(scope="module")
def client():
    from app.db import Base, engine
    from app.main import app

    Base.metadata.drop_all(engine)
    with TestClient(app) as c:
        yield c


@pytest.fixture
def no_key(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", None)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    monkeypatch.setattr(ask_mod, "_profile_exists", lambda: False)


def _project(client) -> int:
    pid = client.post("/api/v1/projects/samples/fullstack-users").json()["id"]
    assert client.get(f"/api/v1/projects/{pid}").json()["status"] == "DONE"
    return pid


def test_disabled_without_key(client, no_key):
    s = client.get("/api/v1/ai/status").json()
    assert s["enabled"] is False and "ANTHROPIC_API_KEY" in s["reason"]
    pid = _project(client)
    r = client.post(f"/api/v1/projects/{pid}/ask", json={"question": "회원가입은 어디서 처리해?"})
    assert r.status_code == 503


def _resp(stop, content, model="claude-opus-5-5"):
    return NS(stop_reason=stop, content=content, model=model, usage=NS(input_tokens=100, output_tokens=20))


class FakeClient:
    """1턴: read_file 도구 호출 → 2턴: JSON 답 (없는 파일 · 범위 밖 줄 포함)"""

    def __init__(self, target: str):
        self.calls: list[dict] = []
        self.target = target
        self.beta = NS(messages=NS(create=self.create))

    def create(self, **kw):
        self.calls.append(kw)
        if len(self.calls) == 1:
            tu = NS(type="tool_use", id="tu_1", name="read_file", input={"path": self.target, "start": 1, "end": 20})
            return _resp("tool_use", [tu])
        answer = {"answer": "SignupPage의 handleSubmit에서 처리합니다.", "locations": [
            {"file": self.target, "start_line": 3, "end_line": 99999, "reason": "제출 처리"},
            {"file": "no/such/File.java", "start_line": 1, "end_line": 2, "reason": "가짜"},
        ]}
        return _resp("end_turn", [NS(type="text", text=json.dumps(answer, ensure_ascii=False))])


def test_ask_tool_loop_and_verification(client, monkeypatch):
    target = "frontend/src/pages/SignupPage.tsx"
    fake = FakeClient(target)
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(ask_mod, "_client", lambda: fake)
    assert client.get("/api/v1/ai/status").json()["enabled"] is True

    pid = _project(client)
    r = client.post(f"/api/v1/projects/{pid}/ask", json={"question": "회원가입은 어디서 처리해?"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["answer"].startswith("SignupPage")
    # 없는 파일은 빠지고, 줄 범위는 파일 길이에 맞춰 잘린다
    assert [loc["file"] for loc in out["locations"]] == [target]
    loc = out["locations"][0]
    assert loc["start"] == 3 and 3 <= loc["end"] < 99999 and loc["preview"]
    assert out["usage"]["turns"] == 2 and out["usage"]["tool_calls"] == 1

    # 2턴 요청에는 도구 결과(실제 파일 내용)가 들어간다
    second = fake.calls[1]["messages"]
    result = second[-1]["content"][0]
    assert result["type"] == "tool_result" and result["tool_use_id"] == "tu_1"
    assert "handleSubmit" in result["content"]


def test_ask_validation(client, monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(ask_mod, "_client", lambda: pytest.fail("API를 부르면 안 된다"))
    alice = {"X-Client-Key": "alice-0000-0000-0000-000000000001"}
    files = [{"path": "src/A.java", "content": "public class A { void run() {} }"}]
    pid = client.post("/api/v1/projects/paste", json={"name": "alice", "files": files}, headers=alice).json()["id"]
    assert client.post(f"/api/v1/projects/{pid}/ask", json={"question": "x"}, headers=alice).status_code == 422
    # 다른 브라우저가 올린 프로젝트에는 질문할 수 없다
    bob = {"X-Client-Key": "bob-00000-0000-0000-000000000002"}
    assert client.post(f"/api/v1/projects/{pid}/ask", json={"question": "run 어디?"}, headers=bob).status_code == 404


def test_learn_disabled_without_key(client, no_key):
    r = client.post("/api/v1/ai/learn", json={"question": "for문이 뭐야?"})
    assert r.status_code == 503


def test_learn_builds_prompt_and_returns_answer(client, monkeypatch):
    calls: list[dict] = []

    def create(**kw):
        calls.append(kw)
        return _resp("end_turn", [NS(type="text", text="## 설명\nL3에서 실패를 돌려줍니다.")])

    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(ask_mod, "_client", lambda: NS(beta=NS(messages=NS(create=create))))
    body = {
        "question": "이 코드 설명해 줘",
        "project": "demo", "stacks": ["Spring"],
        "code": {"file": "a/Login.java", "start": 3, "end": 4, "code": "  String fail() {\n    return \"fail\";", "language": "java", "owner": "fail"},
        "history": [{"role": "assistant", "content": "앞선 답"}, {"role": "user", "content": "이전 질문"}, {"role": "assistant", "content": "이전 답"}],
    }
    r = client.post("/api/v1/ai/learn", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["answer"].startswith("## 설명")
    msgs = calls[0]["messages"]
    # assistant로 시작하는 기록은 버리고, 마지막 user 메시지에 코드(줄 번호) · 질문이 들어간다
    assert [m["role"] for m in msgs] == ["user", "assistant", "user"]
    last = msgs[-1]["content"]
    assert "a/Login.java (L3-4)" in last and '   4|     return "fail";' in last and "질문: 이 코드 설명해 줘" in last

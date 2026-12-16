"""AI 학습: 학습자의 질문(+ 고른 코드)으로 프롬프트를 만들어 Claude에게 묻고, 답(마크다운)만 돌려준다.

프롬프트는 서버가 만든다. 화면에는 답만 보인다.
코드 조각은 화면이 보낸 것만 쓴다 (프로젝트 전체를 보내지 않는다).
"""
from __future__ import annotations

import anthropic
from pydantic import BaseModel, Field

from ..config import settings
from . import ask as _ask
from .ask import AskError, ai_status

MAX_CODE_CHARS = 20_000
MAX_HISTORY = 10


class LearnCode(BaseModel):
    file: str = Field(max_length=500)
    start: int = Field(ge=1)
    end: int = Field(ge=1)
    code: str = Field(max_length=MAX_CODE_CHARS)
    language: str | None = Field(default=None, max_length=40)
    layer: str | None = Field(default=None, max_length=40)
    owner: str | None = Field(default=None, max_length=200)  # 감싸는 함수 · 클래스 이름


class LearnTurn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(max_length=MAX_CODE_CHARS)


class LearnRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    project: str | None = Field(default=None, max_length=200)
    stacks: list[str] = Field(default_factory=list, max_length=20)
    code: LearnCode | None = None
    history: list[LearnTurn] = Field(default_factory=list)


SYSTEM = """너는 프로그래밍을 처음 배우는 사람을 돕는 친절한 튜터다.
- 한국어로, 초보자가 이해할 수 있는 쉬운 말로 설명한다. 전문 용어는 처음 나올 때 짧게 풀어 준다.
- 코드가 주어지면 그 코드를 근거로 설명하고, 줄을 가리킬 때는 "L12"처럼 줄 번호를 쓴다.
- 필요하면 짧은 예시 코드를 든다. 주어지지 않은 프로젝트 코드에 대해서는 추측이라고 밝힌다.
- 마크다운(제목 ##, 목록, **굵게**, `코드`, ``` 코드 블록)으로 읽기 쉽게 정리한다. 너무 길게 쓰지 않는다."""


def _user_message(req: LearnRequest) -> str:
    parts = []
    if req.project or req.stacks:
        parts.append(f"프로젝트: {req.project or '이름 없음'} · 기술: {', '.join(req.stacks) or '알 수 없음'}")
    if req.code:
        c = req.code
        where = f"파일: {c.file} (L{c.start}-{c.end})"
        if c.layer:
            where += f" · 계층: {c.layer}"
        if c.owner:
            where += f" · 감싸는 함수/클래스: {c.owner}"
        numbered = "\n".join(f"{c.start + i:>4}| {line}" for i, line in enumerate(c.code.split("\n")))
        parts.append(f"{where}\n```{c.language or ''}\n{numbered}\n```")
    parts.append(f"질문: {req.question.strip()}")
    return "\n\n".join(parts)


def learn(req: LearnRequest) -> dict:
    status = ai_status()
    if not status["enabled"]:
        raise AskError(status["reason"])
    messages: list[dict] = [{"role": t.role, "content": t.content} for t in req.history[-MAX_HISTORY:]]
    # 대화는 user로 시작해야 한다
    while messages and messages[0]["role"] != "user":
        messages.pop(0)
    messages.append({"role": "user", "content": _user_message(req)})
    try:
        resp = _ask._client().beta.messages.create(
            model=settings.ai_model,
            max_tokens=8000,
            system=SYSTEM,
            messages=messages,
            output_config={"effort": "medium"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.AuthenticationError as e:
        raise AskError("Anthropic API 키가 올바르지 않습니다.") from e
    except anthropic.PermissionDeniedError as e:
        raise AskError("이 API 키로는 이 모델을 쓸 수 없습니다.") from e
    except anthropic.RateLimitError as e:
        raise AskError("요청이 많아 잠시 뒤에 다시 시도해 주세요.") from e
    except anthropic.APIStatusError as e:
        raise AskError(f"AI 서버 오류 ({e.status_code})") from e
    except anthropic.APIConnectionError as e:
        raise AskError("AI 서버에 연결할 수 없습니다.") from e

    if resp.stop_reason == "refusal":
        raise AskError("AI가 이 질문에 답하지 않았습니다. 질문을 바꿔 다시 시도해 주세요.")
    answer = "".join(b.text for b in resp.content if b.type == "text").strip()
    if resp.stop_reason == "max_tokens":
        answer += "\n\n_(답이 길어 여기서 잘렸습니다. 질문을 좁혀 다시 물어보세요.)_"
    return {"answer": answer, "model": resp.model,
            "usage": {"input_tokens": resp.usage.input_tokens or 0, "output_tokens": resp.usage.output_tokens or 0}}

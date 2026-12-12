"""AI 질문: "이 기능은 코드 어디에 있어?" 같은 질문에 해당하는 코드 위치를 찾아준다.

Claude에게 프로젝트 코드를 통째로 보내지 않고, 이 서버의 도구(검색 · 심볼 목록 · 파일 줄 읽기)를
Claude가 직접 불러 가며 찾게 한다. 마지막 답은 정해진 JSON 형식(구조화 출력)으로 받고,
돌려받은 파일 · 줄이 실제로 있는지 서버가 확인한 뒤에만 화면에 보여준다.
"""
from __future__ import annotations

import json
import logging
import os
import re
from pathlib import Path
from typing import Any

import anthropic

from ..config import settings

log = logging.getLogger(__name__)

MAX_TURNS = 10  # 도구 호출 왕복 상한 (끝없이 돌지 않게)
READ_MAX_LINES = 200

# ---------------------------------------------------------------------------
# 사용 가능 여부
# ---------------------------------------------------------------------------

def _profile_exists() -> bool:
    """`ant auth login`으로 만든 로그인 프로필이 있는지"""
    home = Path(os.environ.get("ANTHROPIC_CONFIG_DIR") or Path.home() / ".config" / "anthropic")
    return home.is_dir() and any(home.iterdir())


def ai_status() -> dict:
    if settings.anthropic_api_key or os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return {"enabled": True, "model": settings.ai_model, "reason": None}
    if _profile_exists():
        return {"enabled": True, "model": settings.ai_model, "reason": None}
    return {"enabled": False, "model": settings.ai_model,
            "reason": "분석 서버에 Anthropic API 키가 설정되지 않았습니다 (ANTHROPIC_API_KEY)."}


def _client() -> anthropic.Anthropic:
    # 키를 코드에 넣지 않는다: .env/환경 변수의 키, 없으면 `ant auth login` 프로필을 SDK가 찾는다
    if settings.anthropic_api_key:
        return anthropic.Anthropic(api_key=settings.anthropic_api_key, timeout=120.0)
    return anthropic.Anthropic(timeout=120.0)


# ---------------------------------------------------------------------------
# 도구가 읽는 프로젝트 데이터 (분석 결과 + 파일 내용)
# ---------------------------------------------------------------------------

_STR = re.compile(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|`(?:\\.|[^`\\])*`')


def _split_comments(path: str, lines: list[str]) -> tuple[list[str], list[str]]:
    """줄을 (코드만, 주석만)으로 나눈다. 열 위치는 원래 줄과 같게 유지 (근사)."""
    ext = path.rsplit(".", 1)[-1].lower() if "." in path else ""
    code_out: list[str] = []
    com_out: list[str] = []
    in_block = False
    block_end = "*/"
    for line in lines:
        code = list(line)
        com = [" "] * len(line)
        i = 0
        # 문자열 안의 주석 기호는 무시하도록 문자열 위치를 표시
        strings = [(m.start(), m.end()) for m in _STR.finditer(line)]
        in_str = lambda k: any(a <= k < b for a, b in strings)  # noqa: E731
        while i < len(line):
            if in_block:
                j = line.find(block_end, i)
                end = len(line) if j < 0 else j + len(block_end)
                for k in range(i, end):
                    com[k] = line[k]; code[k] = " "
                if j >= 0:
                    in_block = False
                i = end
                continue
            starts: list[tuple[int, str]] = []
            if ext in {"java", "kt", "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "css", "scss", "less", "c", "cpp", "cs", "go", "jsp"}:
                for tok, kind in (("/*", "block"), ("//", "line")):
                    k = line.find(tok, i)
                    while k >= 0 and (in_str(k) or (tok == "//" and k > 0 and line[k - 1] == ":")):
                        k = line.find(tok, k + 1)
                    if k >= 0 and not (ext in {"css"} and tok == "//"):
                        starts.append((k, kind))
            if ext in {"jsp", "html", "htm", "xml", "vue", "svg"}:
                k = line.find("<!--", i)
                if k >= 0:
                    starts.append((k, "html"))
            if ext in {"sql"}:
                k = line.find("--", i)
                if k >= 0 and not in_str(k):
                    starts.append((k, "line"))
            if ext in {"yml", "yaml", "properties", "py", "sh", "toml", "rb", "env"}:
                k = line.find("#", i)
                if k >= 0 and not in_str(k):
                    starts.append((k, "line"))
            if not starts:
                break
            k, kind = min(starts)
            if kind == "line":
                for x in range(k, len(line)):
                    com[x] = line[x]; code[x] = " "
                break
            in_block = True
            block_end = "-->" if kind == "html" else "*/"
            i = k
        code_out.append("".join(code))
        com_out.append("".join(com))
    return code_out, com_out


class ProjectIndex:
    def __init__(self, data: dict):
        self.data = data
        self.files: dict[str, list[str]] = {f["path"]: f["content"].split("\n") for f in data.get("files", [])}
        self.layers: dict[str, str] = {f["path"]: f.get("layer", "") for f in data.get("files", [])}
        self._split: dict[str, tuple[list[str], list[str]]] = {}

    def split(self, path: str) -> tuple[list[str], list[str]]:
        if path not in self._split:
            self._split[path] = _split_comments(path, self.files[path])
        return self._split[path]

    # ----- 도구 구현 -----
    def search(self, query: str, mode: str, limit: int = 40) -> dict:
        q = query.strip().lower()
        if not q:
            return {"error": "검색어가 비어 있습니다."}
        hits: list[dict] = []
        total = 0
        for path, lines in self.files.items():
            if mode == "file":
                if q in path.lower():
                    total += 1
                    if len(hits) < limit:
                        hits.append({"file": path, "layer": self.layers.get(path)})
                continue
            src = self.split(path)[0 if mode == "code" else 1]
            for i, text in enumerate(src):
                if q in text.lower():
                    total += 1
                    if len(hits) < limit:
                        hits.append({"file": path, "line": i + 1, "text": lines[i].strip()[:160]})
        return {"total": total, "shown": len(hits), "hits": hits}

    def list_symbols(self, query: str, limit: int = 60) -> dict:
        q = query.strip().lower()
        out = []
        for s in self.data.get("symbols", []):
            if s.get("kind") in {"file"}:
                continue
            key = f"{s.get('id', '')} {s.get('name', '')}".lower()
            if q and q not in key:
                continue
            out.append({"id": s.get("id"), "kind": s.get("kind"), "file": s.get("file"),
                        "start": s.get("start"), "end": s.get("end"), "layer": s.get("layer"),
                        **({"http": s["http"]} if s.get("http") else {})})
            if len(out) >= limit:
                break
        return {"count": len(out), "symbols": out}

    def read_file(self, path: str, start: int, end: int) -> dict:
        lines = self.files.get(path)
        if lines is None:
            cand = [p for p in self.files if p.endswith("/" + path) or p.endswith(path)]
            if len(cand) == 1:
                path, lines = cand[0], self.files[cand[0]]
            else:
                return {"error": f"파일을 찾을 수 없습니다: {path}", "candidates": cand[:10]}
        start = max(1, int(start))
        end = min(len(lines), max(start, int(end)), start + READ_MAX_LINES - 1)
        body = "\n".join(f"{n:>5}| {lines[n - 1]}" for n in range(start, end + 1))
        return {"file": path, "start": start, "end": end, "total_lines": len(lines), "text": body}

    def overview(self) -> str:
        feats = self.data.get("features", [])[:40]
        lines = [f"- {f.get('name')}" + (f" ({f['http']['method']} {f['http']['path']})" if f.get("http") else "") for f in feats]
        stacks = ", ".join(self.data.get("stacks") or [])
        return (f"프로젝트: {self.data.get('name')} · 기술: {stacks or '알 수 없음'} · 파일 {len(self.files)}개\n"
                f"업무 기능 {len(self.data.get('features', []))}개 (앞의 {len(feats)}개):\n" + "\n".join(lines))


# ---------------------------------------------------------------------------
# Claude 도구 정의 · 최종 답 형식
# ---------------------------------------------------------------------------

def _obj(props: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


TOOLS = [
    {"name": "search_code", "strict": True,
     "description": "프로젝트에서 글자를 찾는다. mode=file: 파일 경로, code: 주석을 뺀 코드, comment: 주석 안. 대소문자 구분 없음. 한 번에 한 낱말이나 짧은 구절로 찾는다.",
     "input_schema": _obj({"query": {"type": "string"}, "mode": {"type": "string", "enum": ["file", "code", "comment"]}}, ["query", "mode"])},
    {"name": "list_symbols", "strict": True,
     "description": "분석된 클래스 · 메서드 · 함수 · 컴포넌트 · SQL 목록 (파일과 줄 범위, 계층, URL). query가 빈 문자열이면 앞에서부터.",
     "input_schema": _obj({"query": {"type": "string"}}, ["query"])},
    {"name": "read_file", "strict": True,
     "description": f"파일의 start~end 줄을 줄 번호와 함께 읽는다 (한 번에 최대 {READ_MAX_LINES}줄). 답에 넣을 위치는 반드시 읽어서 확인한다.",
     "input_schema": _obj({"path": {"type": "string"}, "start": {"type": "integer"}, "end": {"type": "integer"}}, ["path", "start", "end"])},
]

ANSWER_SCHEMA = _obj({
    "answer": {"type": "string", "description": "질문에 대한 한두 문장 요약 (한국어)"},
    "locations": {"type": "array", "items": _obj({
        "file": {"type": "string"},
        "start_line": {"type": "integer"},
        "end_line": {"type": "integer"},
        "reason": {"type": "string", "description": "이 위치가 질문과 어떻게 관련되는지 한 줄 (한국어)"},
    }, ["file", "start_line", "end_line", "reason"])},
}, ["answer", "locations"])

SYSTEM = """너는 프로그래밍 학습 앱의 코드 위치 안내자다. 사용자가 프로젝트 코드에 대해 질문하면, 그 내용이 구현된 위치를 찾아 알려준다.

- 도구(search_code, list_symbols, read_file)로 직접 찾아보고, 답에 넣는 위치는 read_file로 읽어서 확인한 줄만 쓴다.
- 질문과 가장 관련 깊은 위치부터 1~8곳을 고른다. 범위는 함수나 블록 단위로 좁게 잡는다.
- 업무 흐름(화면 → Controller → Service → Mapper/Repository → DB)이 이어지는 질문이면 각 계층의 위치를 순서대로 넣는다.
- 찾지 못했으면 locations를 비우고 answer에 그렇게 말한다. 추측한 위치를 만들어 내지 않는다.
- answer와 reason은 한국어로, 학습자가 이해하기 쉽게 짧게 쓴다."""


def _run_tool(idx: ProjectIndex, name: str, args: dict) -> Any:
    if name == "search_code":
        return idx.search(str(args.get("query", "")), str(args.get("mode", "code")))
    if name == "list_symbols":
        return idx.list_symbols(str(args.get("query", "")))
    if name == "read_file":
        return idx.read_file(str(args.get("path", "")), int(args.get("start", 1)), int(args.get("end", 1)))
    return {"error": f"알 수 없는 도구: {name}"}


class AskError(Exception):
    pass


def ask_project(data: dict, question: str) -> dict:
    """질문 → {answer, locations[{file,start,end,reason}], usage}"""
    status = ai_status()
    if not status["enabled"]:
        raise AskError(status["reason"])
    idx = ProjectIndex(data)
    client = _client()
    messages: list[dict] = [{"role": "user", "content": f"{idx.overview()}\n\n질문: {question.strip()}"}]
    usage = {"input_tokens": 0, "output_tokens": 0, "turns": 0, "tool_calls": 0}

    for _ in range(MAX_TURNS):
        try:
            resp = client.beta.messages.create(
                model=settings.ai_model,
                max_tokens=16000,
                system=SYSTEM,
                tools=TOOLS,
                messages=messages,
                output_config={"effort": "medium", "format": {"type": "json_schema", "schema": ANSWER_SCHEMA}},
                # 안전 분류기가 거절하면 같은 요청을 다른 모델로 이어서 처리 (서버 측 대체 모델)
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

        usage["turns"] += 1
        usage["input_tokens"] += resp.usage.input_tokens or 0
        usage["output_tokens"] += resp.usage.output_tokens or 0

        if resp.stop_reason == "refusal":
            raise AskError("AI가 이 질문에 답하지 않았습니다. 질문을 바꿔 다시 시도해 주세요.")
        if resp.stop_reason == "max_tokens":
            raise AskError("AI 답이 너무 길어 잘렸습니다. 질문을 좁혀 주세요.")

        tool_uses = [b for b in resp.content if b.type == "tool_use"]
        if resp.stop_reason == "tool_use" and tool_uses:
            messages.append({"role": "assistant", "content": resp.content})
            results = []
            for tu in tool_uses:
                usage["tool_calls"] += 1
                try:
                    out = _run_tool(idx, tu.name, tu.input if isinstance(tu.input, dict) else {})
                    results.append({"type": "tool_result", "tool_use_id": tu.id, "content": json.dumps(out, ensure_ascii=False)})
                except Exception as e:  # noqa: BLE001 — 도구 오류는 Claude에게 알려 다시 시도하게 한다
                    results.append({"type": "tool_result", "tool_use_id": tu.id, "content": f"도구 오류: {e}", "is_error": True})
            messages.append({"role": "user", "content": results})
            continue

        text = next((b.text for b in resp.content if b.type == "text"), "")
        try:
            out = json.loads(text)
        except json.JSONDecodeError as e:
            raise AskError("AI 답을 읽지 못했습니다. 다시 시도해 주세요.") from e
        return {"answer": out.get("answer", ""), "locations": _verify(idx, out.get("locations", [])),
                "usage": usage, "model": resp.model}

    raise AskError("AI가 정해진 횟수 안에 위치를 찾지 못했습니다. 질문을 좁혀 주세요.")


def _verify(idx: ProjectIndex, locs: list[dict]) -> list[dict]:
    """AI가 준 위치 중 실제로 있는 파일 · 줄만 남긴다"""
    out = []
    for loc in locs[:8]:
        path = str(loc.get("file", ""))
        lines = idx.files.get(path)
        if lines is None:
            cand = [p for p in idx.files if p.endswith("/" + path)]
            if len(cand) != 1:
                continue
            path, lines = cand[0], idx.files[cand[0]]
        start = max(1, min(int(loc.get("start_line", 1)), len(lines)))
        end = max(start, min(int(loc.get("end_line", start)), len(lines)))
        out.append({"file": path, "start": start, "end": end, "reason": str(loc.get("reason", ""))[:300],
                    "preview": lines[start - 1].strip()[:160]})
    return out

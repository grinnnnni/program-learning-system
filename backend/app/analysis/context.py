"""분석 중 공유하는 결과 저장소. 결과는 프론트 Project 모델과 같은 구조의 dict로 쌓는다."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .loader import SrcFile


@dataclass
class HttpCall:
    """화면/클라이언트 코드의 HTTP 요청 (fetch, axios, $.ajax ...)"""
    frm: str
    url: str
    method: str
    file: str
    line: int
    text: str


@dataclass
class Ctx:
    files: list[SrcFile]
    symbols: list[dict[str, Any]] = field(default_factory=list)
    sym: dict[str, dict[str, Any]] = field(default_factory=dict)
    calls: list[dict[str, Any]] = field(default_factory=list)
    deps: list[dict[str, Any]] = field(default_factory=list)
    beans: list[dict[str, Any]] = field(default_factory=list)
    registrations: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    stacks: set[str] = field(default_factory=set)
    http_calls: list[HttpCall] = field(default_factory=list)
    _call_keys: set[tuple] = field(default_factory=set)
    _dep_keys: set[tuple] = field(default_factory=set)

    def __post_init__(self) -> None:
        self.file_by_path = {f.path: f for f in self.files}

    def unique_id(self, base: str) -> str:
        if base not in self.sym:
            return base
        n = 2
        while f"{base}#{n}" in self.sym:
            n += 1
        return f"{base}#{n}"

    def add_symbol(self, *, id: str, kind: str, name: str, file: str, start: int, end: int, layer: str,
                   unique: bool = True, **extra: Any) -> dict[str, Any]:
        sid = self.unique_id(id) if unique else id
        if sid in self.sym:
            return self.sym[sid]
        s = {"id": sid, "kind": kind, "name": name, "file": file, "start": start, "end": max(start, end),
             "layer": layer, "annotations": [], **{k: v for k, v in extra.items() if v is not None}}
        self.symbols.append(s)
        self.sym[sid] = s
        return s

    def add_call(self, frm: str, to: str, line: int, text: str, via: str | None = None) -> None:
        if not frm or not to or frm == to:
            return
        key = (frm, to, line)
        if key in self._call_keys:
            return
        self._call_keys.add(key)
        c = {"from": frm, "to": to, "line": line, "text": text.strip()[:300]}
        if via:
            c["via"] = via
        self.calls.append(c)

    def add_dep(self, frm: str, to: str, type: str, file: str, line: int, injection: str | None = None) -> None:
        if not frm or not to or frm == to:
            return
        key = (frm, to, type)
        if key in self._dep_keys:
            return
        self._dep_keys.add(key)
        d = {"from": frm, "to": to, "type": type, "file": file, "line": line}
        if injection:
            d["injection"] = injection
        self.deps.append(d)

    def line_text(self, path: str, line: int) -> str:
        f = self.file_by_path.get(path)
        if not f or line < 1 or line > len(f.lines):
            return ""
        return f.lines[line - 1].strip()

    def ensure_table(self, name: str) -> str:
        tid = f"table:{name.upper()}"
        if tid not in self.sym:
            self.add_symbol(id=tid, kind="table", name=name.upper(), file="", start=0, end=0, layer="DATABASE", unique=False)
        return tid

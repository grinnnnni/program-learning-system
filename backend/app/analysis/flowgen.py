"""AST 기반 업무 흐름 '초안' 생성기 (Java · JavaScript · TypeScript · Python 공용)

진입점(Controller 메서드 / Express 라우트 / Nest 핸들러)부터 호출을 따라가며
  조건문 → CONDITION, throw / 4xx·5xx 응답 → ERROR, DB 접근 → DATABASE,
  Service의 일반 처리 → ACTION, 응답 반환 → OUTPUT
노드를 만든다. 업무 의도는 코드만으로 확정할 수 없으므로 결과는 항상 generated=True(검토 필요)다.
"""
from __future__ import annotations

import re
from typing import Any

from tree_sitter import Node

from .context import Ctx
from .java import sql_op
from .tsutil import field as fld, txt

SQL_KO = {"SELECT": "데이터 조회", "INSERT": "데이터 저장", "UPDATE": "데이터 수정", "DELETE": "데이터 삭제"}
LOOP_TYPES = ("for_statement", "enhanced_for_statement", "for_in_statement", "while_statement", "do_statement")
SKIP_TYPES = ("comment", "line_comment", "block_comment", "empty_statement", "{", "}",
              "pass_statement", "docstring", "import_statement", "import_from_statement")  # 뒤의 넷은 Python
RESPONSE_RE = re.compile(r"\b(res|reply|response|ctx)\s*\.\s*(status|json|send|sendStatus|render|redirect|end)\b|NextResponse\.|Response\.json|new Response\("
                         r"|\b(jsonify|make_response|render_template|redirect|JSONResponse|HTMLResponse|RedirectResponse)\(")
# Python: raise HTTPException(404, ...) / raise HTTPException(status_code=404) / abort(404) → 오류 응답
PY_HTTP_ERROR = re.compile(r"\b(?:HTTPException|abort)\(\s*(?:status_code\s*=\s*)?(?:status\.HTTP_)?(\d{3})")
STATUS_RE = re.compile(r"(?:status|sendStatus)\(\s*(\d{3})")


def short(s: str, n: int = 42) -> str:
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= n else s[: n - 1] + "…"


class FlowGen:
    def __init__(self, ctx: Ctx, nodes: dict[str, tuple[Node, int]]) -> None:
        self.ctx = ctx
        self.nodes = nodes
        self.calls_from: dict[str, list[dict]] = {}
        for c in ctx.calls:
            self.calls_from.setdefault(c["from"], []).append(c)
        for v in self.calls_from.values():
            v.sort(key=lambda c: c["line"])

    # --------------------------------------------------------------
    def generate(self, feature: dict) -> dict[str, Any]:
        self.out_nodes: list[dict] = []
        self.edges: list[dict] = []
        self.prev: list[dict] = []
        self.terminals: list[dict] = []
        self.throws: list[tuple[str, str]] = []  # (노드 id, 예외 타입)
        self.handled: set[str] = set()
        self.last_action: tuple[str, str] | None = None
        self.visiting: set[str] = set()

        sym = self.ctx.sym
        entry = sym[feature["entry"]]
        view_ranges = [{"file": sym[v]["file"], "start": sym[v]["start"], "end": sym[v]["end"]}
                       for v in feature.get("viewSymbols", [])[-2:] if v in sym and sym[v]["file"]]  # 요청을 직접 보내는 가까운 화면 코드
        http = entry.get("http")
        self.emit("START", f"요청: {http['method']} {http['path']}" if http else f"{entry['name']} 실행",
                  view_ranges + ([{"file": entry["file"], "start": entry["start"], "end": entry["start"]}] if entry["file"] else []),
                  "화면에서 사용자가 요청을 보낸다." if view_ranges else "요청이 진입점에 도착한다.")
        if entry["kind"] == "route" and entry["id"] in self.nodes:
            self.walk_route(entry)
        elif entry["kind"] == "route":
            # 라우트 자체의 구문이 없으면(한 함수가 여러 주소에 걸린 Python 라우트 등) 핸들러를 따라간다
            for c in self.calls_from.get(entry["id"], []):
                if c["text"].startswith("handler"):
                    self.walk_symbol(c["to"], True, 0)
        else:
            self.walk_symbol(entry["id"], True, 0)
        unhandled = [nid for nid, _ in self.throws if nid not in self.handled]
        self.prev = self.prev + self.terminals + [{"id": nid, "kind": "error"} for nid in unhandled]
        self.emit("END", "업무 종료", [])
        return {"nodes": self.out_nodes, "edges": self.edges, "generated": True}

    # --------------------------------------------------------------
    def emit(self, type_: str, label: str, ranges: list[dict], description: str | None = None) -> str:
        nid = f"n{len(self.out_nodes) + 1}"
        node = {"id": nid, "type": type_, "label": label, "ranges": ranges}
        if description:
            node["description"] = description
        self.out_nodes.append(node)
        for p in self.prev:
            e = {"id": f"e{len(self.edges) + 1}", "source": p["id"], "target": nid, "kind": p.get("kind", "normal")}
            if p.get("label"):
                e["label"] = p["label"]
            self.edges.append(e)
        self.prev = [{"id": nid, "kind": "normal"}]
        self.last_action = None
        return nid

    def rng(self, sym: dict, node: Node, off: int) -> dict:
        return {"file": sym["file"], "start": node.start_point.row + 1 + off, "end": node.end_point.row + 1 + off}

    # --------------------------------------------------------------
    def walk_route(self, route: dict) -> None:
        """Express: router.post('/x', middleware, handler) — 인자 순서대로 실행"""
        node, off = self.nodes[route["id"]]
        args = fld(node, "arguments")
        handlers = list(args.named_children)[1:] if args is not None else []
        # 라우트 → 미들웨어/핸들러 호출은 인자 순서대로 기록되어 있다 (같은 줄에 여러 개일 수 있음)
        targets = [c for c in self.calls_from.get(route["id"], []) if c["text"].startswith(("handler", "middleware"))]
        for i, h in enumerate(handlers):
            last = i == len(handlers) - 1
            if h.type in ("arrow_function", "function_expression", "function"):
                if not last:
                    self.emit("ACTION", "미들웨어 (인라인)", [self.rng(route, h, off)])
                self.walk_body(route, h, off, True, 0)
            else:
                ht = txt(h)[:60]
                c = next((x for x in targets if x["text"].split(": ", 1)[-1] == ht), None)
                if c is None:
                    continue
                targets.remove(c)
                tid = c["to"]
                t = self.ctx.sym[tid]
                if not last:
                    self.emit("ACTION", f"미들웨어: {t['name']}", [{"file": t["file"], "start": t["start"], "end": t["end"]}],
                              "요청이 핸들러에 도달하기 전에 실행된다 (next() 호출 시 다음 단계로).")
                self.walk_symbol(tid, True, 0)

    def walk_symbol(self, sid: str, is_entry: bool, depth: int) -> None:
        if depth > 6 or sid in self.visiting or sid not in self.nodes:
            return
        self.visiting.add(sid)
        node, off = self.nodes[sid]
        self.walk_body(self.ctx.sym[sid], node, off, is_entry, depth)
        self.visiting.discard(sid)

    def walk_body(self, sym: dict, node: Node, off: int, is_entry: bool, depth: int) -> None:
        body = fld(node, "body")
        if body is None:
            return
        if body.type in ("block", "statement_block", "constructor_body"):
            self.walk_block(sym, body, off, is_entry, depth)
        else:  # 화살표 함수의 식 본문: (id) => prisma.user.find(...)
            self.statement(sym, body, off, is_entry, depth, is_return=True)

    def walk_block(self, sym: dict, block: Node, off: int, is_entry: bool, depth: int) -> None:
        for st in block.named_children:
            self.stmt(sym, st, off, is_entry, depth)

    def stmt(self, sym: dict, st: Node, off: int, is_entry: bool, depth: int) -> None:
        t = st.type
        if t in SKIP_TYPES:
            return
        if t in ("block", "statement_block"):
            self.walk_block(sym, st, off, is_entry, depth)
        elif t == "if_statement":
            self.if_(sym, st, off, is_entry, depth)
        elif t == "try_statement":
            self.try_(sym, st, off, is_entry, depth)
        elif t in LOOP_TYPES:
            self.loop(sym, st, off, is_entry, depth)
        elif t == "else_clause":
            for c in st.named_children:
                self.stmt(sym, c, off, is_entry, depth)
        elif t == "with_statement":  # Python: with open(p) as f: ... → 머리의 호출을 보고 본문으로
            for c in st.named_children:
                if c.type == "with_clause":
                    self.process_calls(sym, c, off, depth)
            body = fld(st, "body")
            if body is not None:
                self.walk_block(sym, body, off, is_entry, depth)
        else:
            self.statement(sym, st, off, is_entry, depth, is_return=t == "return_statement")

    # --------------------------------------------------------------
    def process_calls(self, sym: dict, node: Node, off: int, depth: int) -> bool:
        lo, hi = node.start_point.row + 1 + off, node.end_point.row + 1 + off
        found = False
        for c in self.calls_from.get(sym["id"], []):
            if not (lo <= c["line"] <= hi):
                continue
            callee = self.ctx.sym.get(c["to"])
            if callee is None:
                continue
            if callee["kind"] == "sql" or (callee["layer"] == "MAPPER" and callee["kind"] in ("method", "function")):
                self.db_node(sym, callee, c["line"])
                found = True
            elif callee["kind"] == "route" and not callee["file"]:
                self.emit("ACTION", f"외부 API 요청: {short(callee['name'], 36)}", [{"file": sym["file"], "start": c["line"], "end": c["line"]}])
                found = True
            elif callee["kind"] in ("method", "function", "route") and callee["layer"] in ("SERVICE", "CONTROLLER", "OTHER", "CLIENT") \
                    and callee["id"] in self.nodes:
                if callee["kind"] == "route":
                    self.walk_route(callee)
                else:
                    self.walk_symbol(callee["id"], False, depth + 1)
                found = True
        return found

    def db_node(self, caller: dict, callee: dict, call_line: int) -> None:
        sym = self.ctx.sym
        sqls = [callee] if callee["kind"] == "sql" else [sym[c["to"]] for c in self.calls_from.get(callee["id"], [])
                                                          if sym.get(c["to"], {}).get("kind") == "sql"]
        sql = sqls[0] if sqls else None
        tables = [sym[c["to"]]["name"] for s in sqls for c in self.calls_from.get(s["id"], []) if c["to"].startswith("table:")]
        ranges = [{"file": caller["file"], "start": call_line, "end": call_line}]
        if callee["kind"] != "sql" and callee["file"]:
            ranges.append({"file": callee["file"], "start": callee["start"], "end": callee["end"]})
        for s in sqls[:2]:
            if s["file"] and s is not callee:
                ranges.append({"file": s["file"], "start": s["start"], "end": s["end"]})
        ranges = [r for i, r in enumerate(ranges) if r not in ranges[:i] and not any(
            o["file"] == r["file"] and o["start"] <= r["start"] and r["end"] <= o["end"] for o in ranges[:i])]
        op = SQL_KO.get(sql.get("sqlType", "") if sql else "", "DB 접근")
        if not sqls and callee["file"].endswith(".py"):  # SQL을 못 찾은 Python 저장소 메서드: 이름으로 짐작 (find_* → 조회, save → 저장)
            op = SQL_KO[sql_op(callee["name"])]
        self.emit("DATABASE", f"{op}{': ' + ', '.join(dict.fromkeys(tables)) if tables else ''}", ranges,
                  f"{callee['name']}" + (f" — {short(sql.get('sqlText') or '', 80)}" if sql else ""))

    # --------------------------------------------------------------
    def if_(self, sym: dict, st: Node, off: int, is_entry: bool, depth: int, alts: list[Node] | None = None) -> None:
        cond = fld(st, "condition")
        cons = fld(st, "consequence")
        if alts is None:
            alts = st.children_by_field_name("alternative")
        alt = alts[0] if alts else None
        if cond is not None:
            self.process_calls(sym, cond, off, depth)
        ctext = txt(cond).strip()
        if ctext.startswith("(") and ctext.endswith(")"):
            ctext = ctext[1:-1]
        end_node = cons if cons is not None else st
        cid = self.emit("CONDITION", f"{short(ctext)} ?",
                        [{"file": sym["file"], "start": st.start_point.row + 1 + off, "end": end_node.end_point.row + 1 + off}],
                        f"조건식: {short(ctext, 120)}")
        self.prev = [{"id": cid, "label": "TRUE", "kind": "true"}]
        if cons is not None:
            self.stmt(sym, cons, off, is_entry, depth)
        after_then = self.prev
        self.prev = [{"id": cid, "label": "FALSE", "kind": "false"}]
        if alt is not None and alt.type == "elif_clause":
            # Python: if ... elif ... else — elif는 '거짓일 때의 다음 if'로 이어 붙인다
            self.if_(sym, alt, off, is_entry, depth, alts[1:])
        elif alt is not None:
            inner = alt.named_children[0] if alt.type == "else_clause" and alt.named_children else alt
            self.stmt(sym, inner, off, is_entry, depth)
        self.prev = after_then + self.prev

    def try_(self, sym: dict, st: Node, off: int, is_entry: bool, depth: int) -> None:
        before = self.prev
        mark = len(self.throws)
        body = fld(st, "body")
        if body is not None:
            self.walk_block(sym, body, off, is_entry, depth)
        merged = self.prev
        catches = [c for c in st.named_children if c.type in ("catch_clause", "except_clause")]
        h = fld(st, "handler")
        if h is not None and h not in catches:
            catches.append(h)
        for cc in catches:
            types = []
            for n in cc.named_children:
                if n.type == "catch_formal_parameter":
                    ct = next((x for x in n.named_children if x.type == "catch_type"), None)
                    if ct is not None:
                        types = [txt(x).split(".")[-1] for x in ct.named_children]
            if cc.type == "except_clause":  # Python: except (A, B) as e:
                head = next((x for x in cc.named_children if x.type != "block"), None)
                if head is not None and head.type == "as_pattern":
                    head = head.named_children[0] if head.named_children else None
                if head is not None:
                    items = head.named_children if head.type == "tuple" else [head]
                    types = [txt(x).split(".")[-1] for x in items]
            catch_all = not types or any(t in ("Exception", "RuntimeException", "Throwable", "Error", "BaseException") for t in types)
            incoming = [nid for nid, tt in self.throws[mark:] if catch_all or tt in types]
            self.handled.update(incoming)
            self.prev = ([{"id": nid, "label": "예외", "kind": "error"} for nid in incoming]
                         or [{**b, "label": "예외 발생 시", "kind": "error"} for b in before])
            self.emit("ERROR", f"예외 처리: {' | '.join(types) if types else 'catch'}", [self.rng(sym, cc, off)],
                      "catch 블록에서 예외를 받아 처리한다.")
            cbody = fld(cc, "body") or next((x for x in cc.named_children if x.type == "block"), None)
            if cbody is not None:
                self.walk_block(sym, cbody, off, is_entry, depth)
            merged = merged + self.prev
        fin = fld(st, "finalizer") or next((c for c in st.named_children if c.type == "finally_clause"), None)
        if fin is not None:
            self.prev = merged
            fb = fld(fin, "body") or next((c for c in fin.named_children if c.type in ("block", "statement_block")), None)
            if fb is not None:
                self.walk_block(sym, fb, off, is_entry, depth)
            merged = self.prev
        self.prev = merged

    def loop(self, sym: dict, st: Node, off: int, is_entry: bool, depth: int) -> None:
        body = fld(st, "body")
        header = txt(st).split("{")[0].strip()
        if not header.endswith(")") and "\n" in header:  # Python: for x in xs: 의 첫 줄
            header = header.split("\n")[0].rstrip(":").strip()
        lid = self.emit("CONDITION", f"반복: {short(header, 36)}", [self.rng(sym, st, off)], "조건을 만족하는 동안 블록을 반복 실행한다.")
        self.prev = [{"id": lid, "label": "반복", "kind": "true"}]
        if body is not None:
            self.stmt(sym, body, off, is_entry, depth)
        for p in self.prev:
            if p["id"] != lid:
                self.edges.append({"id": f"e{len(self.edges) + 1}", "source": p["id"], "target": lid, "label": "다음", "kind": "loop"})
        self.prev = [{"id": lid, "label": "종료", "kind": "false"}]

    # --------------------------------------------------------------
    def statement(self, sym: dict, st: Node, off: int, is_entry: bool, depth: int, is_return: bool) -> None:
        had = self.process_calls(sym, st, off, depth)
        text = re.sub(r"\s+", " ", txt(st)).strip()
        r = self.rng(sym, st, off)
        py_err = PY_HTTP_ERROR.search(text) if st.type == "raise_statement" or text.startswith("abort(") else None
        if py_err and is_entry:
            nid = self.emit("ERROR", f"오류 응답 {py_err.group(1)}", [r], short(text, 80))
            self.terminals.append({"id": nid, "kind": "error"})
            self.prev = []
            return
        if st.type in ("throw_statement", "raise_statement"):
            exc = re.search(r"(?:new|raise)\s+([\w.]+)", text)
            msg = re.search(r"\(\s*['\"`]([^'\"`]+)", text)
            et = exc.group(1).split(".")[-1] if exc else "Error"
            label = f"거절: {short(msg.group(1), 30)}" if msg else f"예외 발생: {et}"
            if py_err:  # 안쪽 함수의 raise HTTPException(404) 도 그대로 오류 응답이 된다
                label = f"오류 응답 {py_err.group(1)}"
            nid = self.emit("ERROR", label, [r], f"{et} 예외를 던져 처리를 중단한다.")
            self.throws.append((nid, et))
            self.prev = []
            return
        responds = bool(RESPONSE_RE.search(text))
        status = STATUS_RE.search(text)
        code = int(status.group(1)) if status else None
        if is_entry and re.match(r"^(return\s+)?next\s*\(\s*\w+", text):
            nid = self.emit("ERROR", "에러 처리 미들웨어로 위임", [r], short(text, 80))
            self.throws.append((nid, "__next__"))
            self.prev = []
            return
        if is_entry and (responds or (is_return and sym["layer"] == "CONTROLLER")):
            if code and code >= 400:
                nid = self.emit("ERROR", f"오류 응답 {code}", [r], short(text, 80))
                self.terminals.append({"id": nid, "kind": "error"})
            else:
                view = sym.get("rendersView")
                ranges = [r]
                if view and view in self.ctx.file_by_path:
                    ranges.append({"file": view, "start": 1, "end": len(self.ctx.file_by_path[view].lines)})
                label = f"화면 응답: {view.rsplit('/', 1)[-1]}" if view else f"응답 반환{f' ({code})' if code else ''}"
                nid = self.emit("OUTPUT", label, ranges, short(text, 80))
                self.terminals.append({"id": nid, "kind": "normal"})
            self.prev = []
            return
        if not had and sym["layer"] == "SERVICE" and not is_return and text and not text.startswith(("//", "/*", "#")):
            la = self.last_action
            if la and len(self.prev) == 1 and self.prev[0]["id"] == la[0] and la[1] == sym["id"]:
                n = next(x for x in self.out_nodes if x["id"] == la[0])
                n["ranges"][0]["end"] = r["end"]
                n["description"] = f"{n.get('description', '')}\n{short(text, 80)}"
                return
            self.emit("ACTION", f"처리: {short(text.rstrip(';'), 34)}", [r], short(text, 80))
            self.last_action = (self.prev[0]["id"], sym["id"])

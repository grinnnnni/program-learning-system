"""JSP/HTML 화면 · MyBatis XML · SQL 스키마 · Prisma 스키마 분석"""
from __future__ import annotations

import re

from .context import Ctx
from .java import JavaAnalyzer
from .jsts import FUNC_TYPES, JsAnalyzer, JsModule
from .loader import SrcFile
from .tsutil import end_line, field as fld, line, parse, txt, walk

SCRIPT_RE = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)
FORM_RE = re.compile(r"<form\b[^>]*>", re.I)


def analyze_views(ctx: Ctx, js: JsAnalyzer, files: list[SrcFile]) -> dict[str, tuple]:
    """JSP/HTML의 <script> 블록을 JS로 파싱해 함수와 서버 요청을 찾는다. 반환: 심볼 id → (AST 노드, 줄 오프셋)"""
    nodes: dict[str, tuple] = {}
    for f in files:
        for mt in SCRIPT_RE.finditer(f.content):
            code = mt.group(1)
            offset = f.content.count("\n", 0, mt.start(1))
            # JSP 표현식/스크립틀릿은 JS 파서가 이해하도록 같은 길이의 문자열로 바꾼다
            safe = re.sub(r"<%.*?%>", lambda x: '"' + " " * max(0, len(x.group(0)) - 2) + '"', code, flags=re.S)
            root = parse("javascript", safe)
            mod = JsModule(file=f, root=root)
            fn_nodes: list[tuple[str, object]] = []
            for n in walk(root):
                name = None
                fn = None
                if n.type == "function_declaration":
                    name, fn = txt(fld(n, "name")), n
                elif n.type == "variable_declarator" and fld(n, "value") is not None and fld(n, "value").type in FUNC_TYPES:
                    name, fn = txt(fld(n, "name")), fld(n, "value")
                if name and fn is not None:
                    s = ctx.add_symbol(id=f"{f.path}#{name}", kind="jsfunction", name=name, file=f.path,
                                       start=line(n) + offset, end=end_line(n) + offset, layer="VIEW", owner=f"file:{f.path}")
                    fn_nodes.append((s["id"], fn))
                    nodes[s["id"]] = (fn, offset)
            for n in walk(root):
                if n.type != "call_expression":
                    continue
                fn = fld(n, "function")
                ft = txt(fn)
                if not (ft == "fetch" or ft.startswith("$.") or ft.startswith("axios") or ft.startswith("jQuery.")):
                    continue
                owner = next((sid for sid, fnode in reversed(fn_nodes)
                              if fnode.start_byte <= n.start_byte <= fnode.end_byte), f"file:{f.path}")
                args = fld(n, "arguments")
                arg_list = list(args.named_children) if args is not None else []
                method = None
                if ft.startswith("axios.") or ft.startswith("$."):
                    m = ft.split(".")[-1]
                    method = {"get": "GET", "post": "POST", "put": "PUT", "delete": "DELETE", "patch": "PATCH", "getJSON": "GET"}.get(m)
                ln = line(n) + offset
                js._http(mod, owner, arg_list, method, "", ln, ctx.line_text(f.path, ln))
        # <form action="..." method="post">
        for mt in FORM_RE.finditer(f.content):
            tag = mt.group(0)
            act = re.search(r'\baction\s*=\s*"([^"]+)"', tag)
            if not act:
                continue
            method = (re.search(r'\bmethod\s*=\s*"(\w+)"', tag, re.I) or [None, "GET"])[1].upper()
            start = f.content.count("\n", 0, mt.start()) + 1
            close = f.content.lower().find("</form>", mt.end())
            end = f.content.count("\n", 0, close) + 1 if close >= 0 else start
            s = ctx.add_symbol(id=f"{f.path}#form{start}", kind="jsfunction", name=f"<form {method}>", file=f.path,
                               start=start, end=end, layer="VIEW", owner=f"file:{f.path}")
            from .context import HttpCall
            url = re.sub(r"\$\{[^}]*\}|<%.*?%>", "", act.group(1))
            ctx.http_calls.append(HttpCall(frm=s["id"], url=url, method=method, file=f.path, line=start, text=tag[:200]))
    return nodes


def analyze_mybatis(ctx: Ctx, java: JavaAnalyzer, files: list[SrcFile]) -> set[str]:
    """MyBatis 매퍼 XML: namespace + id ↔ Mapper 인터페이스 메서드"""
    namespaces: set[str] = set()
    for f in files:
        ns_m = re.search(r'<mapper[^>]*namespace\s*=\s*"([\w.]+)"', f.content)
        if not ns_m:
            continue
        ns = ns_m.group(1)
        simple = ns.split(".")[-1]
        namespaces.add(simple)
        iface = java.classes.get(simple)
        for i, ln in enumerate(f.lines):
            m = re.search(r'<(select|insert|update|delete)\b[^>]*\bid\s*=\s*"(\w+)"', ln)
            if not m:
                continue
            end = i
            if not re.search(r"/>\s*$", ln):
                for k in range(i, len(f.lines)):
                    if f"</{m.group(1)}>" in f.lines[k]:
                        end = k
                        break
            sql_text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", " ".join(f.lines[i + 1:end]))).strip()
            sid = f"sql:{simple}.{m.group(2)}"
            ctx.add_symbol(id=sid, kind="sql", name=m.group(2), file=f.path, start=i + 1, end=end + 1, layer="MAPPER",
                           owner=f"file:{f.path}", sqlType=m.group(1).upper(), sqlText=sql_text, fqn=ns, unique=False)
            if iface is not None:
                im = next((s for s, _ in iface.methods if s["name"] == m.group(2)), None)
                if im is not None:
                    ctx.add_call(im["id"], sid, im["start"], f"MyBatis: {ns}.{m.group(2)}")
            from .jsts import sql_tables
            for t in sql_tables(sql_text):
                ctx.add_call(sid, ctx.ensure_table(t), i + 1, sql_text)
        if iface is not None:
            ctx.add_dep(iface.sym["id"], f"file:{f.path}", "MAPS", iface.file.path, iface.sym["start"])
        ctx.stacks.add("MyBatis")
    return namespaces


def analyze_schemas(ctx: Ctx, files: list[SrcFile]) -> None:
    """CREATE TABLE (SQL) · model X { } (Prisma) → 테이블 심볼 (정의 위치 포함)"""
    for f in files:
        if f.language == "sql":
            for i, ln in enumerate(f.lines):
                m = re.search(r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`\"\[]?([\w.]+)", ln, re.I)
                if not m:
                    continue
                end = next((k for k in range(i, len(f.lines)) if re.search(r"\)\s*;", f.lines[k])), i)
                _table(ctx, m.group(1).split(".")[-1], f.path, i + 1, end + 1)
        elif f.language == "prisma":
            ctx.stacks.add("Prisma")
            for i, ln in enumerate(f.lines):
                m = re.match(r"\s*model\s+(\w+)\s*\{", ln)
                if not m:
                    continue
                end = next((k for k in range(i, len(f.lines)) if f.lines[k].strip() == "}"), i)
                _table(ctx, m.group(1), f.path, i + 1, end + 1)


def _table(ctx: Ctx, name: str, file: str, start: int, end: int) -> None:
    tid = f"table:{name.upper()}"
    s = ctx.sym.get(tid)
    if s is None:
        ctx.add_symbol(id=tid, kind="table", name=name.upper(), file=file, start=start, end=end, layer="DATABASE", unique=False)
    elif not s["file"]:
        s.update(file=file, start=start, end=end)

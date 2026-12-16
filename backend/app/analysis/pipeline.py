"""분석 파이프라인: 파일 → 계층 분류 → 언어별 AST 분석 → 화면 요청 ↔ 서버 라우트 연결 → 업무 기능 → 업무 흐름"""
from __future__ import annotations

import posixpath
import re
from typing import Any

from . import java as javamod
from . import jsts
from . import python as pymod
from .context import Ctx, HttpCall
from .flowgen import FlowGen
from .java import JavaAnalyzer
from .loader import SrcFile
from .webview import analyze_mybatis, analyze_schemas, analyze_views

VIEW_LAYERS = ("VIEW", "CLIENT")


def frontend_roots(files: list[SrcFile]) -> list[str]:
    """JSX를 가진 파일들이 모여 있는 폴더(프론트엔드 영역)를 찾는다."""
    jsx_dirs = [posixpath.dirname(f.path) for f in files if f.ext in jsts.JS_EXTS and jsts.has_jsx_text(f)]
    if not jsx_dirs:
        return []
    groups: dict[str, list[str]] = {}
    for d in jsx_dirs:
        parts = d.split("/")
        key = "/".join(parts[:2]) if len(parts) >= 2 and parts[0] not in ("src", "app", "pages", "components") else parts[0]
        groups.setdefault(key, []).append(d)
    roots = []
    for ds in groups.values():
        common = posixpath.commonpath(ds) if len(ds) > 1 else posixpath.dirname(ds[0]) or ds[0]
        # components/pages 같은 하위 폴더가 공통 경로면 한 단계 위를 루트로
        while common and common.split("/")[-1] in ("components", "pages", "views", "hooks", "app", "features", "routes"):
            common = posixpath.dirname(common)
        roots.append(common)
    return roots


def is_server_path(p: str) -> bool:
    return bool(re.search(r"(^|/)(server|backend|api-server|apps/api|services/api)/", p))


def classify(files: list[SrcFile]) -> None:
    roots = frontend_roots(files)
    for f in files:
        if f.language == "java":
            f.layer = javamod.classify(f.path, f.content)
        elif f.ext in jsts.JS_EXTS:
            front = not is_server_path(f.path) and any(r == "" or f.path.startswith(r + "/") or f.path == r for r in roots)
            if re.search(r"from ['\"](express|@nestjs/|koa|fastify)|require\(['\"]express", f.content):
                front = False
            f.layer = jsts.classify(f, front)
        elif f.ext == "py":
            f.layer = pymod.classify(f)
        elif f.ext in ("jsp", "html", "htm", "css", "scss", "less"):
            f.layer = "VIEW"
        elif f.ext == "xml":
            f.layer = "MAPPER" if re.search(r"<mapper[\s>]", f.content) else "CONFIG"
        elif f.language in ("sql", "prisma"):
            f.layer = "DATABASE"
        else:
            f.layer = "CONFIG"


def detect_stacks(ctx: Ctx) -> None:
    for f in ctx.files:
        if f.path.endswith("package.json"):
            for dep, name in (("\"react\"", "React"), ("\"express\"", "Express"), ("\"@nestjs/core\"", "NestJS"),
                              ("\"next\"", "Next.js"), ("\"prisma\"", "Prisma"), ("\"mongoose\"", "Mongoose"),
                              ("\"typeorm\"", "TypeORM"), ("\"sequelize\"", "Sequelize"), ("\"typescript\"", "TypeScript"),
                              ("\"vue\"", "Vue")):
                if dep in f.content:
                    ctx.stacks.add(name)
        if f.language == "java":
            ctx.stacks.add("Java")
            if "org.springframework" in f.content:
                ctx.stacks.add("Spring")
        if f.ext == "jsp":
            ctx.stacks.add("JSP")
        if f.ext in ("ts", "tsx"):
            ctx.stacks.add("TypeScript")
        if f.ext == "py":
            ctx.stacks.add("Python")
            for pat, name in ((r"^\s*(from|import)\s+fastapi\b", "FastAPI"), (r"^\s*(from|import)\s+flask\b", "Flask"),
                              (r"^\s*(from|import)\s+django\b", "Django"), (r"^\s*(from|import)\s+sqlalchemy\b", "SQLAlchemy"),
                              (r"^\s*(from|import)\s+pydantic\b", "Pydantic")):
                if re.search(pat, f.content, re.M):
                    ctx.stacks.add(name)


def expand_wrappers(ctx: Ctx) -> list[HttpCall]:
    """URL이 매개변수뿐인 요청(get: url => superagent.get(BASE + url))은 HTTP 래퍼 함수로 보고,
    래퍼를 호출하는 쪽의 첫 번째 문자열 인자에서 실제 URL을 찾는다.
      req<T>('/ai/learn', {...})  — 타입 인자(<T>)가 붙은 호출도 찾는다.
      fetch(BASE + path)           — 래퍼 안의 고정 앞부분(BASE='/api/v1')은 찾은 URL 앞에 붙인다."""
    out: list[HttpCall] = []
    for hc in ctx.http_calls:
        base = ""
        if hc.url.endswith(":param") and ":param" not in hc.url[:-6] and not hc.url.endswith("/:param"):
            base = hc.url[:-6]  # '/api/v1' + path
        elif any(s != "*" for s in jsts.norm_route(hc.url)):
            out.append(hc)
            continue
        if hc.frm not in ctx.sym:
            out.append(hc)
            continue
        name = ctx.sym[hc.frm]["name"]
        found = False
        for c in ctx.calls:
            if c["to"] != hc.frm:
                continue
            m = re.search(r"\b" + re.escape(name) + r"\s*(?:<[^()]*?>)?\s*\(\s*([`'\"])(.*?)\1", c["text"])
            if m:
                url = base.rstrip("/") + re.sub(r"\$\{[^}]*\}", ":param", m.group(2)) if base else re.sub(r"\$\{[^}]*\}", ":param", m.group(2))
                rest = c["text"][m.end():]
                given = re.search(r"\bmethod\s*:\s*['\"`](\w+)", rest)
                if given:
                    method = given.group(1).upper()
                elif hc.method != "GET":
                    method = hc.method
                elif re.match(r"\s*\)", rest):
                    method = "GET"  # 주소만 넘기면 기본 GET
                else:
                    method = "?"  # 옵션 객체가 있지만 method를 알 수 없음 → 주소로만 찾는다
                out.append(HttpCall(frm=c["from"], url=url, method=method, file=ctx.sym[c["from"]]["file"], line=c["line"], text=c["text"]))
                found = True
        if not found:
            out.append(hc)
    return out


def link_http(ctx: Ctx) -> None:
    """화면/클라이언트의 HTTP 요청 → 서버 엔드포인트. 못 찾으면 '외부 API' 심볼로 남긴다."""
    endpoints = [s for s in ctx.symbols if s.get("http") and s["file"]]
    for hc in expand_wrappers(ctx):
        best, best_score = None, -1
        if all(s == "*" for s in jsts.norm_route(hc.url)):
            endpoints_ = []  # 주소 전체가 변수뿐이면 어느 라우트인지 알 수 없다 (catch-all 라우트에 잘못 붙지 않게)
        else:
            endpoints_ = endpoints
        for ep in endpoints_:
            sc = jsts.route_match(hc.url, ep["http"]["path"])
            if sc < 0:
                continue
            m = ep["http"]["method"]
            if m == hc.method:
                sc += 100
            elif m != "ANY" and hc.method != "?":
                continue
            if sc > best_score:
                best, best_score = ep, sc
        method = hc.method if hc.method != "?" else (best["http"]["method"] if best is not None else "GET")
        label = f"{method} {hc.url}"
        if best is not None:
            ctx.add_call(hc.frm, best["id"], hc.line, label)
            owner = best.get("owner") or f"file:{best['file']}"
            ctx.add_dep(f"file:{hc.file}", owner if owner.startswith("file:") else owner, "REQUESTS", hc.file, hc.line)
        else:
            path = re.sub(r"\?.*$", "", hc.url) or "/"
            sid = f"api:{method} {path}"
            if sid not in ctx.sym:
                s = ctx.add_symbol(id=sid, kind="route", name=f"{method} {path}", file="", start=0, end=0,
                                   layer="CONTROLLER", http={"method": method, "path": path}, unique=False)
                s["annotations"] = ["external"]
            ctx.add_call(hc.frm, sid, hc.line, label)


def resolve_views(ctx: Ctx) -> None:
    for s in ctx.symbols:
        v = s.get("rendersView")
        if not v:
            continue
        match = next((f.path for f in ctx.files if f.layer == "VIEW" and re.sub(r"\.\w+$", "", f.path).endswith("/" + v)), None)
        if match:
            s["rendersView"] = match
        else:
            s.pop("rendersView", None)


def build_features(ctx: Ctx) -> list[dict[str, Any]]:
    sym = ctx.sym
    callers: dict[str, list[dict]] = {}
    calls_from: dict[str, list[dict]] = {}
    for c in ctx.calls:
        callers.setdefault(c["to"], []).append(c)
        calls_from.setdefault(c["from"], []).append(c)
    for v in calls_from.values():
        v.sort(key=lambda c: c["line"])

    def downstream(entry: str) -> list[str]:
        out, seen = [], set()
        stack = [entry]
        def visit(i: str, depth: int) -> None:
            if i in seen or depth > 12:
                return
            seen.add(i)
            out.append(i)
            for c in calls_from.get(i, []):
                t = sym.get(c["to"])
                if t is None or c["text"].startswith("<"):  # 렌더링(JSX)은 서버 기능 체인에서 제외
                    continue
                visit(c["to"], depth + 1)
        visit(stack[0], 0)
        return out

    def upstream(entry: str) -> list[str]:
        """화면 쪽 호출자 (가장 바깥이 먼저)"""
        levels: list[list[str]] = []
        frontier, seen = [entry], {entry}
        for _ in range(4):
            nxt = []
            for x in frontier:
                for c in callers.get(x, []):
                    s = sym.get(c["from"])
                    if s and s["file"] and s["layer"] in VIEW_LAYERS and s["kind"] != "file" and c["from"] not in seen:
                        seen.add(c["from"])
                        nxt.append(c["from"])
            if not nxt:
                break
            levels.append(nxt)
            frontier = nxt
        return [i for lv in reversed(levels) for i in lv]

    def qualified(s: dict) -> str:
        owner = sym.get(s.get("owner") or "")
        return f"{owner['name']}.{s['name']}" if owner and owner["kind"] == "class" else s["name"]

    def handler_name(ep: dict) -> str:
        if ep["kind"] == "route":
            hs = [sym[c["to"]] for c in calls_from.get(ep["id"], []) if c["text"].startswith("handler") and c["to"] in sym]
            return qualified(hs[0]) if hs else ep["name"]
        return qualified(ep)

    features = []
    endpoints = [s for s in ctx.symbols if s.get("http") and s["file"] and s["layer"] == "CONTROLLER"]
    for ep in endpoints:
        ups = upstream(ep["id"])
        chain = ups + downstream(ep["id"])
        if ep.get("rendersView"):
            chain.append(f"file:{ep['rendersView']}")
        name = handler_name(ep)
        comps = [sym[u]["name"] for u in ups if sym[u]["kind"] == "component"]
        top = comps[-1] if comps else (sym[ups[0]]["name"] if ups else None)
        features.append({
            "id": ep["id"], "entry": ep["id"], "name": name, "http": ep["http"],
            "description": f"{top} 화면에서 호출" if top else None,
            "viewSymbols": ups, "chain": chain,
            "tables": [i for i in chain if i.startswith("table:")],
        })
    if not features:
        # 서버 코드가 없는 프론트엔드 프로젝트: 외부 API를 호출하는 함수 기준
        for c in ctx.calls:
            t = sym.get(c["to"])
            if t and t["kind"] == "route" and not t["file"]:
                entry = c["from"]
                if entry not in sym or any(f["entry"] == entry for f in features):
                    continue
                ups = upstream(entry)
                features.append({"id": entry, "entry": entry, "name": qualified(sym[entry]), "http": t["http"],
                                 "description": f"외부 API {t['name']} 호출", "viewSymbols": ups,
                                 "chain": ups + downstream(entry), "tables": []})
    if not features:
        # 라우트도 API 호출도 없으면: 다른 컴포넌트가 렌더링하지 않는 최상위 컴포넌트
        rendered = {d["to"] for d in ctx.deps if d["type"] == "RENDERS"}
        for s in ctx.symbols:
            if s["kind"] == "component" and s["id"] not in rendered and len(features) < 20:
                features.append({"id": s["id"], "entry": s["id"], "name": s["name"], "description": "최상위 컴포넌트",
                                 "viewSymbols": [], "chain": downstream_all(s["id"], calls_from), "tables": []})
    features.sort(key=lambda f: (0 if f["viewSymbols"] else 1, (f.get("http") or {}).get("path", ""), f["name"]))
    return features[:300]


def downstream_all(entry: str, calls_from: dict[str, list[dict]]) -> list[str]:
    out, seen, stack = [], set(), [entry]
    while stack and len(out) < 200:
        i = stack.pop()
        if i in seen:
            continue
        seen.add(i)
        out.append(i)
        stack.extend(reversed([c["to"] for c in calls_from.get(i, [])]))
    return out


def analyze_project(name: str, files: list[SrcFile], source: str) -> dict[str, Any]:
    classify(files)
    ctx = Ctx(files=files)
    detect_stacks(ctx)
    for f in files:
        ctx.add_symbol(id=f"file:{f.path}", kind="file", name=f.name, file=f.path, start=1, end=len(f.lines),
                       layer=f.layer, unique=False)

    analyze_schemas(ctx, [f for f in files if f.language in ("sql", "prisma")])

    java = JavaAnalyzer(ctx)
    for f in files:
        if f.language == "java":
            try:
                java.collect(f)
            except Exception as e:  # noqa: BLE001 — 파일 하나의 오류로 전체 분석을 멈추지 않는다
                ctx.warnings.append(f"{f.path}: Java 분석 실패 ({e.__class__.__name__})")
    namespaces = analyze_mybatis(ctx, java, [f for f in files if f.ext == "xml" and f.layer == "MAPPER"])
    java.link()

    js = jsts.JsAnalyzer(ctx)
    for f in files:
        if f.ext in jsts.JS_EXTS:
            try:
                js.collect(f)
            except Exception as e:  # noqa: BLE001
                ctx.warnings.append(f"{f.path}: JS/TS 분석 실패 ({e.__class__.__name__})")
    js.link()

    py = pymod.PythonAnalyzer(ctx)
    for f in files:
        if f.ext == "py":
            try:
                py.collect(f)
            except Exception as e:  # noqa: BLE001
                ctx.warnings.append(f"{f.path}: Python 분석 실패 ({e.__class__.__name__})")
    try:
        py.link()
    except Exception as e:  # noqa: BLE001
        ctx.warnings.append(f"Python 연결 분석 실패 ({e.__class__.__name__})")
    view_nodes = analyze_views(ctx, js, [f for f in files if f.ext in ("jsp", "html", "htm")])

    link_http(ctx)
    resolve_views(ctx)
    java.beans(namespaces)
    # 주입 대상 중 Bean 정의를 찾지 못한 외부 타입 (Spring)
    for d in ctx.deps:
        if d["type"] == "INJECTS" and d["to"].startswith("ext:"):
            t = d["to"][4:]
            bean = next((b for b in ctx.beans if b["type"] == t and b["stereotype"] == "@Bean"), None)
            if bean:
                d["to"] = bean["id"]
            elif not any(b["id"] == d["to"] for b in ctx.beans):
                ctx.beans.append({"id": d["to"], "name": t[:1].lower() + t[1:], "type": t, "stereotype": "외부 라이브러리",
                                  "layer": "OTHER", "external": True, "implementsIds": []})

    features = build_features(ctx)

    # 업무 흐름 생성에 쓸 AST 노드
    nodes: dict[str, tuple] = {}
    for cls in java.classes.values():
        for s, n in cls.methods:
            nodes[s["id"]] = (n, 0)
    for sid, n in js.sym_nodes.items():
        nodes[sid] = (n, 0)
    for sid, n in py.sym_nodes.items():
        nodes[sid] = (n, 0)
    nodes.update(view_nodes)
    gen = FlowGen(ctx, nodes)
    flows: dict[str, Any] = {}
    for f in features:
        try:
            flows[f["id"]] = gen.generate(f)
        except Exception as e:  # noqa: BLE001
            ctx.warnings.append(f"{f['name']}: 업무 흐름 생성 실패 ({e.__class__.__name__})")
            flows[f["id"]] = {"nodes": [], "edges": [], "generated": True}

    if not files:
        ctx.warnings.append("분석 가능한 파일이 없습니다.")
    elif not features:
        ctx.warnings.append("업무 기능(서버 요청 매핑, API 호출, 최상위 컴포넌트)을 찾지 못했습니다. 프로젝트 구조만 표시합니다.")
    if not ctx.beans and any(s in ctx.stacks for s in ("Express", "Next.js")) and "NestJS" not in ctx.stacks:
        ctx.registrations.append({"kind": "DI 컨테이너 없음", "detail": "Express/Next.js는 IoC 컨테이너 대신 모듈 import로 객체를 연결합니다",
                                  "file": "", "line": 0})

    languages: dict[str, int] = {}
    layers: dict[str, int] = {}
    for f in files:
        languages[f.language] = languages.get(f.language, 0) + 1
        layers[f.layer] = layers.get(f.layer, 0) + 1
    return {
        "name": name,
        "source": source,
        "stacks": sorted(ctx.stacks),
        "files": [{"path": f.path, "name": f.name, "language": f.language, "layer": f.layer} for f in files],
        "symbols": ctx.symbols,
        "calls": ctx.calls,
        "deps": ctx.deps,
        "features": features,
        "flows": flows,
        "autoFlows": flows,
        "explanations": [],
        "scenarios": {},
        "beans": ctx.beans,
        "registrations": ctx.registrations,
        "warnings": ctx.warnings,
        "stats": {"files": len(files), "symbols": len(ctx.symbols) - len(files), "calls": len(ctx.calls),
                  "deps": len(ctx.deps), "features": len(features), "languages": languages, "layers": layers,
                  "stacks": sorted(ctx.stacks)},
    }

"""JavaScript / TypeScript AST 분석: React · Express · NestJS · Next.js API · Prisma · Mongoose · TypeORM · SQL 클라이언트"""
from __future__ import annotations

import posixpath
import re
from dataclasses import dataclass, field

from tree_sitter import Node

from .context import Ctx, HttpCall
from .java import sql_op
from .loader import SrcFile
from .tsutil import end_line, field as fld, line, parse, string_value, txt, walk

JS_EXTS = ("js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts")
HTTP_METHODS = {"get", "post", "put", "delete", "patch", "head", "options"}
ROUTE_METHODS = HTTP_METHODS | {"all"}
CLIENT_NAMES = re.compile(r"^(axios|api|http|client|request|instance|\$http|ajax|apiClient|httpClient|fetcher|ky|superagent|got|wretch|ofetch|\$fetch|\$)$", re.I)
MONGOOSE_OPS = {"find", "findOne", "findById", "create", "save", "updateOne", "updateMany", "deleteOne", "deleteMany",
                "findByIdAndUpdate", "findByIdAndDelete", "findOneAndUpdate", "aggregate", "countDocuments", "insertMany",
                "exists", "distinct", "findAll", "findByPk", "update", "destroy", "count", "bulkCreate", "upsert"}
SQL_CLIENT_NAMES = re.compile(r"^(db|pool|client|connection|conn|knex|sql|database|mysql|pg)$", re.I)
FUNC_TYPES = ("arrow_function", "function_expression", "function", "generator_function")
JSX_TYPES = ("jsx_element", "jsx_self_closing_element", "jsx_fragment")
NEST_HTTP = {"Get", "Post", "Put", "Delete", "Patch", "All"}


def grammar_for(ext: str) -> str:
    return "tsx" if ext == "tsx" else "typescript" if ext in ("ts", "mts", "cts") else "javascript"


def has_jsx_text(f: SrcFile) -> bool:
    return f.ext in ("jsx", "tsx") or bool(re.search(r"return\s*\(?\s*<[A-Za-z]|=>\s*\(?\s*<[A-Za-z]", f.content))


def classify(f: SrcFile, frontend: bool) -> str:
    p = f.path.lower()
    c = f.content
    name = p.rsplit("/", 1)[-1]
    if re.search(r"(^|/)pages/api/", p) or re.search(r"(^|/)app/(.+/)?route\.(t|j)sx?$", p):
        return "CONTROLLER"
    if re.search(r"@Controller\(", c) or re.search(r"(^|/)(controllers?)/|\.controller\.", p):
        return "CONTROLLER"
    if re.search(r"(^|/)(routes?|routers?)/|\.routes?\.|\.router\.", p) or (
            not frontend and re.search(r"\b(router|app)\.(get|post|put|delete|patch)\(\s*['\"`]", c)):
        return "CONTROLLER"
    if f.ext in ("jsx", "tsx") and has_jsx_text(f):
        return "VIEW"
    if frontend and has_jsx_text(f):
        return "VIEW"
    if frontend and (re.search(r"(^|/)hooks?/", p) or re.match(r"use[A-Z]", f.path.rsplit("/", 1)[-1])):
        return "VIEW"
    uses_http = bool(re.search(r"\bfetch\(|\baxios\b|\$\.ajax|\bky\.", c))
    if frontend and (uses_http or re.search(r"(^|/)(api|apis|client|services?)/", p)):
        return "CLIENT"
    if re.search(r"\.entity\.|(^|/)entit(y|ies)/|(^|/)(types?|interfaces?|dto|dtos)/|\.dto\.|\.types?\.", p):
        return "DOMAIN"
    if re.search(r"(^|/)(repositor(y|ies)|daos?|models?|schemas?|db|prisma|database)/|\.(repository|repo|model|dao|schema)\.", p):
        return "MAPPER"
    if re.search(r"@Injectable\(", c) or re.search(r"(^|/)services?/|\.service\.", p):
        return "SERVICE"
    if re.search(r"(^|/)(config|configs)/|\.config\.|(^|/)(server|app|main|index)\.(t|j)s$", p) and re.search(r"express\(\)|NestFactory|createServer|listen\(", c):
        return "CONFIG"
    if name.startswith("vite.config") or name.startswith("next.config") or name.startswith("webpack"):
        return "CONFIG"
    return "OTHER"


def norm_route(path: str) -> list[str]:
    """URL → 비교용 세그먼트. 파라미터(:id, {id}, [id], ${...})는 '*'"""
    path = re.sub(r"^[a-z]+://[^/]+", "", path.strip())
    path = path.split("?")[0].split("#")[0]
    segs = []
    for s in path.split("/"):
        if not s:
            continue
        if s.startswith(":") or (s.startswith("{") and s.endswith("}")) or (s.startswith("[") and s.endswith("]")) or "${" in s:
            segs.append("*")
        else:
            segs.append(s.lower())
    return segs


def route_match(url: str, route: str) -> int:
    """요청 URL이 라우트와 맞으면 점수, 아니면 -1. 앞쪽 base/context path 차이는 허용(접미 일치).
    점수: 고정 세그먼트가 같으면 2점, 둘 다 변수 자리면 1점
    (/projects/:id 요청은 /projects/samples 보다 /projects/{project_id} 쪽이 더 맞다)"""
    u, r = norm_route(url), norm_route(route)
    if not r or len(u) < len(r):
        return -1
    tail = u[len(u) - len(r):]
    score = 0
    fixed = 0
    for a, b in zip(tail, r):
        if a == "*" and b == "*":
            score += 1
            continue
        if a == "*" or b == "*":
            continue
        if a != b:
            return -1
        score += 2
        fixed += 1
    return score if fixed > 0 or len(r) == len(u) else -1


@dataclass
class JsModule:
    file: SrcFile
    root: Node
    imports: dict[str, tuple[str | None, str]] = field(default_factory=dict)  # 로컬 이름 → (대상 파일, 가져온 이름)
    exports: dict[str, str] = field(default_factory=dict)  # 내보낸 이름 → 심볼 id
    locals: dict[str, str] = field(default_factory=dict)  # 최상위 이름 → 심볼 id
    var_class: dict[str, str] = field(default_factory=dict)  # 변수 → 클래스 이름(new X)
    routers: set[str] = field(default_factory=set)
    client_bases: dict[str, str] = field(default_factory=dict)
    prisma_vars: set[str] = field(default_factory=set)
    models: dict[str, str] = field(default_factory=dict)  # 변수 → 테이블(모델) 이름
    sql_vars: set[str] = field(default_factory=set)
    export_router: str | None = None


@dataclass
class Mount:
    file: str
    prefix: str
    target: str  # 마운트되는 라우터의 파일
    line: int


class JsAnalyzer:
    def __init__(self, ctx: Ctx) -> None:
        self.ctx = ctx
        self.mods: dict[str, JsModule] = {}
        self.sym_nodes: dict[str, Node] = {}
        self.symbol_node_ids: set[int] = set()
        self.class_fields: dict[str, dict[str, str]] = {}  # 클래스 심볼 → {필드: 타입}
        self.class_by_name: dict[str, str] = {}
        self.routes: list[dict] = []
        self.mounts: list[Mount] = []
        self.entity_by_class: dict[str, str] = {}

    # ======================= 1차: 선언 수집 =======================
    def collect(self, f: SrcFile) -> None:
        root = parse(grammar_for(f.ext), f.content)
        m = JsModule(file=f, root=root)
        self.mods[f.path] = m
        for node in root.named_children:
            self._top(m, node)

    def _top(self, m: JsModule, node: Node, exported: str | None = None, decorators: list[Node] | None = None) -> None:
        t = node.type
        if t == "import_statement":
            self._import(m, node)
        elif t == "export_statement":
            decs = [c for c in node.children if c.type == "decorator"]
            decl = fld(node, "declaration")
            is_default = any(c.type == "default" for c in node.children)
            if decl is not None:
                self._top(m, decl, "default" if is_default else "named", decs)
                return
            val = fld(node, "value")
            if val is not None:
                if val.type == "identifier":
                    m.exports["default"] = txt(val)  # 나중에 locals로 해석
                    if txt(val) in m.routers:
                        m.export_router = txt(val)
                elif val.type in FUNC_TYPES or val.type == "class":
                    base = m.file.name.split(".")[0]
                    sid = self._function(m, base if base != "index" else m.file.path.split("/")[-2] if "/" in m.file.path else base, val, val, None)
                    m.exports["default"] = sid
                elif val.type == "call_expression":
                    fn = self._first_func_arg(val)
                    if fn is not None:
                        sid = self._function(m, m.file.name.split(".")[0], fn, val, None)
                        m.exports["default"] = sid
                return
            clause = next((c for c in node.named_children if c.type == "export_clause"), None)
            if clause is not None:
                for spec in clause.named_children:
                    nm = txt(fld(spec, "name"))
                    alias = txt(fld(spec, "alias")) or nm
                    m.exports[alias] = nm
        elif t in ("function_declaration", "generator_function_declaration"):
            name = txt(fld(node, "name"))
            sid = self._function(m, name, node, node, None)
            m.locals[name] = sid
            if exported:
                m.exports["default" if exported == "default" else name] = sid
        elif t in ("class_declaration", "abstract_class_declaration", "class"):
            name = txt(fld(node, "name")) or m.file.name.split(".")[0]
            decs = (decorators or []) + [c for c in node.children if c.type == "decorator"]
            sid = self._class(m, name, node, decs)
            m.locals[name] = sid
            if exported:
                m.exports["default" if exported == "default" else name] = sid
        elif t in ("lexical_declaration", "variable_declaration"):
            for d in node.named_children:
                if d.type != "variable_declarator":
                    continue
                name_node = fld(d, "name")
                if name_node is None or name_node.type != "identifier":
                    continue
                name = txt(name_node)
                sid = self._declarator(m, name, d)
                if sid:
                    m.locals[name] = sid
                    if exported:
                        m.exports[name] = sid
                elif exported and name in m.routers:
                    m.exports[name] = name
        elif t == "expression_statement":
            e = node.named_children[0] if node.named_children else None
            if e is not None and e.type == "assignment_expression":
                self._cjs_export(m, e)

    def _import(self, m: JsModule, node: Node) -> None:
        src = string_value(fld(node, "source")) or ""
        target = self.resolve_path(m.file.path, src)
        clause = next((c for c in node.named_children if c.type == "import_clause"), None)
        if clause is None:
            return
        for c in clause.named_children:
            if c.type == "identifier":
                m.imports[txt(c)] = (target, "default")
            elif c.type == "namespace_import":
                ident = next((x for x in c.named_children if x.type == "identifier"), None)
                if ident is not None:
                    m.imports[txt(ident)] = (target, "*")
            elif c.type == "named_imports":
                for spec in c.named_children:
                    if spec.type == "import_specifier":
                        nm = txt(fld(spec, "name"))
                        alias = txt(fld(spec, "alias")) or nm
                        m.imports[alias] = (target, nm)
        if src in ("express",):
            self.ctx.stacks.add("Express")
        elif src.startswith("@nestjs/"):
            self.ctx.stacks.add("NestJS")
        elif src in ("react", "react-dom", "react-dom/client"):
            self.ctx.stacks.add("React")
        elif src.startswith("next"):
            self.ctx.stacks.add("Next.js")
        elif src == "@prisma/client":
            self.ctx.stacks.add("Prisma")
        elif src == "mongoose":
            self.ctx.stacks.add("Mongoose")
        elif src == "typeorm":
            self.ctx.stacks.add("TypeORM")
        elif src == "axios":
            self.ctx.stacks.add("Axios")

    def _cjs_export(self, m: JsModule, e: Node) -> None:
        left, right = fld(e, "left"), fld(e, "right")
        lt = txt(left)
        if lt == "module.exports":
            if right is not None and right.type == "identifier":
                m.exports["default"] = txt(right)
                if txt(right) in m.routers:
                    m.export_router = txt(right)
            elif right is not None and right.type == "object":
                for p in right.named_children:
                    if p.type == "shorthand_property_identifier":
                        m.exports[txt(p)] = txt(p)
                    elif p.type == "pair":
                        v = fld(p, "value")
                        k = txt(fld(p, "key"))
                        if v is not None and v.type == "identifier":
                            m.exports[k] = txt(v)
                        elif v is not None and v.type in FUNC_TYPES:
                            m.exports[k] = self._function(m, k, v, p, None)
        elif lt.startswith("exports.") or lt.startswith("module.exports."):
            k = lt.split(".")[-1]
            if right is not None and right.type in FUNC_TYPES:
                sid = self._function(m, k, right, e, None)
                m.locals[k] = sid
                m.exports[k] = sid
            elif right is not None and right.type == "identifier":
                m.exports[k] = txt(right)

    def resolve_path(self, from_path: str, src: str) -> str | None:
        if src.startswith("@/") or src.startswith("~/"):
            cand = ["src/" + src[2:], src[2:]]
            base_dir = from_path.split("/src/")[0] + "/src/" + src[2:] if "/src/" in from_path else None
            if base_dir:
                cand.insert(0, base_dir)
        elif src.startswith("."):
            cand = [posixpath.normpath(posixpath.join(posixpath.dirname(from_path), src))]
        else:
            return None
        files = self.ctx.file_by_path
        for c in cand:
            if c in files:
                return c
            stem = re.sub(r"\.(js|jsx|mjs|cjs)$", "", c)
            for ext in JS_EXTS:
                if f"{stem}.{ext}" in files:
                    return f"{stem}.{ext}"
            for ext in JS_EXTS:
                if f"{c}/index.{ext}" in files:
                    return f"{c}/index.{ext}"
        return None

    def _first_func_arg(self, call: Node) -> Node | None:
        args = fld(call, "arguments")
        if args is None:
            return None
        for a in args.named_children:
            if a.type in FUNC_TYPES:
                return a
            if a.type == "call_expression":
                inner = self._first_func_arg(a)
                if inner is not None:
                    return inner
        return None

    def _declarator(self, m: JsModule, name: str, d: Node) -> str | None:
        v = fld(d, "value")
        if v is None:
            return None
        while v.type in ("as_expression", "satisfies_expression", "parenthesized_expression", "await_expression") and v.named_children:
            v = v.named_children[0]
        if v.type in FUNC_TYPES:
            return self._function(m, name, v, d, None)
        if v.type == "object":
            return self._object(m, name, v, d)
        if v.type == "class":
            return self._class(m, name, v, [])
        vt = txt(v)
        if v.type == "new_expression":
            cname = txt(fld(v, "constructor"))
            if cname == "PrismaClient":
                m.prisma_vars.add(name)
            elif cname in ("Pool", "Client", "Sequelize") or "createPool" in vt:
                m.sql_vars.add(name)
            else:
                m.var_class[name] = cname
            return None
        if v.type == "call_expression":
            fn = txt(fld(v, "function"))
            if fn in ("express", "express.Router", "Router", "Router.default"):
                m.routers.add(name)
                return None
            if fn.endswith("axios.create") or fn == "create" and "axios" in m.imports:
                obj = fld(v, "arguments")
                base = ""
                if obj is not None:
                    for p in walk(obj):
                        if p.type == "pair" and txt(fld(p, "key")).strip("'\"") == "baseURL":
                            base = string_value(fld(p, "value")) or ""
                m.client_bases[name] = base
                return None
            if re.search(r"(mongoose\.)?model$", fn):
                args = fld(v, "arguments")
                first = args.named_children[0] if args is not None and args.named_children else None
                mn = string_value(first)
                if mn:
                    m.models[name] = mn
                    self._table(mn, m.file.path, line(d), end_line(d))
                return None
            if re.search(r"(sequelize|db)\.define$", fn):
                args = fld(v, "arguments")
                first = args.named_children[0] if args is not None and args.named_children else None
                mn = string_value(first)
                if mn:
                    m.models[name] = mn
                    self._table(mn, m.file.path, line(d), end_line(d))
                return None
            if re.search(r"(createPool|createConnection|knex|postgres|neon)$", fn):
                m.sql_vars.add(name)
                return None
            inner = self._first_func_arg(v)
            if inner is not None and re.search(r"(memo|forwardRef|asyncHandler|catchAsync|wrap|withAuth|observer|styled)", fn):
                return self._function(m, name, inner, d, None)
        return None

    def _table(self, name: str, file: str, start: int, end: int) -> str:
        tid = f"table:{name.upper()}"
        s = self.ctx.sym.get(tid)
        if s is None:
            self.ctx.add_symbol(id=tid, kind="table", name=name.upper(), file=file, start=start, end=end, layer="DATABASE", unique=False)
        elif not s["file"]:
            s.update(file=file, start=start, end=end)
        return tid

    def _kind_for(self, name: str, node: Node) -> str:
        if re.match(r"use[A-Z0-9]", name):
            return "hook"
        if name[:1].isupper() and any(n.type in JSX_TYPES for n in walk(node)):
            return "component"
        return "function"

    def _function(self, m: JsModule, name: str, fn: Node, span: Node, owner: str | None) -> str:
        f = m.file
        kind = self._kind_for(name, fn) if owner is None else "function"
        sid = f"{f.path}#{name}" if owner is None else f"{owner}.{name}"
        params = fld(fn, "parameters") or fld(fn, "parameter")
        s = self.ctx.add_symbol(id=sid, kind=kind, name=name, file=f.path, start=line(span), end=end_line(span),
                                layer=f.layer, owner=owner or f"file:{f.path}",
                                params=txt(params).strip("()") if params is not None else None)
        self.sym_nodes[s["id"]] = fn
        self.symbol_node_ids.add(fn.id)
        # 컴포넌트/함수 내부의 이름 있는 함수(이벤트 핸들러 등)도 심볼로 만든다
        body = fld(fn, "body")
        if owner is None and body is not None and body.type == "statement_block":
            for st in body.named_children:
                if st.type in ("lexical_declaration", "variable_declaration"):
                    for d in st.named_children:
                        if d.type == "variable_declarator":
                            v = fld(d, "value")
                            if v is not None and v.type == "call_expression" and txt(fld(v, "function")) in ("useCallback", "useMemo"):
                                v = self._first_func_arg(v)
                            nm = fld(d, "name")
                            if v is not None and v.type in FUNC_TYPES and nm is not None and nm.type == "identifier":
                                self._function(m, txt(nm), v, d, s["id"])
                elif st.type == "function_declaration":
                    self._function(m, txt(fld(st, "name")), st, st, s["id"])
        return s["id"]

    def _object(self, m: JsModule, name: str, obj: Node, span: Node) -> str | None:
        """export const userService = { list() {...}, find: (id) => ... } → 객체를 클래스처럼 취급"""
        members = []
        for p in obj.named_children:
            if p.type == "method_definition":
                members.append((txt(fld(p, "name")), p, p))
            elif p.type == "pair":
                v = fld(p, "value")
                if v is not None and v.type in FUNC_TYPES:
                    members.append((txt(fld(p, "key")).strip("'\""), v, p))
        if not members:
            return None
        f = m.file
        cs = self.ctx.add_symbol(id=f"{f.path}#{name}", kind="class", name=name, file=f.path, start=line(span),
                                 end=end_line(span), layer=f.layer, owner=f"file:{f.path}")
        for mn, fn, sp in members:
            sid = self.ctx.add_symbol(id=f"{cs['id']}.{mn}", kind="method", name=mn, file=f.path, start=line(sp),
                                      end=end_line(sp), layer=f.layer, owner=cs["id"],
                                      params=txt(fld(fn, "parameters")).strip("()") or None)["id"]
            self.sym_nodes[sid] = fn
            self.symbol_node_ids.add(fn.id)
        return cs["id"]

    def _class(self, m: JsModule, name: str, node: Node, decorators: list[Node]) -> str:
        f = m.file
        decs = [self._decorator(d) for d in decorators]
        cs = self.ctx.add_symbol(id=f"{f.path}#{name}", kind="class", name=name, file=f.path, start=line(node),
                                 end=end_line(node), layer=f.layer, owner=f"file:{f.path}")
        cs["annotations"] = [d[0] for d in decs]
        self.class_by_name.setdefault(name, cs["id"])
        fields: dict[str, str] = {}
        base_path = next((d[1] for d in decs if d[0] == "Controller"), None)
        if any(d[0] == "Entity" for d in decs):
            tname = next((d[1] for d in decs if d[0] == "Entity" and d[1]), None) or name
            self.entity_by_class[name] = self._table(tname, f.path, line(node), end_line(node))
        heritage = next((c for c in node.children if c.type == "class_heritage"), None)
        if heritage is not None:
            for c in walk(heritage):
                if c.type == "extends_clause":
                    val = fld(c, "value") or (c.named_children[0] if c.named_children else None)
                    cs["extends"] = txt(val).split("<")[0]
                elif c.type == "implements_clause":
                    cs["implements"] = [txt(x).split("<")[0] for x in c.named_children]
        if re.fullmatch(r"(React\.)?(Pure)?Component", cs.get("extends", "")):
            cs["kind"] = "component"  # 클래스 컴포넌트
        body = fld(node, "body")
        pending: list[Node] = []
        if body is not None:
            for mem in body.children:
                if mem.type == "decorator":
                    pending.append(mem)
                    continue
                if mem.type == "method_definition":
                    mn = txt(fld(mem, "name"))
                    mdecs = [self._decorator(d) for d in pending + [c for c in mem.children if c.type == "decorator"]]
                    pending = []
                    params = fld(mem, "parameters")
                    if mn == "constructor":
                        s = self.ctx.add_symbol(id=f"{cs['id']}.<init>", kind="constructor", name=name, file=f.path,
                                                start=line(mem), end=end_line(mem), layer=f.layer, owner=cs["id"],
                                                params=txt(params).strip("()"))
                        for p in (params.named_children if params is not None else []):
                            if p.type in ("required_parameter", "optional_parameter"):
                                acc = any(c.type in ("accessibility_modifier", "readonly") for c in p.children) or any(
                                    c.type == "readonly" for c in p.children)
                                pn = txt(fld(p, "pattern"))
                                ty = fld(p, "type")
                                tn = txt(ty).lstrip(":").strip() if ty is not None else ""
                                inj = next((self._decorator(d) for d in p.children if d.type == "decorator"), None)
                                if inj and inj[0] == "InjectRepository":
                                    tn = f"Repository<{inj[2]}>"
                                if acc and pn:
                                    fields[pn] = tn
                    else:
                        s = self.ctx.add_symbol(id=f"{cs['id']}.{mn}", kind="method", name=mn, file=f.path,
                                                start=line(mem), end=end_line(mem), layer=f.layer, owner=cs["id"],
                                                params=txt(params).strip("()") if params is not None else None)
                    s["annotations"] = [d[0] for d in mdecs]
                    nest = next((d for d in mdecs if d[0] in NEST_HTTP), None)
                    if nest is not None and base_path is not None:
                        s["http"] = {"method": nest[0].upper() if nest[0] != "All" else "ANY",
                                     "path": "/" + "/".join(x.strip("/") for x in (base_path, nest[1]) if x and x.strip("/"))}
                    self.sym_nodes[s["id"]] = mem
                    self.symbol_node_ids.add(mem.id)
                elif mem.type in ("public_field_definition", "field_definition"):
                    pending = []
                    pn = txt(fld(mem, "name") or fld(mem, "property"))
                    ty = fld(mem, "type")
                    if pn and ty is not None:
                        fields[pn] = txt(ty).lstrip(":").strip()
                    v = fld(mem, "value")
                    if pn and v is not None and v.type in FUNC_TYPES:
                        sid = self.ctx.add_symbol(id=f"{cs['id']}.{pn}", kind="method", name=pn, file=f.path,
                                                  start=line(mem), end=end_line(mem), layer=f.layer, owner=cs["id"])["id"]
                        self.sym_nodes[sid] = v
                        self.symbol_node_ids.add(v.id)
        self.class_fields[cs["id"]] = fields
        nest_kind = next((d[0] for d in decs if d[0] in ("Controller", "Injectable", "Module", "Entity", "Resolver")), None)
        if nest_kind in ("Controller", "Injectable", "Resolver"):
            self.ctx.stacks.add("NestJS")
            self.ctx.beans.append({
                "id": cs["id"], "name": name[:1].lower() + name[1:], "type": name, "stereotype": f"@{nest_kind}",
                "layer": f.layer, "external": False,
                "registeredAt": {"file": f.path, "start": line(node), "end": line(node)}, "implementsIds": [],
            })
            self.ctx.registrations.append({"kind": f"@{nest_kind} 데코레이터", "detail": name, "file": f.path, "line": line(node)})
        if nest_kind == "Module":
            for d in decorators:
                for p in walk(d):
                    if p.type == "pair" and txt(fld(p, "key")) in ("controllers", "providers", "imports"):
                        self.ctx.registrations.append({"kind": f"@Module {txt(fld(p, 'key'))}",
                                                       "detail": txt(fld(p, "value"))[:120], "file": f.path, "line": line(p)})
        return cs["id"]

    def _decorator(self, d: Node) -> tuple[str, str, str]:
        """@Name('arg') → (Name, 첫 문자열 인자, 첫 식별자 인자)"""
        e = d.named_children[0] if d.named_children else None
        if e is None:
            return ("", "", "")
        if e.type == "call_expression":
            name = txt(fld(e, "function")).split(".")[-1]
            args = fld(e, "arguments")
            s = next((string_value(a) for a in (args.named_children if args is not None else []) if string_value(a) is not None), "")
            ident = next((txt(a) for a in (args.named_children if args is not None else []) if a.type == "identifier"), "")
            return (name, s or "", ident)
        return (txt(e).split(".")[-1], "", "")

    # ======================= 2차: 관계 해석 =======================
    def lookup(self, m: JsModule, name: str) -> str | None:
        """모듈 안에서 이름 → 심볼 id (로컬 또는 import)"""
        if name in m.locals:
            return m.locals[name]
        imp = m.imports.get(name)
        if imp and imp[0]:
            return self.export_of(imp[0], imp[1])
        return None

    def export_of(self, path: str, name: str, depth: int = 0) -> str | None:
        tm = self.mods.get(path)
        if tm is None or depth > 4:
            return None
        v = tm.exports.get(name)
        if v is None:
            return None
        if v in self.ctx.sym:
            return v
        if v in tm.locals:
            return tm.locals[v]
        imp = tm.imports.get(v)
        if imp and imp[0]:
            return self.export_of(imp[0], imp[1], depth + 1)
        return None

    def member(self, owner_id: str | None, prop: str) -> str | None:
        if owner_id is None:
            return None
        cand = f"{owner_id}.{prop}"
        if cand in self.ctx.sym:
            return cand
        # 상속
        s = self.ctx.sym.get(owner_id)
        if s and s.get("extends") and s["extends"] in self.class_by_name:
            return self.member(self.class_by_name[s["extends"]], prop)
        return None

    def link(self) -> None:
        for m in self.mods.values():
            self._link_module(m)
        self._resolve_mounts()

    def _link_module(self, m: JsModule) -> None:
        ctx = self.ctx
        f = m.file
        # 노드 → 그 노드를 본문으로 갖는 심볼. 라우트 정의(인라인 핸들러)는 순회 중에 추가된다.
        self._node_owner: dict[int, str] = {sn.id: sid for sid, sn in self.sym_nodes.items() if self.ctx.sym[sid]["file"] == f.path}
        node_owner = self._node_owner

        def owner(node: Node) -> str:
            n = node.parent
            while n is not None:
                if n.id in node_owner:
                    return node_owner[n.id]
                n = n.parent
            return f"file:{f.path}"

        # import 의존 (구조적 관계)
        for local, (target, _) in m.imports.items():
            if target:
                ctx.add_dep(f"file:{f.path}", f"file:{target}", "IMPORTS", f.path, 1)

        for n in walk(m.root):
            t = n.type
            if t == "call_expression":
                self._call(m, n, owner(n))
            elif t in ("jsx_opening_element", "jsx_self_closing_element"):
                self._jsx(m, n, owner(n))
            elif t == "new_expression":
                cname = txt(fld(n, "constructor"))
                target = self.lookup(m, cname)
                if target and ctx.sym.get(target, {}).get("kind") == "class":
                    src = owner(n)
                    src_cls = ctx.sym.get(src, {}).get("owner") if ctx.sym.get(src, {}).get("kind") == "method" else src
                    ctx.add_dep(src_cls or src, target, "USES", f.path, line(n))

        # NestJS 생성자 주입
        for cid, fields in self.class_fields.items():
            cs = ctx.sym[cid]
            if cs["file"] != f.path:
                continue
            for fname, ftype in fields.items():
                tn = ftype.split("<")[0].strip()
                target = self.lookup(m, tn) or self.class_by_name.get(tn)
                if any(b["id"] == cid for b in ctx.beans) and tn[:1].isupper():
                    ctor = ctx.sym.get(f"{cid}.<init>")
                    # 프로젝트 밖 타입(TypeORM Repository 등)은 외부 Bean으로 표시
                    ctx.add_dep(cid, target or f"ext:{ftype}", "INJECTS", f.path, ctor["start"] if ctor else cs["start"], "constructor")

        # Next.js API 라우트 (파일 경로 = URL)
        p = f.path
        mm = re.search(r"(?:^|/)pages(/api/.+)\.(?:t|j)sx?$", p)
        if mm:
            url = re.sub(r"/index$", "", mm.group(1))
            sid = self.export_of(p, "default")
            if sid:
                ctx.sym[sid]["http"] = {"method": "ANY", "path": url}
                ctx.sym[sid]["layer"] = "CONTROLLER"
                ctx.stacks.add("Next.js")
        mm = re.search(r"(?:^|/)app(/.*)?/route\.(?:t|j)sx?$", p)
        if mm:
            url = re.sub(r"/\([^)]*\)", "", mm.group(1) or "/") or "/"
            for meth in ("GET", "POST", "PUT", "DELETE", "PATCH"):
                sid = m.exports.get(meth)
                sid = sid if sid in ctx.sym else m.locals.get(meth)
                if sid:
                    ctx.sym[sid]["http"] = {"method": meth, "path": url}
                    ctx.sym[sid]["layer"] = "CONTROLLER"
                    ctx.stacks.add("Next.js")

    # ---------- 호출 ----------
    def _call(self, m: JsModule, n: Node, frm: str) -> None:
        ctx = self.ctx
        f = m.file
        fn = fld(n, "function")
        args = fld(n, "arguments")
        arg_list = list(args.named_children) if args is not None else []
        ln = line(n)
        text = ctx.line_text(f.path, ln)
        if fn is None:
            return
        if fn.type == "await_expression" and fn.named_children:
            # 문법 특성: `await req<T>(...)` 은 (await req)<T>(...) 로 읽힌다 → 안쪽 이름을 호출 대상으로
            fn = fn.named_children[0]
        if fn.type == "identifier":
            name = txt(fn)
            if name == "fetch":
                self._http(m, frm, arg_list, None, "", ln, text)
                return
            if name in m.client_bases or name == "axios":
                self._http(m, frm, arg_list, None, m.client_bases.get(name, ""), ln, text)
                return
            if name in m.sql_vars or name == "knex":
                tbl = string_value(arg_list[0]) if arg_list else None
                if tbl:
                    self._db(frm, f.path, ln, tbl, sql_op(self._chain_op(n)), text)
                return
            target = self.lookup(m, name)
            if target is None and frm in ctx.sym:
                target = self.member(ctx.sym[frm].get("owner"), name) if ctx.sym[frm]["kind"] == "function" else None
                if target is None:
                    nested = f"{frm}.{name}"
                    target = nested if nested in ctx.sym else None
            if target:
                ctx.add_call(frm, target, ln, text)
            return
        if fn.type != "member_expression":
            return
        obj = fld(fn, "object")
        prop = txt(fld(fn, "property"))
        on = txt(obj)

        # Express 라우트 정의
        if obj is not None and obj.type == "identifier" and prop in ROUTE_METHODS | {"use"} and (
                on in m.routers or on in ("app", "router", "routes", "api", "server") and ("express" in m.imports or m.routers or "Router" in m.imports)):
            if self._route(m, n, on, prop, arg_list):
                return
        # HTTP 클라이언트
        # (단, api.get 이 프로젝트 안에 정의된 함수라면 HTTP 클라이언트가 아니라 그 함수 호출이다)
        if prop in HTTP_METHODS | {"request"} and obj is not None and obj.type == "identifier" and (
                on in m.client_bases or CLIENT_NAMES.match(on) or self._imported_client(m, on)) \
                and not self.member(self.lookup(m, on), prop):
            base = m.client_bases.get(on) or self._imported_client(m, on) or ""
            self._http(m, frm, arg_list, prop.upper() if prop != "request" else None, base, ln, text)
            return
        if on == "$" and prop in ("ajax", "get", "post", "getJSON"):
            self._http(m, frm, arg_list, {"get": "GET", "post": "POST", "getJSON": "GET"}.get(prop), "", ln, text)
            return
        # Prisma: prisma.user.findMany()
        if obj is not None and obj.type == "member_expression":
            root_obj = txt(fld(obj, "object"))
            model = txt(fld(obj, "property"))
            if root_obj in m.prisma_vars or (root_obj in ("prisma", "db") and self._imported_prisma(m, root_obj)) or root_obj == "prisma":
                if not model.startswith("$"):
                    self._db(frm, f.path, ln, model, sql_op(prop), f"{root_obj}.{model}.{prop}()")
                    ctx.stacks.add("Prisma")
                return
            # this.repo.find() / this.service.method()
            if txt(fld(obj, "object")) == "this":
                cls_id = ctx.sym.get(frm, {}).get("owner")
                ftype = self.class_fields.get(cls_id or "", {}).get(model, "")
                if ftype.startswith("Repository<"):
                    ent = ftype[len("Repository<"):-1]
                    self._db(frm, f.path, ln, self._entity_table(ent), sql_op(prop), f"{model}.{prop}()")
                    return
                tn = ftype.split("<")[0].strip()
                tmod = self.mods.get(ctx.sym[cls_id]["file"]) if cls_id in ctx.sym else None
                target_cls = (self.lookup(tmod, tn) if tmod else None) or self.class_by_name.get(tn)
                target = self.member(target_cls, prop)
                if target:
                    ctx.add_call(frm, target, ln, text)
                return
        if obj is not None and obj.type == "this":
            cls_id = ctx.sym.get(frm, {}).get("owner")
            target = self.member(cls_id, prop)
            if target:
                ctx.add_call(frm, target, ln, text)
            return
        if obj is not None and obj.type == "identifier":
            # SQL 클라이언트 (db.query('SELECT ...'))
            if (on in m.sql_vars or SQL_CLIENT_NAMES.match(on)) and prop in ("query", "execute", "raw", "run", "all", "get") and arg_list:
                sql = string_value(arg_list[0])
                if sql and re.match(r"\s*(select|insert|update|delete|with)\b", sql, re.I):
                    for tname in sql_tables(sql) or ["?"]:
                        self._db(frm, f.path, ln, tname, sql_op(sql), sql)
                    return
            # Mongoose / Sequelize 모델
            model_name = m.models.get(on)
            if model_name is None:
                target_mod = m.imports.get(on)
                if target_mod and target_mod[0] in self.mods:
                    tm = self.mods[target_mod[0]]
                    exp = tm.exports.get(target_mod[1] if target_mod[1] != "default" else "default")
                    model_name = tm.models.get(exp or "")
            if model_name and prop in MONGOOSE_OPS:
                self._db(frm, f.path, ln, model_name, sql_op(prop), f"{on}.{prop}()")
                return
            # 객체/클래스 인스턴스 메서드 호출
            target_obj = self.lookup(m, on)
            if target_obj is None and on in m.var_class:
                target_obj = self.lookup(m, m.var_class[on]) or self.class_by_name.get(m.var_class[on])
            if target_obj is None and on in m.imports and m.imports[on][1] == "*" and m.imports[on][0]:
                t2 = self.export_of(m.imports[on][0], prop)
                if t2:
                    ctx.add_call(frm, t2, ln, text)
                return
            if target_obj is None and on in m.imports and m.imports[on][0]:
                tm = self.mods.get(m.imports[on][0])
                exp = tm.exports.get(m.imports[on][1]) if tm else None
                if tm and exp in tm.var_class:
                    target_obj = tm.locals.get(tm.var_class[exp]) or self.class_by_name.get(tm.var_class[exp])
            target = self.member(target_obj, prop)
            if target:
                ctx.add_call(frm, target, ln, text)

    def _chain_op(self, n: Node) -> str:
        p = n.parent
        while p is not None and p.type in ("member_expression", "call_expression"):
            if p.type == "member_expression":
                return txt(fld(p, "property"))
            p = p.parent
        return "select"

    def _imported_client(self, m: JsModule, name: str) -> str | None:
        imp = m.imports.get(name)
        if imp and imp[0] in self.mods:
            tm = self.mods[imp[0]]
            local = tm.exports.get(imp[1], imp[1])
            if local in tm.client_bases:
                return tm.client_bases[local] or "/"
        return None

    def _imported_prisma(self, m: JsModule, name: str) -> bool:
        imp = m.imports.get(name)
        if imp and imp[0] in self.mods:
            tm = self.mods[imp[0]]
            local = tm.exports.get(imp[1], imp[1])
            return local in tm.prisma_vars
        return False

    def _entity_table(self, entity: str) -> str:
        tid = self.entity_by_class.get(entity)
        return self.ctx.sym[tid]["name"] if tid else entity

    def _http(self, m: JsModule, frm: str, args: list[Node], method: str | None, base: str, ln: int, text: str) -> None:
        if not args:
            return
        url = string_value(args[0])
        opts = args[1] if len(args) > 1 else None
        if url is None and args[0].type == "object":
            opts = args[0]
        if opts is not None and opts.type == "object":
            for p in opts.named_children:
                if p.type != "pair":
                    continue
                k = txt(fld(p, "key")).strip("'\"")
                if k in ("method", "type") and method is None:
                    method = (string_value(fld(p, "value")) or "GET").upper()
                elif k == "url" and url is None:
                    url = string_value(fld(p, "value"))
        if url is None:
            url = self._dynamic_url(m, args[0])
        if url is None:
            return
        if base and not re.match(r"^[a-z]+://", url):
            url = base.rstrip("/") + "/" + url.lstrip("/")
        self.ctx.http_calls.append(HttpCall(frm=frm, url=url, method=(method or "GET").upper(), file=m.file.path, line=ln, text=text))

    def _dynamic_url(self, m: JsModule, n: Node) -> str | None:
        """fetch(BASE + path) 처럼 변수로 만든 주소. 모듈 상수는 값으로, 모르는 값은 ':param'으로 둔다.
        (':param'만 남은 주소는 HTTP 래퍼로 보고, pipeline.expand_wrappers가 호출하는 쪽에서 실제 주소를 찾는다)"""
        t = n.type
        if t == "identifier":
            return self._const_string(m, txt(n)) or ":param"
        if t == "binary_expression" and txt(fld(n, "operator")) == "+":
            left = string_value(fld(n, "left")) or self._dynamic_url(m, fld(n, "left"))
            right = string_value(fld(n, "right")) or self._dynamic_url(m, fld(n, "right"))
            if left is None or right is None:
                return None
            return left + right
        if t in ("member_expression", "call_expression"):
            return ":param"
        return None

    def _const_string(self, m: JsModule, name: str) -> str | None:
        """최상위 const NAME = '...' (또는 env ?? '/api/v1' 같은 기본값)의 문자열"""
        for st in m.root.named_children:
            decl = st.named_children[0] if st.type == "export_statement" and st.named_children else st
            if decl.type not in ("lexical_declaration", "variable_declaration"):
                continue
            for d in decl.named_children:
                if d.type != "variable_declarator" or txt(fld(d, "name")) != name:
                    continue
                v = fld(d, "value")
                if v is None:
                    return None
                if v.type == "binary_expression" and txt(fld(v, "operator")) in ("??", "||"):
                    return string_value(fld(v, "right"))
                return string_value(v)
        return None

    def _db(self, frm: str, file: str, ln: int, table: str, op: str, text: str) -> None:
        ctx = self.ctx
        tid = ctx.ensure_table(table if table != "?" else "UNKNOWN")
        sid = f"sql:{frm}@{ln}"
        if sid not in ctx.sym:
            ctx.add_symbol(id=sid, kind="sql", name=text.split("(")[0][:60], file=file, start=ln, end=ln, layer="MAPPER",
                           owner=frm, sqlType=op, sqlText=text[:200], unique=False)
        ctx.add_call(frm, sid, ln, text)
        ctx.add_call(sid, tid, ln, text)

    # ---------- JSX ----------
    def _jsx(self, m: JsModule, n: Node, frm: str) -> None:
        ctx = self.ctx
        name_node = fld(n, "name")
        name = txt(name_node)
        ln = line(n)
        if name[:1].isupper() and "." not in name:
            target = self.lookup(m, name)
            if target and ctx.sym.get(target, {}).get("kind") in ("component", "function", "class"):
                comp = frm if ctx.sym.get(frm, {}).get("kind") == "component" else ctx.sym.get(frm, {}).get("owner", frm)
                ctx.add_call(frm, target, ln, f"<{name} />")
                ctx.add_dep(comp, target, "RENDERS", m.file.path, ln)
        # 이벤트 핸들러: onClick={handleSave}
        for attr in n.named_children:
            if attr.type != "jsx_attribute":
                continue
            an = txt(attr.named_children[0]) if attr.named_children else ""
            if not re.match(r"on[A-Z]", an):
                continue
            expr = next((c for c in attr.named_children if c.type == "jsx_expression"), None)
            ident = expr.named_children[0] if expr is not None and expr.named_children else None
            if ident is not None and ident.type == "identifier":
                hn = txt(ident)
                target = f"{frm}.{hn}" if f"{frm}.{hn}" in ctx.sym else self.lookup(m, hn)
                if target:
                    ctx.add_call(frm, target, line(attr), f"{an}={{{hn}}}")

    # ---------- Express 라우트 ----------
    def _route(self, m: JsModule, n: Node, obj: str, method: str, args: list[Node]) -> bool:
        ctx = self.ctx
        f = m.file
        if method == "use":
            prefix = string_value(args[0]) if args else None
            rest = args[1:] if prefix is not None else args
            for a in rest:
                if a.type == "identifier":
                    imp = m.imports.get(txt(a))
                    target = imp[0] if imp else (f.path if txt(a) in m.routers else None)
                    if target and target != f.path:
                        self.mounts.append(Mount(file=f.path, prefix=prefix or "", target=target, line=line(n)))
                elif a.type == "call_expression" and txt(fld(a, "function")) == "require":
                    src = string_value(a.named_children[-1].named_children[0]) if a.named_children else None
                    target = self.resolve_path(f.path, src or "")
                    if target:
                        self.mounts.append(Mount(file=f.path, prefix=prefix or "", target=target, line=line(n)))
            return True
        path = string_value(args[0]) if args else None
        if path is None:
            return False
        m.routers.add(obj)
        http = {"method": method.upper() if method != "all" else "ANY", "path": path}
        rid = ctx.add_symbol(id=f"{f.path}#{http['method']} {path}", kind="route", name=f"{http['method']} {path}",
                             file=f.path, start=line(n), end=end_line(n), layer="CONTROLLER", owner=f"file:{f.path}",
                             http=http)["id"]
        self.sym_nodes[rid] = n
        self.symbol_node_ids.add(n.id)
        self._node_owner[n.id] = rid
        handlers = args[1:]
        notes = []
        for i, h in enumerate(handlers):
            role = "handler" if i == len(handlers) - 1 else "middleware"
            target = None
            if h.type == "identifier":
                target = self.lookup(m, txt(h))
            elif h.type == "member_expression":
                o, p = txt(fld(h, "object")), txt(fld(h, "property"))
                target = self.member(self.lookup(m, o), p)
                if target is None and o in m.imports and m.imports[o][1] == "*" and m.imports[o][0]:
                    target = self.export_of(m.imports[o][0], p)
            elif h.type == "call_expression":
                inner = self._first_func_arg(h)
                if inner is None:
                    fn_name = txt(fld(h, "function"))
                    target = self.lookup(m, fn_name)
            if target:
                ctx.add_call(rid, target, line(h), f"{role}: {txt(h)[:60]}")
            notes.append(f"{role}:{txt(h)[:40]}" if h.type not in FUNC_TYPES else f"{role}:(inline)")
        ctx.sym[rid]["annotations"] = notes
        self.routes.append({"id": rid, "file": f.path, "path": path})
        ctx.stacks.add("Express")
        return True

    def _resolve_mounts(self) -> None:
        """app.use('/api/users', userRouter) 마운트를 따라 라우트의 전체 경로를 계산한다."""
        prefix_of: dict[str, str] = {}
        incoming = {mt.target for mt in self.mounts}
        roots = {mt.file for mt in self.mounts if mt.file not in incoming}

        def visit(file: str, prefix: str, depth: int) -> None:
            if depth > 5:
                return
            for mt in self.mounts:
                if mt.file == file and mt.target not in prefix_of:
                    full = "/" + "/".join(x.strip("/") for x in (prefix, mt.prefix) if x and x.strip("/"))
                    prefix_of[mt.target] = full if full != "/" else ""
                    visit(mt.target, prefix_of[mt.target], depth + 1)
        for r in roots:
            visit(r, "", 0)
        for rt in self.routes:
            pre = prefix_of.get(rt["file"], "")
            full = "/" + "/".join(x.strip("/") for x in (pre, rt["path"]) if x and x.strip("/"))
            s = self.ctx.sym[rt["id"]]
            s["http"]["path"] = full
            s["name"] = f"{s['http']['method']} {full}"
        for mt in self.mounts:
            self.ctx.registrations.append({"kind": "Express 라우터 마운트", "detail": f"{mt.prefix or '/'} → {mt.target.rsplit('/', 1)[-1]}",
                                           "file": mt.file, "line": mt.line})


def sql_tables(sql: str) -> list[str]:
    return list(dict.fromkeys(m.group(1).split(".")[-1].strip('`"[]').upper()
                              for m in re.finditer(r"\b(?:FROM|INTO|UPDATE|JOIN)\s+([`\"\[]?[A-Za-z_][\w.]*)", sql, re.I)))

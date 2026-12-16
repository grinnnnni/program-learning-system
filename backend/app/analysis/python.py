"""Python 분석기 — 함수/클래스/메서드, import, 호출, FastAPI·Flask 라우트

다른 언어 분석기(java.py, jsts.py)와 같은 결과(심볼 · 호출 · 의존)를 Ctx에 쌓는다.
  1) collect(f): 파일마다 심볼, import, 라우터 변수, 라우트 데코레이터를 모은다.
  2) link():     모든 파일을 본 뒤에 호출 대상을 찾고, include_router 접두사를 붙여 라우트 주소를 확정한다.
"""
from __future__ import annotations

import posixpath
import re
from dataclasses import dataclass, field

from tree_sitter import Node

from .context import Ctx
from .java import sql_op
from .jsts import sql_tables
from .loader import SrcFile
from .tsutil import end_line, field as fld, line, parse, txt, walk

HTTP_VERBS = {"get": "GET", "post": "POST", "put": "PUT", "delete": "DELETE", "patch": "PATCH"}
ROUTER_MAKERS = {"FastAPI", "APIRouter", "Flask", "Blueprint"}


# ---------------------------------------------------------------- 계층 분류
def classify(f: SrcFile) -> str:
    p = f.path.lower()
    c = f.content
    if re.search(r"@\w+\.(get|post|put|delete|patch|route|api_route)\(", c):
        return "CONTROLLER"
    if re.search(r"(^|/)(routers?|routes|controllers?|endpoints|views|api)/", p):
        return "CONTROLLER"
    if re.search(r"(^|/)(services?)/|_service\.py$|(^|/)service\.py$", p):
        return "SERVICE"
    if re.search(r"(^|/)(repositor(y|ies)|crud|dao|db|database)/|_(repository|repo|crud|dao)\.py$|(^|/)(crud|db|database)\.py$", p):
        return "MAPPER"
    if re.search(r"(^|/)(schemas?|models?|entities|dto)/|(^|/)(schemas?|models?)\.py$", p) \
            or re.search(r"class\s+\w+\((BaseModel|Base|db\.Model)\)", c):
        return "DOMAIN"
    if re.search(r"(^|/)(config|settings)\.py$", p):
        return "CONFIG"
    return "OTHER"


def string_of(n: Node | None) -> str | None:
    """'문자열' 노드의 값. f-string의 {..}는 ':param'으로 바꾼다."""
    if n is None or n.type != "string":
        return None
    out = []
    for c in n.children:
        if c.type == "string_content":
            out.append(txt(c))
        elif c.type == "interpolation":
            out.append(":param")
    return "".join(out)


def keyword_arg(call: Node, name: str) -> Node | None:
    args = fld(call, "arguments")
    if args is None:
        return None
    for a in args.named_children:
        if a.type == "keyword_argument" and txt(fld(a, "name")) == name:
            return fld(a, "value")
    return None


def positional_args(call: Node) -> list[Node]:
    args = fld(call, "arguments")
    if args is None:
        return []
    return [a for a in args.named_children if a.type not in ("keyword_argument", "comment")]


def snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


# ---------------------------------------------------------------- 모듈 정보
@dataclass
class PyModule:
    file: SrcFile
    root: Node
    imports: dict[str, tuple[str, str]] = field(default_factory=dict)  # 로컬 이름 → (대상 파일, 가져온 이름 | "*"=모듈 자체)
    locals: dict[str, str] = field(default_factory=dict)  # 최상위 이름 → 심볼 id
    routers: dict[str, dict] = field(default_factory=dict)  # 라우터 변수 → {kind, prefix}
    var_class: dict[str, str] = field(default_factory=dict)  # 모듈 변수 → 클래스 심볼 id (svc = UserService())


@dataclass
class Route:
    file: str
    router: str  # 라우터 변수 이름
    method: str
    path: str
    sid: str  # 핸들러 함수 심볼


@dataclass
class Include:
    file: str
    parent: str  # 붙이는 쪽 라우터 변수 (app)
    target: tuple[str, str]  # 붙는 라우터 (파일, 변수)
    prefix: str
    line: int


class PythonAnalyzer:
    def __init__(self, ctx: Ctx) -> None:
        self.ctx = ctx
        self.modules: dict[str, PyModule] = {}
        self.sym_nodes: dict[str, Node] = {}
        self.routes: list[Route] = []
        self.includes: list[Include] = []
        self.classes: dict[str, str] = {}  # 클래스 이름 → 심볼 id (프로젝트 전체, 이름이 겹치면 처음 것)
        self.bases: dict[str, list[str]] = {}  # 클래스 심볼 → 부모 클래스 이름들
        self.class_nodes: dict[str, Node] = {}
        self.model_tables: dict[str, str] = {}  # DB 모델 클래스 심볼 → 테이블 이름
        self._local_str: dict[str, str] = {}  # 지금 훑는 함수의 sql = "SELECT ..." 변수
        self.mod_index: dict[str, str] = {}  # 'app.ai.learn' 같은 점 경로 → 파일
        for f in ctx.files:
            if f.ext == "py":
                dotted = re.sub(r"\.py$", "", f.path).replace("/", ".")
                dotted = re.sub(r"\.__init__$", "", dotted)
                parts = dotted.split(".")
                # backend.app.ai.learn 이면 app.ai.learn, ai.learn ... 도 찾을 수 있게
                for i in range(len(parts)):
                    self.mod_index.setdefault(".".join(parts[i:]), f.path)

    # ------------------------------------------------------------ 1단계: 모으기
    def collect(self, f: SrcFile) -> None:
        root = parse("python", f.content)
        m = PyModule(file=f, root=root)
        self.modules[f.path] = m
        for st in root.named_children:
            self._top(m, st)

    def _top(self, m: PyModule, st: Node) -> None:
        f = m.file
        t = st.type
        if t in ("import_statement", "import_from_statement"):
            self._import(m, st)
        elif t == "decorated_definition":
            d = fld(st, "definition")
            if d is not None:
                sid = self._define(m, d, st)
                if sid and d.type == "function_definition":
                    self._route_decorators(m, st, sid)
        elif t in ("function_definition", "class_definition"):
            self._define(m, st, st)
        elif t in ("expression_statement", "assignment"):
            a = st if t == "assignment" else (st.named_children[0] if st.named_children else None)
            if a is not None and a.type == "assignment":
                self._module_var(m, a)
        elif t == "if_statement":  # if __name__ == "__main__": 같은 블록 안의 정의
            for c in st.named_children:
                if c.type == "block":
                    for s in c.named_children:
                        self._top(m, s)
        # app.include_router(...) 는 link 단계에서 호출을 훑을 때 함께 찾는다
        if t in ("call", "expression_statement"):
            call = st if t == "call" else (st.named_children[0] if st.named_children else None)
            if call is not None and call.type == "call":
                self._include(m, call)

    def _import(self, m: PyModule, st: Node) -> None:
        f = m.file
        if st.type == "import_statement":
            for n in st.children_by_field_name("name"):
                name_node = fld(n, "name") if n.type == "aliased_import" else n
                alias = txt(fld(n, "alias")) if n.type == "aliased_import" else txt(name_node).split(".")[0]
                target = self.resolve_module(f.path, txt(name_node), 0)
                if target:
                    full = target if n.type == "aliased_import" or "." not in txt(name_node) else None
                    if full:
                        m.imports[alias] = (full, "*")
                    self.ctx.add_dep(f"file:{f.path}", f"file:{target}", "IMPORTS", f.path, line(st))
            return
        mod = fld(st, "module_name")
        if mod is None:
            return
        level = 0
        mod_name = ""
        if mod.type == "relative_import":
            for c in mod.children:
                if c.type == "import_prefix":
                    level = len(txt(c))
                elif c.type == "dotted_name":
                    mod_name = txt(c)
        else:
            mod_name = txt(mod)
        base = self.resolve_module(f.path, mod_name, level)
        for n in st.children_by_field_name("name"):
            name_node = fld(n, "name") if n.type == "aliased_import" else n
            name = txt(name_node)
            alias = txt(fld(n, "alias")) if n.type == "aliased_import" else name
            # from . import ask → ask.py 모듈 자체일 수도 있다
            sub = self.resolve_module(f.path, f"{mod_name}.{name}" if mod_name else name, level)
            if sub:
                m.imports[alias] = (sub, "*")
                self.ctx.add_dep(f"file:{f.path}", f"file:{sub}", "IMPORTS", f.path, line(st))
            elif base:
                m.imports[alias] = (base, name)
                self.ctx.add_dep(f"file:{f.path}", f"file:{base}", "IMPORTS", f.path, line(st))

    def resolve_module(self, from_path: str, dotted: str, level: int) -> str | None:
        """import 이름 → 프로젝트 안의 파일 (없으면 외부 라이브러리로 보고 None)"""
        if level > 0:
            d = posixpath.dirname(from_path)
            for _ in range(level - 1):
                d = posixpath.dirname(d)
            rel = dotted.replace(".", "/") if dotted else ""
            base = posixpath.join(d, rel) if rel else d
            for cand in (base + ".py", base + "/__init__.py"):
                if cand in self.ctx.file_by_path:
                    return cand
            return None
        if not dotted:
            return None
        # 같은 폴더 기준 → 프로젝트 전체 점 경로
        hit = self.mod_index.get(dotted)
        if hit:
            return hit
        return None

    def _define(self, m: PyModule, d: Node, outer: Node, owner_cls: str | None = None) -> str | None:
        ctx = self.ctx
        f = m.file
        name = txt(fld(d, "name"))
        if not name:
            return None
        if d.type == "class_definition":
            sid = ctx.add_symbol(id=f"{f.path}#{name}", kind="class", name=name, file=f.path, start=line(outer),
                                 end=end_line(outer), layer=f.layer, owner=f"file:{f.path}")["id"]
            m.locals[name] = sid
            self.classes.setdefault(name, sid)
            sup = fld(d, "superclasses")
            self.bases[sid] = [txt(a).split(".")[-1] for a in (sup.named_children if sup is not None else [])
                               if a.type in ("identifier", "attribute")]
            self.class_nodes[sid] = d
            body = fld(d, "body")
            for st in (body.named_children if body is not None else []):
                inner = fld(st, "definition") if st.type == "decorated_definition" else st
                if inner is not None and inner.type == "function_definition":
                    mid = self._method(m, inner, st, sid, name)
                    if st.type == "decorated_definition":
                        self._route_decorators(m, st, mid)
            return sid
        sid = ctx.add_symbol(id=f"{f.path}#{name}", kind="function", name=name, file=f.path, start=line(outer),
                             end=end_line(outer), layer=f.layer, owner=f"file:{f.path}",
                             params=self._params(d))["id"]
        m.locals[name] = sid
        self.sym_nodes[sid] = d
        return sid

    def _method(self, m: PyModule, d: Node, outer: Node, cls_id: str, cls_name: str) -> str:
        f = m.file
        name = txt(fld(d, "name"))
        kind = "constructor" if name == "__init__" else "method"
        sid = self.ctx.add_symbol(id=f"{cls_id}.{name}", kind=kind, name=name, file=f.path, start=line(outer),
                                  end=end_line(outer), layer=f.layer, owner=cls_id,
                                  params=self._params(d))["id"]
        self.sym_nodes[sid] = d
        return sid

    @staticmethod
    def _params(d: Node) -> list[str]:
        ps = fld(d, "parameters")
        out = []
        for p in (ps.named_children if ps is not None else []):
            n = fld(p, "name") if p.type in ("typed_parameter", "default_parameter", "typed_default_parameter") else p
            if n is not None and n.type == "identifier" and txt(n) not in ("self", "cls"):
                out.append(txt(n))
            elif p.type == "typed_parameter" and p.named_children and p.named_children[0].type == "identifier":
                if txt(p.named_children[0]) not in ("self", "cls"):
                    out.append(txt(p.named_children[0]))
        return out

    def _module_var(self, m: PyModule, a: Node) -> None:
        left, right = fld(a, "left"), fld(a, "right")
        if left is None or right is None or left.type != "identifier":
            return
        name = txt(left)
        if right.type == "call":
            fn = txt(fld(right, "function")).split(".")[-1]
            if fn in ROUTER_MAKERS:
                kind = "flask" if fn in ("Flask", "Blueprint") else "fastapi"
                pre = string_of(keyword_arg(right, "url_prefix" if kind == "flask" else "prefix")) or ""
                m.routers[name] = {"kind": kind, "prefix": pre}
            else:
                cls = m.locals.get(fn) or self._imported_class(m, fn)
                if cls:
                    m.var_class[name] = cls
        # 이름을 모듈 변수로 기억 (다른 파일에서 import 해 갈 수 있게)
        if name not in m.locals:
            sid = self.ctx.add_symbol(id=f"{m.file.path}#{name}", kind="variable", name=name, file=m.file.path,
                                      start=line(a), end=end_line(a), layer=m.file.layer, owner=f"file:{m.file.path}")["id"]
            m.locals[name] = sid

    def _imported_class(self, m: PyModule, name: str) -> str | None:
        imp = m.imports.get(name)
        if imp and imp[1] != "*":
            return f"{imp[0]}#{imp[1]}"  # 아직 수집 전일 수 있으니 id 규칙으로 만든다
        return None

    def _route_decorators(self, m: PyModule, dd: Node, sid: str) -> None:
        for dec in dd.named_children:
            if dec.type != "decorator":
                continue
            call = next((c for c in dec.named_children if c.type == "call"), None)
            fn = fld(call, "function") if call is not None else None
            if fn is None or fn.type != "attribute":
                continue
            obj, verb = txt(fld(fn, "object")), txt(fld(fn, "attribute"))
            args = positional_args(call)
            path = string_of(args[0]) if args else None
            if path is None:
                path = string_of(keyword_arg(call, "path")) or string_of(keyword_arg(call, "rule"))
            if path is None:
                continue
            if verb in HTTP_VERBS:
                methods = [HTTP_VERBS[verb]]
            elif verb in ("route", "api_route"):
                ms = keyword_arg(call, "methods")
                methods = [string_of(x).upper() for x in (ms.named_children if ms is not None else []) if string_of(x)] or ["GET"]
            else:
                continue
            for meth in methods:
                self.routes.append(Route(file=m.file.path, router=obj, method=meth, path=path, sid=sid))

    def _include(self, m: PyModule, call: Node) -> None:
        fn = fld(call, "function")
        if fn is None or fn.type != "attribute":
            return
        verb = txt(fld(fn, "attribute"))
        if verb not in ("include_router", "register_blueprint"):
            return
        args = positional_args(call)
        if not args:
            return
        target = self._router_ref(m, args[0])
        if target is None:
            return
        pre = string_of(keyword_arg(call, "prefix" if verb == "include_router" else "url_prefix")) or ""
        self.includes.append(Include(file=m.file.path, parent=txt(fld(fn, "object")), target=target, prefix=pre, line=line(call)))

    def _router_ref(self, m: PyModule, n: Node) -> tuple[str, str] | None:
        """include_router(users.router) / include_router(router) → (라우터가 있는 파일, 변수 이름)"""
        if n.type == "identifier":
            name = txt(n)
            imp = m.imports.get(name)
            if imp:
                return (imp[0], "router" if imp[1] == "*" else imp[1])
            return (m.file.path, name)
        if n.type == "attribute":
            obj, attr = txt(fld(n, "object")), txt(fld(n, "attribute"))
            imp = m.imports.get(obj)
            if imp and imp[1] == "*":
                return (imp[0], attr)
        return None

    # ------------------------------------------------------------ 2단계: 잇기
    def link(self) -> None:
        for m in self.modules.values():
            # 클래스 변수의 import 대상이 실제로 있는지 확인
            m.var_class = {k: v for k, v in m.var_class.items() if v in self.ctx.sym}
        self._find_models()
        for sid, d in self.sym_nodes.items():
            m = self.modules[self.ctx.sym[sid]["file"]]
            self._calls(m, sid, d)
        # 모듈 최상위의 호출(app = FastAPI(); app.include_router(...))은 파일 심볼에서 나가는 호출로 둔다
        for m in self.modules.values():
            for st in m.root.named_children:
                if st.type not in ("function_definition", "class_definition", "decorated_definition"):
                    for n in walk(st):
                        if n.type == "call":
                            self._one_call(m, f"file:{m.file.path}", None, n, {})
        self._finish_routes()

    def _calls(self, m: PyModule, sid: str, d: Node) -> None:
        sym = self.ctx.sym[sid]
        cls_id = sym.get("owner") if sym["kind"] in ("method", "constructor") else None
        local_class: dict[str, str] = {}
        self._local_str = {}
        body = fld(d, "body")
        if body is None:
            return
        # 타입을 적은 매개변수: def save(self, user: User), db: Session = Depends(get_db)
        ps = fld(d, "parameters")
        for p in (ps.named_children if ps is not None else []):
            if p.type in ("typed_parameter", "typed_default_parameter"):
                ty = fld(p, "type")
                pname = fld(p, "name") if p.type == "typed_default_parameter" else (p.named_children[0] if p.named_children else None)
                tn = txt(ty).strip("'\"") if ty is not None else ""
                cid = self._lookup(m, tn) if re.fullmatch(r"\w+", tn) else None
                if pname is not None and cid and self.ctx.sym.get(cid, {}).get("kind") == "class":
                    local_class[txt(pname)] = cid
        for n in walk(body, skip=frozenset({"function_definition", "class_definition", "lambda"})):
            if n.type == "assignment":
                left, right = fld(n, "left"), fld(n, "right")
                if left is not None and right is not None and left.type == "identifier" and right.type in ("string", "concatenated_string"):
                    s = string_of(right) if right.type == "string" else "".join(string_of(c) or "" for c in right.named_children)
                    if s:
                        self._local_str[txt(left)] = s  # sql = "SELECT ..."
                if left is not None and right is not None and right.type == "call":
                    cls = self._class_of_call(m, right)
                    if cls:
                        local_class[txt(left)] = cls  # svc = UserService() / self.repo = Repo()
                        if left.type == "attribute" and cls_id:
                            self.ctx.sym[cls_id].setdefault("fields", {})[txt(fld(left, "attribute"))] = cls
                    elif left.type == "identifier":
                        mc = self._model_of(m, right, local_class)  # p = models.Project(...) / p = _get(db, id) -> Project
                        if mc:
                            local_class[txt(left)] = mc
                            continue
                        # 조회 결과도 그 모델: found = db.query(Order)...first() / db.get(Order, id)
                        for c in walk(right):
                            cf = fld(c, "function") if c.type == "call" else None
                            if cf is None:
                                continue
                            name = txt(fld(cf, "attribute")) if cf.type == "attribute" else txt(cf)
                            pa = positional_args(c)
                            if name in ("query", "get", "select", "get_or_404") and pa:
                                mc = self._model_of(m, pa[0], local_class)
                                if mc:
                                    local_class[txt(left)] = mc
                                    break
                            if cf.type == "attribute" and txt(fld(cf, "object")).endswith((".query", ".objects")):
                                mc = self._model_of(m, fld(fld(cf, "object"), "object"), local_class)
                                if mc:
                                    local_class[txt(left)] = mc
                                    break
            elif n.type == "call":
                self._one_call(m, sid, cls_id, n, local_class)

    def _class_of_call(self, m: PyModule, call: Node) -> str | None:
        fn = fld(call, "function")
        if fn is None:
            return None
        name = txt(fn)
        if fn.type == "identifier":
            cid = m.locals.get(name) or self._imported_class(m, name)
            return cid if cid and self.ctx.sym.get(cid, {}).get("kind") == "class" else None
        return None

    def _one_call(self, m: PyModule, frm: str, cls_id: str | None, call: Node, local_class: dict[str, str]) -> None:
        fn = fld(call, "function")
        if fn is None:
            return
        target = None
        if fn.type == "identifier":
            target = self._lookup(m, txt(fn))
            if target and self.ctx.sym.get(target, {}).get("kind") == "class":
                target = f"{target}.__init__" if f"{target}.__init__" in self.ctx.sym else target
        elif fn.type == "attribute":
            obj, attr = fld(fn, "object"), txt(fld(fn, "attribute"))
            target = self._member_call(m, cls_id, obj, attr, local_class)
        if target and self.ctx.sym.get(target, {}).get("kind") not in (None, "variable", "file"):
            self.ctx.add_call(frm, target, line(call), txt(call).split("\n")[0])
        elif not frm.startswith("file:"):
            self._db_call(m, frm, call, local_class)

    # ------------------------------------------------------------ DB 접근 (SQLAlchemy · Flask-SQLAlchemy · Django · SQL 문자열)
    def _find_models(self) -> None:
        """DB 모델 클래스: __tablename__ 이 있거나, Base · db.Model · models.Model · SQLModel(table=True) 를 상속"""
        def is_model(cid: str, depth: int = 0) -> bool:
            if depth > 5:
                return False
            if self._tablename(cid):
                return True
            d = self.class_nodes.get(cid)
            sup = fld(d, "superclasses") if d is not None else None
            sup_txt = txt(sup) if sup is not None else ""
            for b in self.bases.get(cid, []):
                if b in ("Base", "DeclarativeBase", "Model") or (b == "SQLModel" and "table=True" in sup_txt.replace(" ", "")):
                    return True
                if b in self.classes and self.classes[b] != cid and is_model(self.classes[b], depth + 1):
                    return True
            return False
        for cid in self.class_nodes:
            if self.bases.get(cid) and is_model(cid):
                name = self.ctx.sym[cid]["name"]
                if name in ("Base", "Model"):
                    continue
                self.model_tables[cid] = self._tablename(cid) or snake(name)

    def _tablename(self, cid: str) -> str | None:
        d = self.class_nodes.get(cid)
        body = fld(d, "body") if d is not None else None
        for st in (body.named_children if body is not None else []):
            a = st.named_children[0] if st.type == "expression_statement" and st.named_children else st
            if a.type == "assignment" and txt(fld(a, "left")) == "__tablename__":
                return string_of(fld(a, "right"))
        return None

    def _model_of(self, m: PyModule, n: Node | None, local_class: dict[str, str]) -> str | None:
        """이 식이 가리키는 DB 모델 클래스 (User · user(= User(...)) · models.User · User(...))"""
        if n is None:
            return None
        cid = None
        if n.type == "identifier":
            name = txt(n)
            cid = local_class.get(name) or self._lookup(m, name) or self.classes.get(name)
        elif n.type == "attribute":
            cid = self.classes.get(txt(fld(n, "attribute")))
        elif n.type == "call":
            cid = self._class_of_call(m, n)
            fn = fld(n, "function")
            if cid is None and fn is not None and fn.type == "attribute":  # models.Project(...)
                cid = self.classes.get(txt(fld(fn, "attribute")))
            if cid is None and fn is not None:  # p = _get(db, id) 처럼 반환 타입이 모델인 함수
                ref = self._lookup(m, txt(fn)) if fn.type == "identifier" else None
                d = self.sym_nodes.get(ref or "")
                rt = fld(d, "return_type") if d is not None else None
                if rt is not None:
                    names = re.findall(r"[A-Za-z_]\w*", txt(rt))
                    cid = next((self.classes[x] for x in names if self.classes.get(x) in self.model_tables), None)
        return cid if cid in self.model_tables else None

    @staticmethod
    def _chain_text(call: Node) -> str:
        """db.query(User).filter(...).delete() 처럼 이어진 호출 전체"""
        top = call
        while top.parent is not None and top.parent.type in ("attribute", "call"):
            top = top.parent
        return txt(top)

    def _db_call(self, m: PyModule, frm: str, call: Node, local_class: dict[str, str]) -> None:
        fn = fld(call, "function")
        args = positional_args(call)
        first = args[0] if args else None
        ln = line(call)
        text = txt(call).split("\n")[0]

        def chain_op(default: str) -> str:
            chain = self._chain_text(call)
            if re.search(r"\.delete\(", chain):
                return "DELETE"
            if re.search(r"\.update\(", chain):
                return "UPDATE"
            return default

        if fn.type == "identifier":
            name = txt(fn)
            # select(User) · insert(User) · update(User) · delete(User)
            if name in ("select", "insert", "update", "delete"):
                cid = self._model_of(m, first, local_class)
                if cid:
                    self._db(frm, m.file.path, ln, [cid], name.upper(), self._chain_text(call).split("\n")[0])
            return
        if fn.type != "attribute":
            return
        obj, attr = fld(fn, "object"), txt(fld(fn, "attribute"))
        o = txt(obj)
        # 직접 쓴 SQL: cur.execute("SELECT ..."), db.execute(text("...")), pd.read_sql(sql, conn)
        if attr in ("execute", "executemany", "executescript", "read_sql", "read_sql_query", "raw", "exec_driver_sql") and first is not None:
            sql = None
            if first.type == "string":
                sql = string_of(first)
            elif first.type == "identifier":
                sql = self._local_str.get(txt(first))
            elif first.type == "call" and txt(fld(first, "function")).split(".")[-1] == "text":
                inner = positional_args(first)
                sql = string_of(inner[0]) if inner and inner[0].type == "string" else \
                    (self._local_str.get(txt(inner[0])) if inner and inner[0].type == "identifier" else None)
            if sql and re.match(r"\s*(select|insert|update|delete|with|replace)\b", sql, re.I):
                tables = sql_tables(sql)
                self._db(frm, m.file.path, ln, tables, sql_op(sql), sql)
            return
        # Flask-SQLAlchemy: User.query.filter_by(...).first()
        if obj is not None and obj.type == "attribute" and txt(fld(obj, "attribute")) == "query":
            cid = self._model_of(m, fld(obj, "object"), local_class)
            if cid:
                self._db(frm, m.file.path, ln, [cid], chain_op("SELECT"), self._chain_text(call).split("\n")[0])
            return
        # Django: User.objects.filter(...) · create(...) · get(...)
        if obj is not None and obj.type == "attribute" and txt(fld(obj, "attribute")) == "objects":
            cid = self._model_of(m, fld(obj, "object"), local_class)
            if cid:
                self._db(frm, m.file.path, ln, [cid], chain_op(sql_op(attr)), self._chain_text(call).split("\n")[0])
            return
        session_like = re.search(r"(^|[._])(db|session|sess|db_session)$", o, re.I) is not None
        # SQLAlchemy 세션: db.query(User) · db.get(User, id) · db.scalars(select(...)) 는 안쪽 select가 맡는다
        if attr == "query" and first is not None:
            cid = self._model_of(m, first, local_class)
            if cid:
                self._db(frm, m.file.path, ln, [cid], chain_op("SELECT"), self._chain_text(call).split("\n")[0])
            return
        if attr == "get" and first is not None and session_like:
            cid = self._model_of(m, first, local_class)
            if cid:
                self._db(frm, m.file.path, ln, [cid], "SELECT", text)
            return
        if attr in ("add", "add_all", "merge", "delete") and session_like:
            cid = self._model_of(m, first, local_class)
            op = {"add": "INSERT", "add_all": "INSERT", "merge": "UPDATE", "delete": "DELETE"}[attr]
            self._db(frm, m.file.path, ln, [cid] if cid else [], op, text)
            return
        # 모델 인스턴스: user.save() · user.delete() (Django)
        if attr in ("save", "delete") and obj is not None and obj.type == "identifier":
            cid = self._model_of(m, obj, local_class)
            if cid and self.bases.get(cid) and "Model" in self.bases[cid]:
                self._db(frm, m.file.path, ln, [cid], "INSERT" if attr == "save" else "DELETE", text)

    def _db(self, frm: str, file: str, ln: int, tables: list[str], op: str, text: str) -> None:
        """tables: 모델 클래스 심볼 id 또는 SQL 속 테이블 이름"""
        ctx = self.ctx
        sid = f"sql:{frm}@{ln}"
        if sid not in ctx.sym:
            ctx.add_symbol(id=sid, kind="sql", name=text.split("(")[0][:60], file=file, start=ln, end=ln, layer="MAPPER",
                           owner=frm, sqlType=op, sqlText=text[:200], unique=False)
        ctx.add_call(frm, sid, ln, text)
        for t in tables:
            if t in self.model_tables:
                cs = ctx.sym[t]
                tid = f"table:{self.model_tables[t].upper()}"
                ts = ctx.sym.get(tid)
                if ts is None:  # 테이블 → 모델 클래스 위치
                    ctx.add_symbol(id=tid, kind="table", name=self.model_tables[t].upper(), file=cs["file"],
                                   start=cs["start"], end=cs["end"], layer="DATABASE", unique=False)
                elif not ts["file"]:
                    ts.update(file=cs["file"], start=cs["start"], end=cs["end"])
            else:
                tid = ctx.ensure_table(t)
            ctx.add_call(sid, tid, ln, text)

    def _lookup(self, m: PyModule, name: str) -> str | None:
        if name in m.locals:
            return m.locals[name]
        imp = m.imports.get(name)
        if imp and imp[1] != "*":
            return self._export_of(imp[0], imp[1])
        return None

    def _export_of(self, path: str, name: str, depth: int = 0) -> str | None:
        mod = self.modules.get(path)
        if mod is None or depth > 4:
            return None
        if name in mod.locals:
            return mod.locals[name]
        imp = mod.imports.get(name)  # __init__.py 의 재수출
        if imp and imp[1] != "*":
            return self._export_of(imp[0], imp[1], depth + 1)
        return None

    def _member_call(self, m: PyModule, cls_id: str | None, obj: Node | None, attr: str,
                     local_class: dict[str, str]) -> str | None:
        if obj is None:
            return None
        o = txt(obj)
        if o in ("self", "cls") and cls_id:
            return self._method_of(cls_id, attr)
        if o == "super()" and cls_id:
            for b in self.bases.get(cls_id, []):
                if b in self.classes:
                    hit = self._method_of(self.classes[b], attr)
                    if hit:
                        return hit
            return None
        cls = local_class.get(o)
        if cls is None and obj.type == "attribute" and txt(fld(obj, "object")) == "self" and cls_id:
            cls = self.ctx.sym[cls_id].get("fields", {}).get(txt(fld(obj, "attribute")))
        if cls is None:
            cls = m.var_class.get(o)
        if cls is None and obj.type == "identifier":
            imp = m.imports.get(o)
            if imp and imp[1] == "*":  # import 한 모듈의 함수: ask.ask_ai()
                return self._export_of(imp[0], attr)
            ref = self._lookup(m, o)
            if ref and self.ctx.sym.get(ref, {}).get("kind") == "class":  # 클래스.정적메서드()
                cls = ref
            elif ref and ref in self._var_classes():
                cls = self._var_classes()[ref]
        if cls is None:
            # 변수 이름으로 짐작: user_service.create() → UserService
            key = o.split(".")[-1].lstrip("_")
            for cname, cid in self.classes.items():
                if snake(cname) == key:
                    cls = cid
                    break
        return self._method_of(cls, attr) if cls else None

    def _var_classes(self) -> dict[str, str]:
        """다른 모듈의 변수 심볼 → 클래스 (service = UserService() 를 import 해 쓰는 경우)"""
        if not hasattr(self, "_vc"):
            self._vc = {}
            for m in self.modules.values():
                for name, cls in m.var_class.items():
                    if name in m.locals:
                        self._vc[m.locals[name]] = cls
        return self._vc

    def _method_of(self, cls_id: str, name: str, depth: int = 0) -> str | None:
        cand = f"{cls_id}.{name}"
        if cand in self.ctx.sym:
            return cand
        if depth > 4:
            return None
        for b in self.bases.get(cls_id, []):
            if b in self.classes:
                hit = self._method_of(self.classes[b], name, depth + 1)
                if hit:
                    return hit
        return None

    # ------------------------------------------------------------ 라우트 주소 확정
    def _prefixes(self, file: str, router: str, depth: int = 0) -> list[str]:
        """라우터가 앱에 붙기까지 거치는 접두사들. 아무 데도 안 붙었으면 ['']"""
        if depth > 5:
            return [""]
        ups = [i for i in self.includes if i.target == (file, router)]
        if not ups:
            return [""]
        out = []
        for inc in ups:
            mod = self.modules.get(inc.file)
            parent_pre = (mod.routers.get(inc.parent, {}).get("prefix", "") if mod else "")
            for p in self._prefixes(inc.file, inc.parent, depth + 1):
                out.append(p + parent_pre + inc.prefix)
        return out

    def _finish_routes(self) -> None:
        ctx = self.ctx
        for r in self.routes:
            mod = self.modules[r.file]
            info = mod.routers.get(r.router)
            own = info["prefix"] if info else ""
            for pre in self._prefixes(r.file, r.router):
                path = re.sub(r"/+", "/", "/" + (pre + own + r.path).lstrip("/"))
                path = re.sub(r"<(?:\w+:)?(\w+)>", r"{\1}", path)  # Flask <int:id> → {id}
                if len(path) > 1:
                    path = path.rstrip("/")
                s = ctx.sym[r.sid]
                if "http" not in s:
                    s["http"] = {"method": r.method, "path": path}
                    s["layer"] = "CONTROLLER"
                    s["annotations"].append(f"@{r.router}.{r.method.lower()}")
                elif s["http"]["path"] != path or s["http"]["method"] != r.method:
                    # 같은 함수가 여러 주소에 걸려 있으면 주소별 라우트 심볼을 따로 만들어 핸들러로 잇는다
                    rid = ctx.add_symbol(id=f"{r.file}#{r.method} {path}", kind="route", name=f"{r.method} {path}",
                                         file=r.file, start=s["start"], end=s["start"], layer="CONTROLLER",
                                         owner=f"file:{r.file}", http={"method": r.method, "path": path})["id"]
                    ctx.add_call(rid, r.sid, s["start"], f"handler: {s['name']}")

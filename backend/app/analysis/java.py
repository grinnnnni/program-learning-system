"""Java (Spring MVC · Spring Boot · Spring Data JPA) AST 분석"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from tree_sitter import Node

from .context import Ctx
from .loader import SrcFile
from .tsutil import end_line, field as fld, line, parse, txt, walk

STEREOTYPES = ("Controller", "RestController", "Service", "Repository", "Component", "Mapper", "Configuration")
JPA_BASES = {"JpaRepository", "CrudRepository", "PagingAndSortingRepository", "ListCrudRepository", "MongoRepository", "ReactiveCrudRepository"}
STD_TYPES = {
    "String", "Integer", "Long", "Double", "Float", "Boolean", "Object", "Map", "HashMap", "List", "ArrayList", "Set",
    "HashSet", "Optional", "LocalDate", "LocalDateTime", "Date", "BigDecimal", "Logger", "Model", "HttpServletRequest",
    "HttpServletResponse", "HttpSession", "ResponseEntity", "Page", "Pageable",
}
ANN_TYPES = ("marker_annotation", "annotation")
HTTP_ANN = re.compile(r"^(Get|Post|Put|Delete|Patch|Request)Mapping$")


def classify(path: str, content: str) -> str:
    name = path.rsplit("/", 1)[-1]
    if re.search(r"@(Rest)?Controller\b", content):
        return "CONTROLLER"
    if re.search(r"@Configuration\b|@SpringBootApplication\b", content):
        return "CONFIG"
    if re.search(r"@Service\b", content) or re.search(r"Service(Impl)?\.java$", name):
        return "SERVICE"
    if re.search(r"@(Mapper|Repository)\b", content) or re.search(r"(Mapper|Dao|DAO|Repository)\.java$", name) \
            or re.search(r"extends\s+(" + "|".join(JPA_BASES) + r")\b", content):
        return "MAPPER"
    if re.search(r"(VO|DTO|Dto|Entity|Exception|Request|Response)\.java$", name) or re.search(r"/(vo|dto|domain|entity|model|exception)/", path) \
            or re.search(r"@Entity\b", content):
        return "DOMAIN"
    return "OTHER"


def type_name(node: Node | None) -> str:
    """generic_type / scoped_type_identifier / array_type → 단순 타입 이름"""
    if node is None:
        return ""
    t = node.type
    if t == "generic_type":
        return type_name(node.named_children[0]) if node.named_children else ""
    if t == "array_type":
        return type_name(fld(node, "element"))
    if t in ("scoped_type_identifier", "scoped_identifier"):
        return txt(node).split(".")[-1]
    return txt(node).split("<")[0].split(".")[-1].strip()


def generic_args(node: Node | None) -> list[str]:
    if node is None or node.type != "generic_type":
        return []
    args = next((c for c in node.named_children if c.type == "type_arguments"), None)
    return [type_name(a) for a in args.named_children] if args else []


def annotations(node: Node) -> list[tuple[str, str, Node]]:
    mods = next((c for c in node.children if c.type == "modifiers"), None)
    if mods is None:
        return []
    out = []
    for a in mods.children:
        if a.type in ANN_TYPES:
            out.append((txt(fld(a, "name")).split(".")[-1], txt(a), a))
    return out


def has_modifier(node: Node, word: str) -> bool:
    mods = next((c for c in node.children if c.type == "modifiers"), None)
    return mods is not None and any(c.type == word or txt(c) == word for c in mods.children)


def sig_line(node: Node) -> int:
    """애너테이션을 제외한 선언부 첫 줄"""
    for ch in node.children:
        if ch.type == "modifiers":
            for m in ch.children:
                if m.type not in ANN_TYPES:
                    return line(m)
            continue
        return line(ch)
    return line(node)


def first_string(text: str) -> str | None:
    m = re.search(r'"([^"]*)"', text)
    return m.group(1) if m else None


def parse_mapping(anns: list[tuple[str, str, Node]]) -> dict | None:
    for name, text, _ in anns:
        m = HTTP_ANN.match(name)
        if not m:
            continue
        method = m.group(1).upper()
        if method == "REQUEST":
            mm = re.search(r"RequestMethod\.(\w+)", text)
            method = mm.group(1) if mm else "GET"
        return {"method": method, "path": first_string(text) or ""}
    return None


def join_path(a: str, b: str) -> str:
    p = re.sub(r"/+", "/", "/" + "/".join(x for x in (a, b) if x))
    return p[:-1] if len(p) > 1 and p.endswith("/") else p


@dataclass
class JField:
    name: str
    type: str
    line: int
    anns: list[str]
    final: bool


@dataclass
class JClass:
    sym: dict
    file: SrcFile
    node: Node
    pkg: str
    stereotype: str | None
    ext: str | None
    impls: list[str]
    super_args: dict[str, list[str]]
    fields: dict[str, JField] = field(default_factory=dict)
    ctor_params: list[tuple[str, str]] = field(default_factory=list)
    methods: list[tuple[dict, Node]] = field(default_factory=list)
    anns: list[str] = field(default_factory=list)


def params_of(node: Node | None) -> list[tuple[str, str]]:
    out = []
    if node is None:
        return out
    for p in node.named_children:
        if p.type in ("formal_parameter", "spread_parameter"):
            name = fld(p, "name") or next((c for c in p.named_children if c.type == "variable_declarator"), None)
            nm = txt(fld(name, "name") if name is not None and name.type == "variable_declarator" else name)
            tn = fld(p, "type") or next((c for c in p.named_children if c.type.endswith("type") or c.type == "type_identifier"), None)
            out.append((type_name(tn), nm))
    return out


class JavaAnalyzer:
    def __init__(self, ctx: Ctx) -> None:
        self.ctx = ctx
        self.classes: dict[str, JClass] = {}
        self.pending_jpa: list[tuple[JClass, dict, str | None]] = []

    # ---------------- 1차: 선언 수집 ----------------
    def collect(self, f: SrcFile) -> None:
        root = parse("java", f.content)
        pkg_node = next((c for c in root.named_children if c.type == "package_declaration"), None)
        pkg = txt(pkg_node.named_children[0]) if pkg_node is not None and pkg_node.named_children else ""
        for decl in root.named_children:
            if decl.type in ("class_declaration", "interface_declaration", "enum_declaration", "record_declaration"):
                self._class(f, decl, pkg)

    def _class(self, f: SrcFile, decl: Node, pkg: str) -> None:
        ctx = self.ctx
        name = txt(fld(decl, "name"))
        anns = annotations(decl)
        ann_names = [a[0] for a in anns]
        kind = "interface" if decl.type == "interface_declaration" else "class"
        ext = None
        impls: list[str] = []
        super_args: dict[str, list[str]] = {}
        sc = fld(decl, "superclass")
        if sc is not None and sc.named_children:
            ext = type_name(sc.named_children[0])
            super_args[ext] = generic_args(sc.named_children[0])
        ifs = fld(decl, "interfaces") or next((c for c in decl.children if c.type == "extends_interfaces"), None)
        if ifs is not None:
            tl = next((c for c in ifs.named_children if c.type == "type_list"), ifs)
            for t in tl.named_children:
                impls.append(type_name(t))
                super_args[type_name(t)] = generic_args(t)
        layer = f.layer
        if kind == "interface" and any(i in JPA_BASES for i in impls):
            layer = "MAPPER"
        sid = name if name not in ctx.sym else f"{pkg}.{name}"
        sym = ctx.add_symbol(id=sid, kind=kind, name=name, file=f.path, start=line(decl), end=end_line(decl), layer=layer,
                             fqn=f"{pkg}.{name}" if pkg else name)
        sym["annotations"] = ann_names
        cls = JClass(sym=sym, file=f, node=decl, pkg=pkg, stereotype=next((a for a in ann_names if a in STEREOTYPES), None),
                     ext=ext, impls=impls, super_args=super_args, anns=ann_names)
        self.classes[name] = cls

        class_map = parse_mapping([a for a in anns if a[0] == "RequestMapping"])
        base_path = class_map["path"] if class_map else ""
        is_rest = "RestController" in ann_names

        # JPA @Entity → 테이블
        if "Entity" in ann_names or "Document" in ann_names:
            tname = next((first_string(t) for n, t, _ in anns if n in ("Table", "Document") and first_string(t)), None) or name
            tid = f"table:{tname.upper()}"
            if tid not in ctx.sym:
                ctx.add_symbol(id=tid, kind="table", name=tname.upper(), file=f.path, start=line(decl), end=end_line(decl),
                               layer="DATABASE", unique=False)

        body = fld(decl, "body")
        if body is None:
            return
        for m in body.named_children:
            if m.type == "field_declaration":
                t = type_name(fld(m, "type"))
                fanns = [a[0] for a in annotations(m)]
                for d in m.children_by_field_name("declarator"):
                    cls.fields[txt(fld(d, "name"))] = JField(txt(fld(d, "name")), t, line(m), fanns, has_modifier(m, "final"))
            elif m.type == "constructor_declaration":
                cls.ctor_params = params_of(fld(m, "parameters"))
                s = ctx.add_symbol(id=f"{sid}.<init>", kind="constructor", name=name, file=f.path, start=sig_line(m),
                                   end=end_line(m), layer=layer, owner=sid, params=txt(fld(m, "parameters"))[1:-1])
                s["annotations"] = [a[0] for a in annotations(m)]
                cls.methods.append((s, m))
            elif m.type == "method_declaration":
                manns = annotations(m)
                mname = txt(fld(m, "name"))
                s = ctx.add_symbol(id=f"{sid}.{mname}", kind="method", name=mname, file=f.path, start=sig_line(m),
                                   end=end_line(m), layer=layer, owner=sid, returnType=txt(fld(m, "type")),
                                   params=txt(fld(m, "parameters"))[1:-1])
                s["annotations"] = [a[0] for a in manns]
                mp = parse_mapping(manns)
                if mp:
                    s["http"] = {"method": mp["method"], "path": join_path(base_path, mp["path"])}
                    if not is_rest and "ResponseBody" not in s["annotations"]:
                        for n in walk(m):
                            if n.type == "return_statement":
                                lit = next((c for c in n.named_children if c.type == "string_literal"), None)
                                if lit is not None and not txt(lit).strip('"').startswith("redirect:"):
                                    s["rendersView"] = txt(lit).strip('"')
                                    break
                # Spring Data: 파생 쿼리 / @Query
                if layer == "MAPPER" and kind == "interface":
                    q = next((t for n, t, _ in manns if n == "Query"), None)
                    self.pending_jpa.append((cls, s, q))  # 엔티티가 모두 수집된 뒤 연결
                cls.methods.append((s, m))

    def _jpa_sql(self, cls: JClass, method: dict, query: str | None) -> None:
        """Spring Data 리포지토리 메서드 → SQL 심볼 → 엔티티 테이블"""
        ctx = self.ctx
        if not any(i in JPA_BASES for i in cls.impls) and query is None:
            return
        name = method["name"]
        if query:
            sql_text = first_string(query) or query
        else:
            sql_text = f"Spring Data 메서드 이름 쿼리: {name}()"
        op = sql_op(name if not query else sql_text)
        sid = f"sql:{cls.sym['name']}.{name}"
        if sid not in ctx.sym:
            ctx.add_symbol(id=sid, kind="sql", name=name, file=method["file"], start=method["start"], end=method["end"],
                           layer="MAPPER", owner=cls.sym["id"], sqlType=op, sqlText=sql_text, unique=False)
            ctx.add_call(method["id"], sid, method["start"], f"JPA: {name}()")
            entity = next((a[0] for b, a in cls.super_args.items() if b in JPA_BASES and a), None)
            if entity:
                ent = self.classes.get(entity)
                tname = entity
                if ent is not None:
                    tsym = next((s for s in ctx.symbols if s["kind"] == "table" and s["file"] == ent.file.path), None)
                    if tsym:
                        tname = tsym["name"]
                ctx.add_call(sid, ctx.ensure_table(tname), method["start"], sql_text)

    # ---------------- 2차: 호출 / 의존 관계 ----------------
    def methods_of(self, cls: JClass | None, name: str) -> dict | None:
        guard = 0
        while cls is not None and guard < 6:
            for s, _ in cls.methods:
                if s["name"] == name and s["kind"] == "method":
                    return s
            cls = self.classes.get(cls.ext) if cls.ext else None
            guard += 1
        return None

    def impls_of(self, iface: str) -> list[JClass]:
        return [c for c in self.classes.values() if iface in c.impls and c.sym["kind"] == "class"]

    def resolve(self, cls: JClass | None, name: str) -> tuple[dict | None, dict | None]:
        if cls is None:
            return None, None
        direct = self.methods_of(cls, name)
        if cls.sym["kind"] == "interface":
            impls = self.impls_of(cls.sym["name"])
            if len(impls) == 1:
                im = self.methods_of(impls[0], name)
                if im:
                    return im, direct
            if direct is None and any(i in JPA_BASES for i in cls.impls):
                # 상속받은 Spring Data 메서드(save, findById ...)
                sid = f"{cls.sym['id']}.{name}"
                if sid not in self.ctx.sym:
                    s = self.ctx.add_symbol(id=sid, kind="method", name=name, file=cls.file.path, start=cls.sym["start"],
                                            end=cls.sym["start"], layer="MAPPER", owner=cls.sym["id"], unique=False)
                    s["annotations"] = ["inherited"]
                    cls.methods.append((s, cls.node))
                    self._jpa_sql(cls, s, None)
                return self.ctx.sym[sid], None
        return direct, None

    def link(self) -> None:
        ctx = self.ctx
        for cls, s, q in self.pending_jpa:
            self._jpa_sql(cls, s, q)
        for cls in self.classes.values():
            field_types = {k: v.type for k, v in cls.fields.items()}
            for s, node in list(cls.methods):
                if s.get("annotations") == ["inherited"]:
                    continue
                body = fld(node, "body")
                if body is None:
                    continue
                var_types = dict(field_types)
                for t, n in params_of(fld(node, "parameters")):
                    var_types[n] = t
                for n in walk(body):
                    if n.type == "local_variable_declaration":
                        t = type_name(fld(n, "type"))
                        for d in n.children_by_field_name("declarator"):
                            var_types[txt(fld(d, "name"))] = t
                    elif n.type == "catch_formal_parameter":
                        ct = next((c for c in n.named_children if c.type == "catch_type"), None)
                        if ct is not None and ct.named_children:
                            var_types[txt(fld(n, "name"))] = type_name(ct.named_children[0])
                    elif n.type == "enhanced_for_statement":
                        var_types[txt(fld(n, "name"))] = type_name(fld(n, "type"))
                for n in walk(body):
                    if n.type == "method_invocation":
                        self._invocation(cls, s, n, var_types)
                    elif n.type == "object_creation_expression":
                        tn = type_name(fld(n, "type"))
                        if tn in self.classes and tn != cls.sym["name"]:
                            ctx.add_dep(cls.sym["id"], self.classes[tn].sym["id"], "USES", cls.file.path, line(n))
            self._structure(cls)

    def _invocation(self, cls: JClass, s: dict, n: Node, var_types: dict[str, str]) -> None:
        name = txt(fld(n, "name"))
        obj = fld(n, "object")
        target_cls: JClass | None = None
        if obj is None or obj.type == "this":
            target_cls = cls
        elif obj.type == "super":
            target_cls = self.classes.get(cls.ext or "")
        elif obj.type == "identifier":
            o = txt(obj)
            t = var_types.get(o)
            target_cls = self.classes.get(t) if t else self.classes.get(o)
        elif obj.type == "field_access" and txt(fld(obj, "object")) == "this":
            t = var_types.get(txt(fld(obj, "field")))
            target_cls = self.classes.get(t) if t else None
        if target_cls is None:
            return
        to, via = self.resolve(target_cls, name)
        if to is None:
            return
        ln = line(fld(n, "name"))
        self.ctx.add_call(s["id"], to["id"], ln, self.ctx.line_text(cls.file.path, ln), via["id"] if via else None)

    def _structure(self, cls: JClass) -> None:
        ctx = self.ctx
        sid = cls.sym["id"]
        if cls.ext and cls.ext in self.classes:
            ctx.add_dep(sid, self.classes[cls.ext].sym["id"], "EXTENDS", cls.file.path, cls.sym["start"])
        for i in cls.impls:
            if i in self.classes:
                ctx.add_dep(sid, self.classes[i].sym["id"], "EXTENDS" if cls.sym["kind"] == "interface" else "IMPLEMENTS",
                            cls.file.path, cls.sym["start"])
        lombok = any(a in ("RequiredArgsConstructor", "AllArgsConstructor") for a in cls.anns)
        ctor_types = {t for t, _ in cls.ctor_params}
        for fd in cls.fields.values():
            if fd.type in STD_TYPES or not fd.type[:1].isupper():
                continue
            is_project = fd.type in self.classes
            inj = None
            if any(a in ("Autowired", "Inject", "Resource") for a in fd.anns):
                inj = "field"
            elif fd.type in ctor_types or (lombok and fd.final):
                inj = "constructor"
            else:
                setter = f"set{fd.name[:1].upper()}{fd.name[1:]}"
                if any(m["name"] == setter and "Autowired" in m.get("annotations", []) for m, _ in cls.methods):
                    inj = "setter"
            to = self.classes[fd.type].sym["id"] if is_project else f"ext:{fd.type}"
            if inj and cls.stereotype:
                ctx.add_dep(sid, to, "INJECTS", cls.file.path, fd.line, inj)
            elif is_project:
                ctx.add_dep(sid, to, "USES", cls.file.path, fd.line)
        for s, _ in cls.methods:
            types = [type_name_str(s.get("returnType") or "")] + [t for t, _ in params_from_text(s.get("params") or "")]
            for t in types:
                c = self.classes.get(t)
                if c is not None and c is not cls and c.sym["layer"] in ("DOMAIN", "OTHER"):
                    ctx.add_dep(sid, c.sym["id"], "USES", cls.file.path, s["start"])

    # ---------------- Bean / 등록 정보 ----------------
    def beans(self, mapper_namespaces: set[str]) -> None:
        ctx = self.ctx
        for cls in self.classes.values():
            st = f"@{cls.stereotype}" if cls.stereotype else None
            if st is None and cls.sym["kind"] == "interface" and (cls.sym["name"] in mapper_namespaces or any(i in JPA_BASES for i in cls.impls)):
                st = "MyBatis Mapper (XML)" if cls.sym["name"] in mapper_namespaces else "Spring Data Repository"
            if st is None:
                continue
            if cls.sym["kind"] == "interface" and st not in ("@Mapper", "@Repository", "MyBatis Mapper (XML)", "Spring Data Repository"):
                continue
            ctx.beans.append({
                "id": cls.sym["id"], "name": cls.sym["name"][:1].lower() + cls.sym["name"][1:], "type": cls.sym["name"],
                "stereotype": st, "layer": cls.sym["layer"], "external": False,
                "registeredAt": {"file": cls.file.path, "start": cls.sym["start"], "end": cls.sym["start"]},
                "implementsIds": [self.classes[i].sym["id"] for i in cls.impls if i in self.classes],
            })
            ctx.registrations.append({"kind": f"{st} 애너테이션" if st.startswith("@") else st, "detail": cls.sym["name"],
                                      "file": cls.file.path, "line": cls.sym["start"]})
            for s, _ in cls.methods:
                if "Bean" in s.get("annotations", []):
                    t = type_name_str(s.get("returnType") or "")
                    ctx.beans.append({
                        "id": f"bean:{s['name']}", "name": s["name"], "type": t, "stereotype": "@Bean", "layer": "CONFIG",
                        "external": False, "registeredAt": {"file": cls.file.path, "start": s["start"], "end": s["end"]},
                        "implementsIds": [],
                    })
                    ctx.registrations.append({"kind": "@Bean 메서드", "detail": f"{cls.sym['name']}.{s['name']}() → {t}",
                                              "file": cls.file.path, "line": s["start"]})
        for f in ctx.files:
            if f.language != "java":
                continue
            for i, ln in enumerate(f.lines):
                m = re.search(r"@(ComponentScan|MapperScan|SpringBootApplication|EnableJpaRepositories)\b(?:\(([^)]*)\))?", ln)
                if m:
                    ctx.registrations.append({"kind": f"@{m.group(1)}", "detail": (m.group(2) or "").replace('"', ""),
                                              "file": f.path, "line": i + 1})


def type_name_str(t: str) -> str:
    return re.sub(r"<.*>", "", t).replace("[]", "").strip().split(".")[-1]


def params_from_text(s: str) -> list[tuple[str, str]]:
    out, depth, cur = [], 0, ""
    for ch in s:
        depth += ch == "<"
        depth -= ch == ">"
        if ch == "," and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    if cur.strip():
        out.append(cur)
    res = []
    for p in out:
        p = re.sub(r"@\w+(\([^)]*\))?", "", p).replace("final ", "").strip()
        m = re.match(r"^(.*\S)\s+(\w+)$", p)
        if m:
            res.append((type_name_str(m.group(1)), m.group(2)))
    return res


def sql_op(text: str) -> str:
    t = text.strip()
    up = t.upper()
    for op in ("SELECT", "INSERT", "UPDATE", "DELETE"):
        if up.startswith(op):
            return op
    low = t.lower()
    if re.match(r"(find|get|read|query|search|count|exists|list|select|fetch|aggregate)", low):
        return "SELECT"
    if re.match(r"(save|insert|create|add|persist|upsert|register)", low):
        return "INSERT"
    if re.match(r"(update|modify|patch|set)", low):
        return "UPDATE"
    if re.match(r"(delete|remove|destroy|drop)", low):
        return "DELETE"
    return "SELECT"

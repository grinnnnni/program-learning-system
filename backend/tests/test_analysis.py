"""분석기 동작 검증: Spring MVC + JSP + MyBatis / React + Express + Prisma / NestJS + TypeORM"""
from app.analysis.jsts import route_match
from app.analysis.loader import collect, strip_common_root


def ids(items, key="id"):
    return {i[key] for i in items}


def call_pairs(p):
    return {(c["from"], c["to"]) for c in p["calls"]}


def feature(p, http_method, path):
    return next(f for f in p["features"] if f.get("http") == {"method": http_method, "path": path})


# ---------------- Spring MVC + JSP + MyBatis ----------------
def test_spring_layers(spring):
    layers = {f["path"].rsplit("/", 1)[-1]: f["layer"] for f in spring["files"]}
    assert layers["MemberController.java"] == "CONTROLLER"
    assert layers["MemberServiceImpl.java"] == "SERVICE"
    assert layers["MemberMapper.java"] == "MAPPER"
    assert layers["MemberMapper.xml"] == "MAPPER"
    assert layers["join.jsp"] == "VIEW"
    assert layers["schema.sql"] == "DATABASE"


def test_spring_call_chain(spring):
    calls = call_pairs(spring)
    # 인터페이스로 호출해도 주입된 구현체로 해석
    assert ("MemberController.join", "MemberServiceImpl.join") in calls
    # 같은 클래스 메서드 호출 (if 조건식 안)
    assert ("MemberServiceImpl.join", "MemberServiceImpl.isDuplicateId") in calls
    # Mapper 인터페이스 ↔ XML SQL ↔ 테이블
    assert ("MemberMapper.insertMember", "sql:MemberMapper.insertMember") in calls
    assert ("sql:MemberMapper.insertMember", "table:MEMBER") in calls
    # JSP의 fetch → Controller
    jsp = "src/main/webapp/WEB-INF/views/member/join.jsp"
    assert (f"{jsp}#join", "MemberController.join") in calls
    assert (f"{jsp}#checkId", "MemberController.checkId") in calls


def test_spring_di_and_beans(spring):
    inj = {(d["from"], d["to"], d.get("injection")) for d in spring["deps"] if d["type"] == "INJECTS"}
    assert ("MemberController", "MemberService", "constructor") in inj
    assert ("MemberServiceImpl", "bean:passwordEncoder", "constructor") in inj
    stereo = {b["id"]: b["stereotype"] for b in spring["beans"]}
    assert stereo["MemberServiceImpl"] == "@Service"
    assert stereo["bean:passwordEncoder"] == "@Bean"


def test_spring_features_and_flow(spring):
    f = feature(spring, "POST", "/member/join")
    assert f["viewSymbols"] == ["src/main/webapp/WEB-INF/views/member/join.jsp#join"]
    flow = spring["flows"][f["id"]]
    types = [n["type"] for n in flow["nodes"]]
    assert types[0] == "START" and types[-1] == "END"
    assert types.count("DATABASE") == 2 and "ERROR" in types and "CONDITION" in types
    # 예외가 Controller의 catch로 연결된다
    err = next(n for n in flow["nodes"] if n["label"].startswith("거절"))
    assert any(e["source"] == err["id"] and e["kind"] == "error" for e in flow["edges"])
    view = feature(spring, "GET", "/member/join")
    assert spring["flows"][view["id"]]["nodes"][1]["label"] == "화면 응답: join.jsp"


# ---------------- React + Express + Prisma ----------------
def test_fullstack_layers(fullstack):
    layers = {f["path"]: f["layer"] for f in fullstack["files"]}
    assert layers["frontend/src/pages/SignupPage.tsx"] == "VIEW"
    assert layers["frontend/src/api/userApi.ts"] == "CLIENT"
    assert layers["server/src/routes/user.routes.ts"] == "CONTROLLER"
    assert layers["server/src/services/user.service.ts"] == "SERVICE"
    assert layers["server/src/repositories/user.repository.ts"] == "MAPPER"
    assert {"React", "Express", "Prisma", "TypeScript"} <= set(fullstack["stacks"])


def test_fullstack_react_to_express(fullstack):
    calls = call_pairs(fullstack)
    page = "frontend/src/pages/SignupPage.tsx#SignupPage"
    assert (page, f"{page}.handleSubmit") in calls  # onSubmit={handleSubmit}
    assert (f"{page}.handleSubmit", "frontend/src/api/userApi.ts#createUser") in calls
    # axios 인스턴스(baseURL /api) + 라우터 마운트(/api/users)로 URL 일치
    assert ("frontend/src/api/userApi.ts#createUser", "server/src/routes/user.routes.ts#POST /") in calls
    route = next(s for s in fullstack["symbols"] if s["id"] == "server/src/routes/user.routes.ts#POST /")
    assert route["http"] == {"method": "POST", "path": "/api/users"}
    # 미들웨어 → 핸들러 → 서비스 → 리포지토리 → Prisma 테이블
    ctrl = "server/src/controllers/user.controller.ts#userController.create"
    assert (route["id"], "server/src/middlewares/validateSignup.ts#validateSignup") in calls
    assert (route["id"], ctrl) in calls
    assert (ctrl, "server/src/services/user.service.ts#userService.register") in calls
    assert any(t == "table:USER" for _, t in calls)
    renders = {(d["from"], d["to"]) for d in fullstack["deps"] if d["type"] == "RENDERS"}
    assert ("frontend/src/pages/UserListPage.tsx#UserListPage", "frontend/src/components/UserTable.tsx#UserTable") in renders


def test_fullstack_flow(fullstack):
    f = feature(fullstack, "POST", "/api/users")
    assert f["name"] == "userController.create"
    labels = [n["label"] for n in fullstack["flows"][f["id"]]["nodes"]]
    assert labels[1] == "미들웨어: validateSignup"
    assert labels.count("오류 응답 400") == 2  # 검증 미들웨어의 두 조건
    assert "오류 응답 409" in labels and "응답 반환 (201)" in labels
    assert len(labels) == len(set(n["id"] for n in fullstack["flows"][f["id"]]["nodes"]))


def test_fullstack_no_di_container(fullstack):
    assert fullstack["beans"] == []
    assert any(r["kind"] == "DI 컨테이너 없음" for r in fullstack["registrations"])


# ---------------- NestJS + TypeORM ----------------
def test_nest(nest):
    ctrl = "src/users/users.controller.ts#UsersController"
    svc = "src/users/users.service.ts#UsersService"
    syms = {s["id"]: s for s in nest["symbols"]}
    assert syms[f"{ctrl}.findOne"]["http"] == {"method": "GET", "path": "/users/:id"}
    assert (f"{ctrl}.create", f"{svc}.create") in call_pairs(nest)
    inj = {(d["from"], d["to"]) for d in nest["deps"] if d["type"] == "INJECTS"}
    assert (ctrl, svc) in inj
    assert "table:USERS" in syms
    assert {b["stereotype"] for b in nest["beans"]} >= {"@Controller", "@Injectable"}


# ---------------- 공통 도구 ----------------
def test_route_match():
    assert route_match("/api/users", "/api/users") > 0
    assert route_match(":param/member/join", "/member/join") > 0  # JSP context path
    assert route_match("/api/users/:param", "/api/users/:id") > 0
    assert route_match("/api/orders", "/api/users") == -1


def test_collect_filters_and_roots():
    res = collect([
        ("proj/node_modules/x/index.js", b"x"),
        ("proj/src/App.tsx", b"export default function App(){ return <div/> }"),
        ("proj/src/App.test.tsx", b"test"),
        ("proj/dist/bundle.min.js", b"x"),
        ("proj/src/Legacy.java", "public class Legacy { String s = \"한글\"; }".encode("cp949")),
    ])
    assert [f.path for f in res.files] == ["src/App.tsx", "src/Legacy.java"]
    assert "한글" in res.files[1].content
    assert strip_common_root(["src/a.ts", "src/b.ts"]) == ""

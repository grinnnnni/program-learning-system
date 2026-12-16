// 문법 학습 ③ (Python): 파이썬 파일이 쓰는 외부 라이브러리 · 표준 라이브러리 설명 사전
// ※ 사전 설명은 일반적인 지식으로 작성한 학습용 설명이다. 버전별 차이는 다루지 않는다.
import type { LibEntry } from './libCatalog.ts'

const PYDOC = 'https://docs.python.org/ko/3/library/'

/** py: 모듈 이름 (정확히 같거나 정규식), pyNames: 그 모듈에서 가져오는 이름 중 이 항목에 해당하는 것 */
export const PY_LIBS: LibEntry[] = [
  // ---------------- FastAPI ----------------
  { id: 'py-fastapi-app', name: 'FastAPI · APIRouter', lib: 'FastAPI', py: /^fastapi(\.routing)?$/, pyNames: ['FastAPI', 'APIRouter'],
    desc: 'FastAPI는 웹 API 서버 전체(앱)이고, APIRouter는 주소(URL)들을 묶어 두는 작은 묶음이다. @router.get("/users") 처럼 데코레이터로 "이 주소로 요청이 오면 이 함수를 실행"을 등록한다.',
    role: '화면(프론트엔드)이 보내는 요청을 받는 입구(컨트롤러)를 만든다. app.include_router(router, prefix="/api")로 묶음을 앱에 붙이면 주소 앞에 prefix가 붙는다.',
    caution: '최종 주소 = include_router의 prefix + APIRouter(prefix=…) + 데코레이터의 경로. 주소를 찾을 때 세 곳을 모두 본다.',
    methods: { get: '조회(GET) 주소를 등록한다', post: '등록(POST) 주소를 등록한다', put: '수정(PUT) 주소를 등록한다', patch: '부분 수정(PATCH) 주소를 등록한다', delete: '삭제(DELETE) 주소를 등록한다', include_router: '다른 라우터의 주소들을 이 앱 · 라우터에 붙인다', add_middleware: '모든 요청 앞뒤에 끼어드는 처리(미들웨어)를 붙인다', mount: '다른 앱 · 정적 파일 폴더를 주소에 연결한다', on_event: '서버 시작 · 종료 때 실행할 함수를 등록한다', exception_handler: '특정 오류가 나면 응답을 만드는 함수를 등록한다', api_route: '여러 HTTP 방식(methods)을 한 번에 등록한다' },
    docs: 'https://fastapi.tiangolo.com/ko/tutorial/bigger-applications/' },
  { id: 'py-fastapi-exc', name: 'HTTPException', lib: 'FastAPI', py: /^fastapi(\.exceptions)?$/, pyNames: ['HTTPException'],
    desc: 'raise HTTPException(status_code=404, detail="…")처럼 던지면, 함수가 그 자리에서 멈추고 해당 상태 코드의 오류 응답이 화면으로 돌아간다.',
    role: '없는 데이터(404), 권한 없음(403), 잘못된 입력(400)을 화면에 알려 준다.',
    caution: 'return이 아니라 raise다. 서비스 계층 깊은 곳에서 던져도 응답이 된다.',
    docs: 'https://fastapi.tiangolo.com/ko/tutorial/handling-errors/' },
  { id: 'py-fastapi-depends', name: 'Depends', lib: 'FastAPI', py: /^fastapi(\.params)?$/, pyNames: ['Depends', 'Security'],
    desc: '매개변수 = Depends(함수) 라고 쓰면, 요청이 올 때마다 FastAPI가 그 함수를 먼저 실행해서 결과를 매개변수에 넣어 준다 (의존성 주입).',
    role: 'DB 세션 얻기, 로그인 사용자 확인, 서비스 객체 만들기처럼 여러 API가 공통으로 쓰는 준비 작업을 한 곳에 모은다.',
    caution: '값은 화면이 보내는 것이 아니라 서버가 만든 것이다. "이 값은 어디서 왔나"를 찾을 때 Depends 안의 함수를 본다.',
    docs: 'https://fastapi.tiangolo.com/ko/tutorial/dependencies/' },
  { id: 'py-fastapi-params', name: 'Query · Path · Body · Form · File · Header', lib: 'FastAPI', py: /^fastapi(\.params)?$/, pyNames: ['Query', 'Path', 'Body', 'Form', 'File', 'Header', 'Cookie'],
    desc: '매개변수의 값을 요청의 어느 부분에서 꺼낼지 정한다. Query는 ?a=1, Path는 /users/{id}, Body는 JSON 본문, Form · File은 폼 · 업로드 파일, Header는 요청 헤더다.',
    role: '기본값 · 길이 제한 · 설명 같은 검사 규칙도 함께 붙인다 (예: Query(10, ge=1)).',
    caution: '아무것도 안 쓰면 FastAPI가 추측한다: 경로에 {이름}이 있으면 Path, Pydantic 모델이면 Body, 나머지는 Query.',
    docs: 'https://fastapi.tiangolo.com/ko/tutorial/query-params-str-validations/' },
  { id: 'py-fastapi-req', name: 'Request · Response · UploadFile · BackgroundTasks', lib: 'FastAPI', py: /^fastapi(\.\w+)?$|^starlette(\.\w+)*$/, pyNames: ['Request', 'Response', 'UploadFile', 'BackgroundTasks', 'WebSocket', 'status'],
    desc: 'Request는 들어온 요청 원본(헤더 · 쿠키 · 주소), Response는 직접 만드는 응답, UploadFile은 업로드된 파일, BackgroundTasks는 응답을 보낸 뒤에 실행할 작업, status는 상태 코드 상수 모음이다.',
    role: '자동 변환으로 부족할 때 요청 · 응답을 직접 다룬다.',
    methods: { read: '업로드 파일 내용을 읽는다 (await)', add_task: '응답 후 실행할 작업을 추가한다', json: '요청 본문을 JSON으로 읽는다 (await)', headers: '요청 · 응답 헤더' },
    docs: 'https://fastapi.tiangolo.com/ko/advanced/using-request-directly/' },
  { id: 'py-fastapi-responses', name: 'JSONResponse · FileResponse · StreamingResponse', lib: 'FastAPI', py: /^(fastapi|starlette)\.responses$/,
    desc: '응답 종류를 직접 고를 때 쓴다. JSONResponse는 JSON, FileResponse는 파일 다운로드, StreamingResponse는 조금씩 흘려보내는 응답, HTMLResponse · RedirectResponse도 있다.',
    role: '상태 코드 · 헤더를 직접 정하거나 파일 · 스트림을 내려줄 때 쓴다. 그냥 dict를 return하면 FastAPI가 JSONResponse로 바꿔 준다.',
    docs: 'https://fastapi.tiangolo.com/ko/advanced/custom-response/' },
  { id: 'py-fastapi-etc', name: 'FastAPI 부가 기능', lib: 'FastAPI', py: /^(fastapi|starlette)(\.\w+)*$/,
    desc: 'FastAPI · Starlette가 제공하는 부가 도구다 (CORS 미들웨어, 정적 파일, 보안 스킴 등).',
    role: '서버 설정 · 보안 · 정적 파일 제공처럼 업무 로직 밖의 준비 작업에 쓴다.',
    docs: 'https://fastapi.tiangolo.com/ko/reference/' },
  { id: 'py-uvicorn', name: 'uvicorn', lib: 'uvicorn', py: /^uvicorn(\.\w+)*$/,
    desc: 'FastAPI 앱을 실제로 띄워서 요청을 받게 해 주는 서버 프로그램이다.',
    role: 'uvicorn.run(app, port=8000) 또는 명령줄 uvicorn main:app --reload 로 서버를 시작한다.',
    methods: { run: '서버를 시작한다' },
    docs: 'https://www.uvicorn.org/' },
  // ---------------- Pydantic ----------------
  { id: 'py-pydantic-model', name: 'BaseModel', lib: 'Pydantic', py: /^pydantic(\.main)?$/, pyNames: ['BaseModel', 'RootModel', 'create_model'],
    desc: 'class UserCreate(BaseModel): name: str 처럼 필드와 타입을 적으면, 데이터를 받을 때 자동으로 타입 검사 · 변환을 해 주는 클래스가 된다.',
    role: 'FastAPI에서 요청 본문(JSON)과 응답의 모양을 정한다 (DTO). 잘못된 값이 오면 422 오류가 자동으로 나간다.',
    caution: 'v2부터 .dict() → .model_dump(), .parse_obj() → .model_validate()로 이름이 바뀌었다.',
    methods: { model_dump: '모델 → dict (v2)', dict: '모델 → dict (v1)', model_dump_json: '모델 → JSON 문자열', model_validate: 'dict 등 → 모델 (검사 포함)', model_copy: '복사본을 만든다', json: '모델 → JSON 문자열 (v1)', parse_obj: 'dict → 모델 (v1)' },
    docs: 'https://docs.pydantic.dev/latest/concepts/models/' },
  { id: 'py-pydantic-etc', name: 'Field · validator · 타입', lib: 'Pydantic', py: /^pydantic(\.\w+)*$|^pydantic_settings$/,
    desc: 'Field는 필드의 기본값 · 제한(길이 · 범위) · 설명을, field_validator · model_validator는 직접 만든 검사 규칙을, EmailStr · SecretStr 같은 것은 특별한 검사가 붙은 타입을 뜻한다. BaseSettings는 환경 변수를 읽어 설정 객체로 만든다.',
    role: '들어오는 데이터의 규칙을 모델 안에 모아 둔다.',
    docs: 'https://docs.pydantic.dev/latest/concepts/fields/' },
  // ---------------- SQLAlchemy ----------------
  { id: 'py-sa-orm', name: 'Session · relationship (ORM)', lib: 'SQLAlchemy', py: /^sqlalchemy\.orm(\.\w+)*$/,
    desc: 'ORM은 DB 테이블을 파이썬 클래스로 다루게 해 준다. Session은 DB와의 대화 창구로, 객체를 add하고 commit하면 INSERT · UPDATE SQL이 실행된다. relationship은 테이블 사이의 연결(외래 키)을 속성으로 쓰게 한다.',
    role: '리포지토리 계층에서 DB 조회 · 저장을 한다. 보통 Depends(get_db)로 요청마다 세션을 받는다.',
    caution: 'commit 전까지는 DB에 반영되지 않는다. 오류가 나면 rollback 한다.',
    methods: { add: '저장할 객체를 세션에 넣는다', commit: '변경 내용을 DB에 확정한다', rollback: '확정 전 변경을 되돌린다', refresh: 'DB에서 값을 다시 읽어 온다 (자동 생성 id 등)', query: '조회를 시작한다 (옛 방식)', execute: 'SQL · select문을 실행한다', scalars: '실행 결과에서 객체만 꺼낸다', get: '기본 키로 하나를 찾는다', delete: '객체를 삭제 대상으로 표시한다', close: '세션을 닫는다', flush: 'commit 전에 SQL을 미리 보낸다' },
    docs: 'https://docs.sqlalchemy.org/en/20/orm/session_basics.html' },
  { id: 'py-sa-core', name: 'create_engine · Column · select', lib: 'SQLAlchemy', py: /^sqlalchemy(\.\w+)*$/,
    desc: 'create_engine은 DB 접속 정보, Column · Integer · String은 테이블의 열 정의, select · insert · update는 파이썬 코드로 SQL을 만드는 도구다.',
    role: '모델(테이블) 정의와 SQL 작성에 쓴다. select(User).where(User.id == 1) → SELECT … WHERE id = 1.',
    methods: { where: '조건(WHERE)을 붙인다', order_by: '정렬(ORDER BY)', limit: '개수 제한(LIMIT)', join: '테이블 연결(JOIN)', filter: '조건(WHERE)을 붙인다', all: '결과 전부를 목록으로', first: '첫 결과 하나', connect: 'DB에 연결한다' },
    docs: 'https://docs.sqlalchemy.org/en/20/tutorial/index.html' },
  // ---------------- Flask ----------------
  { id: 'py-flask-app', name: 'Flask · Blueprint', lib: 'Flask', py: /^flask$/, pyNames: ['Flask', 'Blueprint'],
    desc: 'Flask는 웹 서버 앱, Blueprint는 주소들의 묶음이다. @bp.route("/items/<int:id>", methods=["GET"]) 로 "이 주소면 이 함수"를 등록한다.',
    role: '요청을 받는 입구(컨트롤러)를 만든다. app.register_blueprint(bp, url_prefix="/api")로 묶음을 붙이면 주소 앞에 prefix가 붙는다.',
    caution: '<int:id>는 주소 속 값을 int로 바꿔 함수 매개변수 id로 넘긴다.',
    methods: { route: '주소와 함수를 연결한다', get: 'GET 주소를 등록한다', post: 'POST 주소를 등록한다', register_blueprint: '다른 묶음을 앱에 붙인다', run: '개발용 서버를 시작한다', before_request: '모든 요청 전에 실행할 함수를 등록한다', errorhandler: '오류별 응답 함수를 등록한다' },
    docs: 'https://flask.palletsprojects.com/en/stable/quickstart/' },
  { id: 'py-flask-req', name: 'request · jsonify · abort', lib: 'Flask', py: /^flask$/, pyNames: ['request', 'jsonify', 'abort', 'make_response', 'g', 'session', 'redirect', 'url_for', 'current_app'],
    desc: 'request는 지금 들어온 요청(어디서나 import해서 꺼내 씀), jsonify는 dict → JSON 응답, abort(404)는 그 자리에서 오류 응답을 보내고 멈춘다. g · session은 요청 · 로그인 동안 값을 담아 두는 곳이다.',
    role: '요청 본문은 request.json(또는 get_json()), 쿼리는 request.args, 폼은 request.form으로 꺼낸다.',
    caution: 'FastAPI와 달리 요청 값이 매개변수로 오지 않는다. 함수 안의 request.… 를 찾아야 한다.',
    methods: { get_json: '요청 본문 JSON을 꺼낸다', json: '요청 본문 JSON', args: '쿼리 문자열 (?a=1)', form: '폼 데이터', files: '업로드 파일', headers: '요청 헤더', method: 'HTTP 방식 (GET · POST …)' },
    docs: 'https://flask.palletsprojects.com/en/stable/api/#incoming-request-data' },
  { id: 'py-flask-etc', name: 'Flask 확장', lib: 'Flask', py: /^flask(_\w+)?(\.\w+)*$/,
    desc: 'Flask 본체 또는 확장 패키지(flask_sqlalchemy, flask_cors, flask_login 등)의 기능이다.',
    role: 'DB 연결 · CORS · 로그인처럼 Flask에 기능을 덧붙인다.',
    docs: 'https://flask.palletsprojects.com/en/stable/extensions/' },
  { id: 'py-django', name: 'Django', lib: 'Django', py: /^django(\.\w+)*$|^rest_framework(\.\w+)*$/,
    desc: 'Django는 모델(DB) · 뷰(요청 처리) · URL 설정 · 관리자 화면을 모두 갖춘 웹 프레임워크다. rest_framework(DRF)는 그 위에서 API를 만드는 도구다.',
    role: 'models.py는 테이블, views.py는 요청 처리, urls.py는 주소 연결을 맡는다.',
    docs: 'https://docs.djangoproject.com/ko/stable/' },
  // ---------------- HTTP 클라이언트 · AI ----------------
  { id: 'py-requests', name: 'requests', lib: 'requests', py: /^requests(\.\w+)*$/,
    desc: '파이썬에서 다른 서버로 HTTP 요청을 보내는 가장 흔한 라이브러리다. requests.get(url)의 결과에서 .status_code, .json()을 꺼낸다.',
    role: '외부 API 호출, 웹 페이지 다운로드에 쓴다.',
    caution: '기본으로 시간 제한이 없다. timeout=… 을 주는 것이 좋다. 4xx · 5xx도 예외가 아니므로 raise_for_status()로 확인한다.',
    methods: { get: 'GET 요청', post: 'POST 요청', put: 'PUT 요청', delete: 'DELETE 요청', Session: '연결을 재사용하는 세션', json: '응답 본문을 JSON으로', raise_for_status: '실패 응답이면 예외를 던진다' },
    docs: 'https://requests.readthedocs.io/en/latest/' },
  { id: 'py-httpx', name: 'httpx', lib: 'httpx', py: /^httpx(\.\w+)*$/,
    desc: 'requests와 비슷하지만 async(await)도 지원하는 HTTP 클라이언트다. httpx.AsyncClient()로 비동기 요청을 보낸다.',
    role: 'FastAPI 같은 비동기 서버 안에서 외부 API를 부를 때 쓴다. 테스트에서 앱을 직접 부를 때도 쓴다.',
    methods: { get: 'GET 요청', post: 'POST 요청', Client: '동기 클라이언트', AsyncClient: '비동기 클라이언트 (async with)', json: '응답 본문을 JSON으로', raise_for_status: '실패 응답이면 예외를 던진다', stream: '응답을 조금씩 읽는다' },
    docs: 'https://www.python-httpx.org/' },
  { id: 'py-anthropic', name: 'Anthropic (Claude API)', lib: 'anthropic', py: /^anthropic(\.\w+)*$/,
    desc: 'Claude AI 모델을 부르는 공식 파이썬 라이브러리다. client.messages.create(model=…, messages=[…])로 질문을 보내고 답을 받는다.',
    role: '서버에서 AI에게 프롬프트를 보내고 결과 텍스트를 받아 화면으로 돌려준다.',
    caution: 'API 키는 코드에 쓰지 않고 환경 변수(ANTHROPIC_API_KEY)로 둔다. 호출마다 비용이 든다.',
    methods: { Anthropic: '동기 클라이언트를 만든다', AsyncAnthropic: '비동기 클라이언트를 만든다', messages: '메시지(대화) API', create: '요청을 보내 응답을 받는다', stream: '응답을 조금씩 받는다', AuthenticationError: 'API 키가 틀렸을 때의 오류', PermissionDeniedError: '권한이 없을 때의 오류', RateLimitError: '요청이 너무 많을 때의 오류 (잠시 후 재시도)', APIStatusError: 'API가 오류 상태 코드를 돌려줬을 때의 오류', APIConnectionError: '네트워크로 연결하지 못했을 때의 오류', APIError: 'API 오류 전체의 부모' },
    docs: 'https://docs.claude.com/en/api/client-sdks' },
  { id: 'py-openai', name: 'OpenAI API', lib: 'openai', py: /^openai(\.\w+)*$/,
    desc: 'OpenAI 모델을 부르는 파이썬 라이브러리다.',
    role: '서버에서 AI에게 요청을 보내고 결과를 받는다.',
    caution: 'API 키는 환경 변수로 둔다.',
    docs: 'https://platform.openai.com/docs/libraries' },
  // ---------------- 테스트 ----------------
  { id: 'py-pytest', name: 'pytest', lib: 'pytest', py: /^(pytest|_pytest)(\.\w+)*$/,
    desc: 'test_로 시작하는 함수를 찾아 실행하고 assert가 맞는지 검사하는 테스트 도구다. @pytest.fixture는 테스트 준비물(데이터 · 객체)을 만들어 매개변수로 넣어 준다.',
    role: '코드가 의도대로 동작하는지 자동으로 확인한다.',
    methods: { fixture: '테스트 준비물을 등록한다', mark: '테스트에 표시를 붙인다 (skip · parametrize 등)', raises: '예외가 나야 성공인 검사', parametrize: '같은 테스트를 여러 값으로 반복' },
    docs: 'https://docs.pytest.org/en/stable/' },
  // ---------------- 표준 라이브러리 ----------------
  { id: 'py-os', name: 'os · os.path', lib: 'Python 표준 (os)', py: /^os(\.path)?$/,
    desc: '운영체제 기능을 쓰는 모듈이다. 환경 변수(os.environ · os.getenv), 파일 · 폴더 다루기, 경로 이어 붙이기(os.path.join)를 한다.',
    role: '설정값(API 키 · DB 주소)을 환경 변수에서 읽거나 파일 경로를 만들 때 쓴다.',
    methods: { getenv: '환경 변수를 읽는다 (없으면 None 또는 기본값)', environ: '환경 변수 전체 (dict처럼)', path: '경로 도구 모음 (join · exists · basename …)', listdir: '폴더 안 이름 목록', makedirs: '중간 폴더까지 만든다', remove: '파일을 지운다', walk: '하위 폴더까지 차례로 돈다', getcwd: '현재 작업 폴더', join: '경로 조각을 이어 붙인다', exists: '있는지 확인한다', basename: '마지막 이름(파일명)', dirname: '상위 폴더 경로', splitext: '이름과 확장자를 나눈다', abspath: '절대 경로로 바꾼다' },
    docs: PYDOC + 'os.html' },
  { id: 'py-pathlib', name: 'Path (pathlib)', lib: 'Python 표준 (pathlib)', py: 'pathlib',
    desc: '파일 · 폴더 경로를 객체로 다룬다. Path("a") / "b.txt" 처럼 / 로 경로를 이어 붙인다.',
    role: '파일 읽기 · 쓰기, 폴더 탐색을 짧게 쓴다 (os.path의 새 방식).',
    methods: { read_text: '파일 전체를 문자열로 읽는다', write_text: '문자열을 파일에 쓴다', read_bytes: '파일 전체를 바이트로 읽는다', exists: '있는지 확인한다', mkdir: '폴더를 만든다 (parents=True면 중간 폴더까지)', iterdir: '폴더 안 항목들', glob: '패턴에 맞는 파일 찾기', rglob: '하위 폴더까지 패턴 찾기', resolve: '절대 경로로 바꾼다', name: '마지막 이름(파일명)', suffix: '확장자', parent: '상위 폴더', stem: '확장자를 뺀 이름', is_file: '파일인지', is_dir: '폴더인지', open: '파일을 연다', relative_to: '기준 경로에서의 상대 경로', home: '사용자 홈 폴더', cwd: '현재 작업 폴더', with_suffix: '확장자를 바꾼 경로', unlink: '파일을 지운다' },
    docs: PYDOC + 'pathlib.html' },
  { id: 'py-json', name: 'json', lib: 'Python 표준 (json)', py: 'json',
    desc: '파이썬 값(dict · list) ↔ JSON 문자열을 서로 바꾼다.',
    role: '파일 · 외부 응답의 JSON을 읽거나, 데이터를 JSON으로 저장할 때 쓴다.',
    caution: 's가 붙은 loads · dumps는 문자열, s가 없는 load · dump는 파일을 다룬다. 한글을 그대로 쓰려면 ensure_ascii=False.',
    methods: { loads: 'JSON 문자열 → 파이썬 값', dumps: '파이썬 값 → JSON 문자열', load: '파일의 JSON → 파이썬 값', dump: '파이썬 값 → 파일에 JSON으로', JSONDecodeError: 'JSON 형식이 잘못됐을 때의 오류' },
    docs: PYDOC + 'json.html' },
  { id: 'py-re', name: 're (정규식)', lib: 'Python 표준 (re)', py: 're',
    desc: '정규식(문자열 패턴)으로 찾기 · 바꾸기 · 나누기를 한다. 패턴은 보통 r"…"(raw 문자열)로 쓴다.',
    role: '입력 형식 검사, 문자열에서 일부 꺼내기에 쓴다.',
    methods: { match: '문자열 맨 앞이 패턴과 맞는지', search: '어디든 처음 맞는 곳을 찾는다', fullmatch: '전체가 패턴과 맞는지', findall: '맞는 것을 모두 목록으로', finditer: '맞는 것을 하나씩 꺼낸다', sub: '맞는 곳을 바꾼다', split: '패턴으로 나눈다', compile: '패턴을 미리 만들어 재사용한다', group: '찾은 부분 (괄호 묶음)', escape: '특수문자를 글자 그대로로 바꾼다' },
    docs: PYDOC + 're.html' },
  { id: 'py-datetime', name: 'datetime', lib: 'Python 표준 (datetime)', py: 'datetime',
    desc: '날짜(date) · 시각(datetime) · 시간 간격(timedelta)을 다룬다.',
    role: '생성일 기록, 기간 계산, 날짜 문자열 변환에 쓴다.',
    caution: 'datetime.now()는 시간대 정보가 없다. 서버 간 비교에는 datetime.now(timezone.utc)를 쓴다.',
    methods: { now: '지금 시각', utcnow: '지금 UTC 시각 (권장되지 않음)', today: '오늘 날짜', strftime: '날짜 → 문자열 (형식 지정)', strptime: '문자열 → 날짜', isoformat: 'ISO 형식 문자열로', fromisoformat: 'ISO 문자열 → 날짜', timestamp: '1970년부터의 초', date: '날짜 부분만' },
    docs: PYDOC + 'datetime.html' },
  { id: 'py-typing', name: 'typing (타입 힌트)', lib: 'Python 표준 (typing)', py: /^(typing|typing_extensions|collections\.abc)$/,
    desc: 'List[str], Optional[int], Dict[str, Any] 처럼 변수 · 매개변수의 타입을 적는 도구다. 실행에는 영향이 없고 읽는 사람 · 편집기 · Pydantic이 쓴다.',
    role: 'Optional[X]는 "X 또는 None", Union[A, B]는 "A 또는 B", Any는 "아무 타입", Literal["a"]은 "정해진 값만"이다.',
    caution: '파이썬 3.10+에서는 Optional[int] 대신 int | None, List[str] 대신 list[str]로도 쓴다.',
    docs: PYDOC + 'typing.html' },
  { id: 'py-dataclasses', name: 'dataclass', lib: 'Python 표준 (dataclasses)', py: 'dataclasses',
    desc: '@dataclass를 붙이면 필드만 적어도 __init__ · __repr__ · __eq__ 를 자동으로 만들어 준다 (Java Lombok과 비슷).',
    role: '데이터를 담는 단순한 클래스를 짧게 만든다.',
    methods: { field: '필드의 기본값 · 옵션 (default_factory=list 등)', asdict: '객체 → dict' },
    docs: PYDOC + 'dataclasses.html' },
  { id: 'py-logging', name: 'logging', lib: 'Python 표준 (logging)', py: 'logging',
    desc: '로그를 남기는 도구다. 레벨(debug · info · warning · error)에 따라 기록 여부를 설정으로 바꾼다.',
    role: '오류 원인 추적, 주요 처리 이력 기록에 쓴다 (print 대신). 보통 logger = logging.getLogger(__name__).',
    methods: { getLogger: '이 모듈용 로거를 얻는다', basicConfig: '로그 형식 · 레벨을 설정한다', info: '일반 정보 로그', warning: '경고 로그', error: '오류 로그', exception: '오류 로그 + 예외 추적 정보', debug: '개발용 상세 로그' },
    docs: PYDOC + 'logging.html' },
  { id: 'py-collections', name: 'collections', lib: 'Python 표준 (collections)', py: 'collections',
    desc: 'defaultdict(없는 키는 기본값으로 자동 생성), Counter(개수 세기), deque(앞뒤로 넣고 빼기), OrderedDict, namedtuple 같은 편리한 자료구조 모음이다.',
    role: '그룹별로 모으기, 빈도 세기 같은 작업을 짧게 쓴다.',
    methods: { most_common: '가장 많은 것부터 (Counter)', append: '뒤에 넣는다', appendleft: '앞에 넣는다 (deque)', popleft: '앞에서 꺼낸다 (deque)' },
    docs: PYDOC + 'collections.html' },
  { id: 'py-functools', name: 'functools · itertools', lib: 'Python 표준', py: /^(functools|itertools)$/,
    desc: 'functools는 함수를 다루는 도구(lru_cache로 결과 기억, partial로 인자 미리 채우기, wraps로 데코레이터 만들기), itertools는 반복을 다루는 도구(chain · groupby · product …)다.',
    role: '반복 계산을 캐시하거나, 목록을 묶고 조합할 때 쓴다.',
    methods: { lru_cache: '같은 인자의 결과를 기억한다', cache: '결과를 기억한다', partial: '인자 일부를 미리 채운 함수', wraps: '데코레이터가 원래 함수 정보를 유지하게 한다', reduce: '목록을 하나의 값으로 줄인다', chain: '여러 목록을 이어서 돈다', groupby: '연속된 같은 키끼리 묶는다', islice: '앞에서 일부만 꺼낸다' },
    docs: PYDOC + 'functools.html' },
  { id: 'py-asyncio', name: 'asyncio', lib: 'Python 표준 (asyncio)', py: 'asyncio',
    desc: 'async · await로 쓰는 비동기 처리를 실행 · 관리한다. 기다리는 동안(네트워크 등) 다른 일을 처리할 수 있다.',
    role: '여러 요청을 동시에 보내거나(gather), 시간 제한을 걸 때 쓴다.',
    methods: { run: '비동기 함수를 실행한다 (프로그램 시작점)', gather: '여러 작업을 동시에 실행하고 모두 기다린다', sleep: '기다린다 (다른 작업은 계속)', create_task: '작업을 백그라운드로 시작한다', wait_for: '시간 제한을 걸고 기다린다', to_thread: '오래 걸리는 동기 함수를 별도 스레드로 실행' },
    docs: PYDOC + 'asyncio.html' },
  { id: 'py-subprocess', name: 'subprocess', lib: 'Python 표준 (subprocess)', py: 'subprocess',
    desc: '다른 프로그램(명령어)을 실행하고 결과를 받는다.',
    role: 'git · 빌드 도구 같은 외부 명령을 파이썬에서 부를 때 쓴다.',
    caution: '사용자 입력을 명령어에 넣을 때 shell=True는 위험하다 (명령 삽입). 목록 형태로 인자를 넘긴다.',
    methods: { run: '명령을 실행하고 끝날 때까지 기다린다', check_output: '실행 결과 출력을 돌려준다', Popen: '명령을 시작만 하고 따로 다룬다', PIPE: '출력을 받아 오기 위한 표시' },
    docs: PYDOC + 'subprocess.html' },
  { id: 'py-misc-std', name: 'uuid · hashlib · base64 · time · random', lib: 'Python 표준', py: /^(uuid|hashlib|base64|time|random|secrets|hmac)$/,
    desc: 'uuid는 겹치지 않는 id, hashlib은 해시(지문) 값, base64는 바이트 ↔ 글자 변환, time은 시간 측정 · 대기, random · secrets는 난수(secrets는 보안용)를 만든다.',
    role: 'id 생성, 비밀번호 · 파일 지문, 토큰 생성처럼 작은 도구로 쓴다.',
    caution: '비밀번호는 hashlib.sha256만으로 저장하지 않는다 (bcrypt · argon2 같은 전용 도구 사용). 보안용 난수는 random 대신 secrets.',
    methods: { uuid4: '무작위 UUID', sha256: 'SHA-256 해시', md5: 'MD5 해시 (보안용 아님)', hexdigest: '해시를 16진수 문자열로', b64encode: '바이트 → base64', b64decode: 'base64 → 바이트', time: '1970년부터의 초', sleep: '잠시 멈춘다', perf_counter: '정밀한 경과 시간 측정', choice: '목록에서 하나 고른다', randint: '범위 안 정수', token_hex: '보안용 무작위 문자열', token_urlsafe: '주소에 쓸 수 있는 보안용 문자열' },
    docs: PYDOC + 'uuid.html' },
  { id: 'py-io-files', name: 'zipfile · io · shutil · tempfile', lib: 'Python 표준', py: /^(zipfile|io|shutil|tempfile|tarfile|glob|csv)$/,
    desc: '파일을 다루는 도구 모음이다. zipfile · tarfile은 압축 파일, io는 메모리 속 파일(BytesIO · StringIO), shutil은 복사 · 이동 · 폴더 삭제, tempfile은 임시 파일 · 폴더, glob은 패턴으로 파일 찾기, csv는 CSV 읽기 · 쓰기다.',
    role: '업로드된 압축 파일 풀기, 임시 작업 폴더 만들기, 파일 복사에 쓴다.',
    caution: 'zip을 풀 때 ../ 가 든 이름(경로 탈출)을 조심한다. 열린 파일은 with 문으로 닫는다.',
    methods: { ZipFile: '압축 파일을 연다', namelist: '압축 안 파일 이름 목록', extractall: '전부 푼다', read: '내용을 읽는다', BytesIO: '메모리 속 바이트 파일', StringIO: '메모리 속 문자열 파일', copy: '파일을 복사한다', copytree: '폴더째 복사한다', rmtree: '폴더째 지운다', move: '이동한다', mkdtemp: '임시 폴더를 만든다', TemporaryDirectory: '끝나면 지워지는 임시 폴더 (with)', NamedTemporaryFile: '임시 파일', reader: 'CSV 읽기', writer: 'CSV 쓰기', DictReader: 'CSV를 dict로 읽기' },
    docs: PYDOC + 'filesys.html' },
  { id: 'py-sys', name: 'sys', lib: 'Python 표준 (sys)', py: 'sys',
    desc: '파이썬 실행 환경 정보와 설정이다. sys.argv는 명령줄 인자, sys.path는 모듈을 찾는 폴더 목록, sys.exit()는 프로그램 종료다.',
    role: '스크립트 인자 읽기, import 경로 조정, 종료 코드 지정에 쓴다.',
    methods: { argv: '명령줄 인자 목록', path: '모듈을 찾는 폴더 목록', exit: '프로그램을 끝낸다', stdout: '표준 출력', stderr: '표준 오류 출력', version: '파이썬 버전' },
    docs: PYDOC + 'sys.html' },
  { id: 'py-contextlib', name: 'contextlib', lib: 'Python 표준 (contextlib)', py: 'contextlib',
    desc: '@contextmanager · @asynccontextmanager를 붙인 함수 안의 yield 앞은 "with 시작", 뒤는 "with 끝"에 실행된다.',
    role: 'DB 세션 열고 닫기, 서버 시작 · 종료 처리(FastAPI lifespan)처럼 준비 · 정리를 짝지어 쓴다.',
    methods: { contextmanager: 'yield 함수로 with 문을 만든다', asynccontextmanager: 'async with용', suppress: '지정한 예외를 무시한다' },
    docs: PYDOC + 'contextlib.html' },
  { id: 'py-enum-abc', name: 'enum · abc', lib: 'Python 표준', py: /^(enum|abc)$/,
    desc: 'Enum은 정해진 값 목록(상태 코드 · 종류)을 이름으로 쓰게 하고, ABC · @abstractmethod는 "자식 클래스가 꼭 구현해야 하는 메서드"를 정한다 (Java 인터페이스와 비슷).',
    role: '상태값을 문자열 대신 이름으로 다루고, 여러 구현의 공통 틀을 정한다.',
    docs: PYDOC + 'enum.html' },
]

/** 표준 라이브러리 최상위 모듈 이름 (사전에 없을 때 docs.python.org로 연결) */
export const PY_STDLIB = new Set(('abc argparse array ast asyncio base64 binascii bisect builtins bz2 calendar cgi cmd codecs collections concurrent configparser contextlib contextvars copy csv ctypes dataclasses datetime decimal difflib dis email encodings enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc getopt getpass gettext glob graphlib gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox math mimetypes multiprocessing netrc numbers operator os ntpath posixpath pathlib pdb pickle pkgutil platform plistlib pprint profile pstats queue random re readline reprlib resource sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ssl stat statistics string struct subprocess sys sysconfig tarfile tempfile textwrap threading time timeit tkinter token tokenize tomllib trace traceback types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg xml xmlrpc zipfile zipimport zlib zoneinfo __future__').split(' '))

/** PyPI 패키지 이름이 import 이름과 다른 흔한 경우 */
export const PY_PKG_NAME: Record<string, string> = {
  yaml: 'PyYAML', PIL: 'Pillow', cv2: 'opencv-python', sklearn: 'scikit-learn', bs4: 'beautifulsoup4', dotenv: 'python-dotenv',
  jwt: 'PyJWT', jose: 'python-jose', multipart: 'python-multipart', dateutil: 'python-dateutil', tree_sitter_language_pack: 'tree-sitter-language-pack',
  google: 'google-api-python-client', attr: 'attrs', magic: 'python-magic', MySQLdb: 'mysqlclient', psycopg2: 'psycopg2-binary',
}

export interface PyImport { module: string; level: number; locals: { local: string; imported: string }[]; line: number; end: number }

/** import a.b as c, d / from m import x as y, (z, w) / from . import k */
export function pyImports(bare: string[]): PyImport[] {
  const out: PyImport[] = []
  for (let i = 0; i < bare.length; i++) {
    const l = bare[i]
    let m = l.match(/^\s*import\s+(.+)$/)
    if (m) {
      for (const part of m[1].split(',')) {
        const pm = part.trim().match(/^([\w.]+)(?:\s+as\s+(\w+))?$/)
        if (!pm) continue
        // import os.path → 이름 os로 쓰인다 / import a.b as c → c
        out.push({ module: pm[1], level: 0, locals: [{ local: pm[2] ?? pm[1].split('.')[0], imported: '*' }], line: i + 1, end: i + 1 })
      }
      continue
    }
    m = l.match(/^\s*from\s+(\.*)([\w.]*)\s+import\s+(.*)$/)
    if (!m) continue
    let names = m[3]
    let j = i
    if (names.trim().startsWith('(')) {
      while (!names.includes(')') && j + 1 < bare.length) names += ' ' + bare[++j]
      names = names.replace(/[()]/g, ' ')
    } else {
      while (/\\\s*$/.test(names) && j + 1 < bare.length) names = names.replace(/\\\s*$/, ' ') + bare[++j]
    }
    const locals: PyImport['locals'] = []
    for (const part of names.split(',')) {
      const pm = part.trim().match(/^(\w+|\*)(?:\s+as\s+(\w+))?$/)
      if (!pm) continue
      if (pm[1] === '*') locals.push({ local: '', imported: '*' })
      else locals.push({ local: pm[2] ?? pm[1], imported: pm[1] })
    }
    out.push({ module: m[2], level: m[1].length, locals, line: i + 1, end: j + 1 })
    i = j
  }
  return out
}

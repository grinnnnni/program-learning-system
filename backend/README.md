# CodeFlow — 분석 서버 (FastAPI)

프로젝트 소스를 통째로 받아 **Tree-sitter AST**로 정적 분석하고, 화면(`frontend/`)이 쓰는
업무 흐름 · 실행 흐름(호출) · 구조적 관계(의존) 데이터를 만들어 DB에 저장한다. 코드를 실행하지 않는다.

## 실행

```bash
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

- API 문서: http://localhost:8000/docs
- 프론트(`frontend/`)의 `npm run dev`는 `/api` 요청을 8000번 포트로 프록시한다.
- 처음 실행할 때 Tree-sitter 문법(java, javascript, typescript, tsx)을 한 번 내려받는다.
- 기본 DB는 `backend/codeflow.db`(SQLite). PostgreSQL은 `.env.example` 참고.

## 테스트

```bash
python -m pytest -q
```

## 지원 범위

| 영역 | 인식하는 것 |
|---|---|
| Java / Spring | `@Controller`·`@Service`·`@Mapper`·`@Repository` 계층, `@XxxMapping` URL, 리시버 타입 기반 호출 해석(인터페이스 → 단일 구현체), 생성자·필드·세터 주입, `@Bean`, Spring Data JPA(`JpaRepository`, `@Entity`, 파생 쿼리, `@Query`) |
| JSP / HTML | `<script>`의 `fetch`·`$.ajax`·`axios`, `<form action>` → Controller 요청 연결, 뷰 이름 반환 → JSP 파일 |
| MyBatis | XML `namespace` + `id` ↔ Mapper 인터페이스, SQL의 테이블 |
| React (JS/TS/JSX/TSX) | 함수·클래스 컴포넌트, 훅, JSX 렌더링 관계, `onClick={handler}` 이벤트, 컴포넌트 안 핸들러 함수, `fetch`/`axios`(+`axios.create` baseURL)/superagent 요청, HTTP 래퍼 함수 |
| Node.js | Express 라우트·미들웨어·`app.use('/prefix', router)` 마운트, NestJS 컨트롤러·`@Injectable`·생성자 주입·`@Module`, Next.js `pages/api`·`app/**/route.ts` |
| 데이터 접근 | Prisma(`prisma.user.findMany`), Mongoose/Sequelize 모델, TypeORM `Repository<Entity>`, `db.query('SELECT …')`, knex, `schema.prisma`, `CREATE TABLE` |
| 연결 | 화면의 HTTP 요청 URL ↔ 서버 라우트(경로 파라미터 · base URL · context path 허용) → 업무 기능 체인 |

## API (`/api/v1`)

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/health` | 서버 · DB · 파서 상태 |
| GET | `/projects` | 최근 프로젝트 목록 |
| GET | `/projects/samples` | 내장 샘플 목록 |
| POST | `/projects/samples/{id}` | 샘플 분석 |
| POST | `/projects/upload` | 폴더/파일(+`paths`) 또는 `.zip` 업로드 (multipart) |
| POST | `/projects/paste` | 붙여넣은 파일들 분석 (JSON) |
| POST | `/projects/github` | GitHub 저장소 ZIP을 내려받아 분석 (`token`을 주면 비공개 저장소도) |
| GET | `/projects/{id}` | 상태: `PENDING` · `RUNNING` · `DONE` · `FAILED` |
| GET | `/projects/{id}/analysis` | 화면용 분석 결과 전체 (파일 내용 포함) |
| POST | `/projects/{id}/analyze` | 저장된 파일로 다시 분석 |
| GET | `/projects/{id}/files`, `/files/{file_id}` | 파일 목록 / 내용 |
| GET | `/projects/{id}/symbols?q=` | 함수 · 클래스 · 컴포넌트 검색 |
| DELETE | `/projects/{id}` | 삭제 |

분석은 요청 후 백그라운드에서 실행되고, 화면은 상태를 폴링한다.

프로젝트는 요청 헤더 `X-Client-Key`(브라우저마다 만든 임의 키)로 구분한다. 서버는 키의 SHA-256만 저장하고, 다른 키로는 목록 · 조회 · 삭제가 되지 않는다(404). 헤더 없이 만든 프로젝트와 이전 데이터는 누구나 보는 공용 프로젝트다. 로그인 수준의 보안은 아니다.

## 구조

```
app/
  main.py               FastAPI 앱, CORS, GZip
  config.py db.py       설정(.env) · SQLAlchemy
  models.py             projects, project_files, code_symbols, call_relations, dependencies, business_flows, analysis_results
  schemas.py            API 스키마 (프론트 Project 모델과 같은 필드명)
  api/projects.py       REST 엔드포인트
  services/projects.py  업로드 처리, GitHub 다운로드, 분석 실행 · 저장
  analysis/
    loader.py           파일 수집 · 제외 규칙 · 인코딩(UTF-8/CP949) · ZIP(메모리 해제, 크기 제한)
    java.py             Java/Spring/JPA
    jsts.py             JS/TS/React/Express/Nest/Next/ORM
    webview.py          JSP/HTML · MyBatis XML · SQL/Prisma 스키마
    pipeline.py         계층 분류 → 분석 → 요청↔라우트 연결 → 업무 기능
    flowgen.py          AST 기반 업무 흐름 초안 (조건 · 예외 · DB · 응답)
samples/fullstack-users React + Express + Prisma 샘플
scripts/                개발용: inspect_project(폴더 분석 요약), try_github(저장소 분석 요약)
tests/                  분석기 · API 테스트
```

## 한계

- 정적 분석이라 리플렉션, 동적 import, 런타임에 결정되는 URL·빈은 추적하지 못한다. 업무 흐름은 "자동 추정 초안"이다.
- 인터페이스 구현체가 여러 개면 인터페이스 메서드까지만 연결한다.
- 비공개 GitHub 저장소는 요청에 개인 액세스 토큰(`token`)을 함께 보낸다. 토큰은 내려받을 때 Authorization 헤더로만 쓰고 DB · 로그 · 응답에 남기지 않는다. Fine-grained 토큰(해당 저장소만, Contents: Read-only)을 권장한다.

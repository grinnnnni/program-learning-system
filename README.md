# CodeFlow

비즈니스 로직과 소스코드를 시각적으로 연결하는 프로그래밍 학습 플랫폼.

| 폴더 | 내용 |
|---|---|
| [frontend/](frontend/README.md) | 화면 (React + TypeScript + Vite) — 문법 학습 / 업무 학습 / 이전판 예제 |
| [backend/](backend/README.md) | 분석 서버 (FastAPI + Tree-sitter + SQLAlchemy) |

## 사전 준비
cd backend && py -m venv .venv && pip install -r requirements.txt
cd frontend && npm install


## 개발 실행

```bash
cd backend && .venv\Scripts\activate && uvicorn app.main:app --reload --port 8000
cd frontend && npm run dev          # http://localhost:5173 (/api → 8000 프록시)
```

## Docker

이미지 하나에 화면(빌드 결과)과 분석 서버가 들어 있다. 서버가 `/api/v1/*`는 API로, 나머지 경로는 화면으로 응답한다.

```bash
docker build -t codeflow .
docker run -p 8000:8000 codeflow                                   # SQLite (컨테이너를 지우면 데이터도 사라짐)
docker run -p 8000:8000 -e DATABASE_URL=postgres://user:pw@host:5432/codeflow codeflow
```

| 환경 변수 | 설명 |
|---|---|
| `PORT` | 서버 포트 (기본 8000, Render가 자동 지정) |
| `DATABASE_URL` 또는 `CODEFLOW_DATABASE_URL` | PostgreSQL 주소. `postgres://` · `postgresql://` 모두 허용 |
| `CODEFLOW_MAX_FILES` · `CODEFLOW_MAX_TOTAL_BYTES` · `CODEFLOW_MAX_ARCHIVE_BYTES` | 업로드 한도 |

## Render 배포

1. 이 저장소를 GitHub에 push 한다.
2. Render 대시보드 → **New → Blueprint** → 저장소 선택. `render.yaml`대로 웹 서비스(`codeflow`, Docker)와 PostgreSQL(`codeflow-db`)이 만들어지고 `DATABASE_URL`이 자동 연결된다.
3. 배포가 끝나면 `https://codeflow-xxxx.onrender.com` 으로 접속한다. 상태 확인: `/api/v1/health`.

무료 플랜 참고
- 웹 서비스는 15분 동안 요청이 없으면 잠들고, 다음 접속 때 깨어나는 데 1분 가까이 걸린다.
- 메모리가 512MB라 `render.yaml`에서 업로드 한도를 낮춰 두었다 (소스 합계 30MB, ZIP 50MB).
- 무료 PostgreSQL은 일정 기간 뒤 만료된다 (Render 정책 확인). 오래 쓰려면 유료 DB로 바꾸거나 외부 PostgreSQL 주소를 `DATABASE_URL`에 넣는다.
- `main` 브랜치에 push 하면 자동으로 다시 배포된다 (`autoDeploy`).

공개 접속 시 업로드한 프로젝트는 올린 브라우저에서만 보인다 (브라우저별 키 · `X-Client-Key`). 로그인 기능은 아니므로 민감한 코드는 올리지 않는다.

## 깃허브 토큰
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

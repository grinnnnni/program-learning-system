# CodeFlow — 프론트엔드

비즈니스 로직과 소스코드를 시각적으로 연결하는 프로그래밍 학습 플랫폼의 화면입니다.
설계서 두 버전을 각각 별도 화면으로 구현했습니다.

- 개정판 화면의 코드 분석은 **분석 서버(`../backend`, FastAPI + Tree-sitter)** 를 사용합니다.
  Spring MVC · JSP · MyBatis · JPA, React · TypeScript · Express · NestJS · Next.js API · Prisma 프로젝트를 통째로 넣을 수 있습니다.
- 서버가 꺼져 있으면 브라우저 규칙 분석기(`src/v2/analyzer.ts`, Spring MVC 중심)로 대신 동작합니다.

## 실행

```bash
# 1) 분석 서버
cd ../backend && .venv\Scripts\activate && uvicorn app.main:app --port 8000

# 2) 화면 (/api 요청은 8000번 포트로 프록시)
npm install
npm run dev        # http://localhost:5173
npm run build      # 타입 검사 + 프로덕션 빌드
```

다른 주소의 API를 쓰려면 `VITE_API_BASE=https://…/api/v1` 를 지정합니다.

## 화면 구성

| 경로 | 버전 | 내용 |
|---|---|---|
| `/` | — | 마지막으로 보던 탭 (프로젝트가 없으면 코드 넣기) |
| `/v2?next=syntax\|biz` | 공통 | 코드 넣기 (샘플 / 폴더·ZIP / GitHub / 붙여넣기) → 고른 탭으로 이동 |
| `/v2/syntax` | **문법 학습** 탭 | 같은 프로젝트 트리에서 함수를 골라 코드 ↔ 함수 흐름도 ↔ 문법 설명 ↔ 실행 순서 따라가기(모의) |
| `/v2/overview` | **업무 학습** 탭 | 업무 구조 (View → Controller → Service → Mapper → DB) + 세 관점 분석도 |
| `/v2/workspace` | **업무 학습** 탭 | 3분할: 탐색기·코드 / 시각화 / 설명·이동·개념 |
| `/v1` | **이전판 예제** 탭 | 설계서 이전판: 문법 주제별 고정 예제 (흐름도 양방향 연결, 값 입력 실행 시각화) |

## 한 화면 · 탭 · 크기 조절

- 상단 탭 **문법 학습 / 업무 학습** 은 같은 프로젝트(같은 탐색기 트리 · 열린 파일 · 선택 위치)를 공유합니다. 이전판 고정 예제는 오른쪽 끝 **이전판 예제** 탭으로 분리했습니다. 탭마다 마지막 화면을 기억합니다 (`src/common/Topbar.tsx`, `tabs.ts`).
- 업무 구조 화면의 계층 카드(View · Controller · Service · Mapper · DB)와 카드 안 함수, 코드 탐색 화면의 업무 계층 바 단계를 누르면 **문법 학습 탭**으로 넘어가 그 단계의 코드와 함수 흐름도를 보여줍니다 (`src/v2/components/LayerBar.tsx`).
- Project Explorer는 두 탭(업무 구조 · 코드 탐색 · 문법 학습 화면)이 함께 쓰며, 머리글의 아이콘으로 숨기거나 왼쪽 막대에서 다시 열 수 있습니다 (`src/v2/components/Explorer.tsx`).
- 탭 설명은 탭에 마우스를 올리면 말풍선으로 보입니다.
- 문법 학습: 함수 흐름도 `src/v2/syntaxFlow.ts`(중괄호 기반 구문 읽기 → if · 반복 · switch · try · return · throw 순서도), 문법 항목 `src/v2/syntaxCatalog.ts`, 화면 `src/v2/pages/SyntaxPage.tsx`.
- 패널 사이 경계선을 **마우스로 끌어 크기를 조절**합니다. 더블클릭하면 원래 비율로 돌아가고, 비율은 브라우저에 저장됩니다 (`src/common/Split.tsx`).
- 패널 오른쪽 위 **돋보기** 버튼을 누르면 그 패널만 전체 화면으로 커집니다. 같은 버튼이나 `Esc`로 돌아옵니다 (`src/common/MaxPanel.tsx`).

## 개정판의 세 관점 (서로 다른 그림으로 분리)

1. **업무 흐름** — 요청이 어떤 업무 규칙을 거치는가: 업무 흐름도
2. **실행 흐름** — 코드가 어떤 순서로 호출되는가: Call Flow 시퀀스, 실행 타임라인(모의 실행)
3. **구조적 관계** — 클래스·객체가 어떻게 연결되는가: 아키텍처(MVC 계층), 의존 관계(IoC/DI), 프로젝트 전체 구조도

선택한 코드 위치·심볼만 관점 사이에서 공유됩니다 (`src/v2/store.ts`).

## 기능 ↔ 코드 위치

| 기능 | 위치 |
|---|---|
| Project Explorer | `src/v2/components/FileTree.tsx` |
| Cross-File Navigation (Ctrl+클릭, 이동 이력, 호출/피호출 이동) | `src/v2/store.ts`, `src/v2/explain.ts`, `src/v2/components/DetailPanel.tsx` |
| Call Flow Analyzer | `src/v2/sequence.ts`, `src/v2/views/SequenceView.tsx` |
| Dependency Analyzer | `src/v2/views/DiView.tsx`, `src/v2/views/ProjectGraphView.tsx` |
| Architecture Visualizer | `src/v2/views/ArchView.tsx` |
| Execution Timeline | `src/v2/views/TimelineView.tsx` |
| Concept Mapping | `src/v2/concepts.ts` |
| 정적 분석기 (규칙 기반, 코드 실행 안 함) | `src/v2/analyzer.ts`, `src/v2/flowGen.ts` |
| 샘플 프로젝트 + 학습 데이터 | `src/v2/sample-project/`, `src/v2/sample.ts` |

## 한계 (MVP)

- 분석기는 정규식 기반 규칙 분석입니다. Spring MVC + JSP + MyBatis 관례를 중심으로 동작하며, AST(Tree-sitter) 분석으로 교체할 수 있도록 결과를 `Project` 데이터 모델로만 내보냅니다.
- 업로드/붙여넣기 코드의 업무 흐름은 "자동 추정 초안"으로 표시됩니다. 학습용으로 작성된 흐름·설명·실행 시나리오는 샘플 프로젝트에만 있습니다.
- 실행 타임라인은 준비된 시나리오의 모의 실행이며, 실제 코드를 실행하지 않습니다.
- 문법 구조 트리(Syntax Tree)는 AST 도입 단계에서 추가할 예정입니다.

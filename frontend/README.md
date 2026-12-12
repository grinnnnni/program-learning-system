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
  - 호출 인자로 넘긴 콜백(`arr.forEach((x) => { … })`, `list.forEach(x -> { … })`, `addEventListener('click', function () { … })`)도 본문을 펼친다. `forEach · map · filter · reduce …`는 "요소마다" 반복으로, 그 밖의 콜백은 "호출될 때 실행"으로 그린다.
  - JS / TS 파일에 함수 밖에서 바로 실행되는 코드가 있으면 함수 목록 맨 앞에 **파일 최상위 코드**가 생긴다. 중첩 함수 · 클래스 선언은 "정의만 함" 상자 하나로 보인다.
  - `.html` · `.jsp` · `.vue` 같은 화면 파일의 `<script>` 함수도 `.js`와 같은 규칙(화살표 콜백 · 줄바꿈 문장 끝 · 선언 나누기)으로 읽는다.
  - `const a = …, b = (x) => {…}`처럼 쉼표로 이은 선언은 하나씩 나눈다. 값이 함수인 선언(`=>` · `function`)은 지금 실행되지 않으므로 "함수 정의" 상자로 그린다(그 안의 `map` · `some` 같은 콜백을 실행하는 것처럼 그리지 않는다).
  - 함수 안에서 정의한 함수는 **안쪽 함수**로 함수 목록에 들여 써서(`↳ place()`) 보이고, 고르면 그 본문 흐름도를 볼 수 있다. 흐름도에서 정의 상자나 그 함수를 호출하는 상자(`place(p,false)`)를 누르면 위에 "↳ place() 본문 흐름 보기" 버튼이, 안쪽 함수에서는 "↑ 바깥 함수로" 버튼이 나온다. 코드에서 여러 줄짜리 안쪽 함수 본문 줄을 누르면 그 안쪽 함수 흐름도로 바로 바뀐다.
  - 흐름도 상자(또는 코드 줄)를 고르면 그 단계에서 호출하는 함수마다 위에 「→ 함수() 흐름 보기」 버튼이 나온다. 분석기의 호출 관계와 문장 속 `이름(` 호출(같은 파일 → 프로젝트에 하나뿐인 이름 순)으로 찾으며, 다른 파일의 함수면 그 파일을 연다. 「← 이전 함수로」로 들어오기 전 함수로 돌아간다.
  - ④ 실행 순서 따라가기에서 함수를 호출하는 단계에 오면 「↘ 함수() 안으로 들어가기」로 그 함수의 첫 단계부터 따라갈 수 있다(다른 파일이면 그 파일을 연다). 「호출 결과만 받고 다음 ▶」은 들어가지 않고 넘어간다. 들어간 함수가 끝나면 「↩ 호출한 함수로 돌아가기」로 호출했던 단계로 돌아오며, 위에 호출 스택(render() › openBook() › mark())이 보인다.
  - 조건에 따라 함수를 고르는 선언(`small = far ? p => … : () => false`)은 갈래마다 안쪽 함수 `small() (far 참일 때)` · `small() (far 거짓일 때)`로 나뉘어 각각 본문 흐름을 볼 수 있다. `small(p)`를 호출하는 단계에는 두 갈래가 모두 연결된다(어느 쪽이 실행될지는 실행할 때의 조건 값에 달려 있으므로).
- 변수 정의 · 사용 위치 (`src/v2/identRefs.ts`, `src/v2/components/IdentBar.tsx`): 코드에서 이름을 누르면 VS Code처럼 정의(초록 테두리)와 사용 위치(파란 배경)를 강조하고, 코드 위 막대에 정의 종류 · 정의 줄 · 사용 줄을 보여준다. **Ctrl+클릭**은 정의로 이동한다. 문법 학습과 코드 탐색 화면에서 동작한다. 규칙 기반이라 블록 범위 · 가려짐(shadowing)은 보지만, `obj.prop` 같은 속성은 같은 이름의 프로젝트 함수 · 메서드로만 추정한다.
- 패널 사이 경계선을 **마우스로 끌어 크기를 조절**합니다. 더블클릭하면 원래 비율로 돌아가고, 비율은 브라우저에 저장됩니다 (`src/common/Split.tsx`).
- 패널 오른쪽 위 **돋보기** 버튼을 누르면 그 패널만 전체 화면으로 커집니다. 같은 버튼이나 `Esc`로 돌아옵니다 (`src/common/MaxPanel.tsx`).

## 개정판의 세 관점 (서로 다른 그림으로 분리)

1. **업무 흐름** — 요청이 어떤 업무 규칙을 거치는가: 업무 흐름도
   - 업무 단계를 누르면 그 단계의 코드가 들어 있는 함수와 그 단계에서 호출하는 함수가 「↘ 함수() 흐름으로 들어가기」 버튼으로 나온다. 누르면 같은 자리에서 그 함수의 흐름도(문법 학습과 같은 제어 구조 순서도)로 바뀌고, 그 안의 단계에서 호출하는 함수로 더 들어갈 수 있다. 위 경로(`업무 흐름 › join() › isDuplicateId()`)와 「← 뒤로」로 돌아오며, 「문법 학습에서 자세히 →」로 문법 학습 화면에서 이어 본다. XML 매퍼 · SQL처럼 흐름도로 그릴 수 없는 파일은 버튼을 만들지 않는다. 호출 대상 찾기는 `src/v2/fnIndex.ts`를 문법 학습과 함께 쓴다.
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

## 글꼴

- 화면 글꼴: **나눔스퀘어 네오** (네이버 · SIL Open Font License 1.1). `public/fonts/`의 굵기별 woff2(300 · 400 · 700 · 800 · 900)를 쓰고, 화면에 실제로 쓰인 굵기만 내려받는다.
  - 출처: https://hangeul.naver.com/ (네이버 한글한글 아름답게). 네이버가 제공하는 가변 글꼴(Variable)은 Chrome 글꼴 검사(OTS)에서 읽지 못해 쓰지 않는다.
- 코드 글꼴: `--mono` (JetBrains Mono → D2Coding → Consolas) 그대로.

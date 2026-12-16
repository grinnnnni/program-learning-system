// 선택한 코드 라인에 대한 설명과 관계(교차 파일 이동 대상)를 만든다.
// 학습용으로 작성된 설명이 있으면 우선 사용하고, 없으면 규칙 기반 자동 설명을 만든다.
import { conceptsAt } from './concepts.ts'
import { LAYER_INFO, type CallRel, type CodeSymbol, type DepRel, type Explanation, type Feature, type Project } from './types.ts'

const JS_RULES: [RegExp, string, string][] = [
  [/\buseState\b/, 'useState', '컴포넌트의 상태 값과 변경 함수를 만든다. 변경 함수로 값을 바꾸면 화면이 다시 그려진다.'],
  [/\buseEffect\b/, 'useEffect', '화면이 그려진 뒤 실행할 부수효과(데이터 조회 등)를 등록한다. 의존성 배열이 바뀔 때만 다시 실행된다.'],
  [/\buse[A-Z]\w*\(/, '훅 호출', 'React 훅. 컴포넌트(또는 다른 훅)의 최상위에서만 호출해야 한다.'],
  [/\bon[A-Z]\w*=\{/, '이벤트 바인딩', '사용자 동작(클릭 · 입력 · 제출)이 일어나면 연결한 함수가 실행된다.'],
  [/<[A-Z]\w*[\s/>]/, 'JSX 컴포넌트 렌더링', '다른 컴포넌트를 화면에 그린다. 속성(props)으로 데이터를 전달한다.'],
  [/(export default )?function [A-Z]\w*\(/, '함수 컴포넌트', 'props를 받아 JSX(화면)를 반환하는 함수'],
  [/\b(router|app)\.(get|post|put|delete|patch)\s*\(/, 'Express 라우트', 'HTTP 메서드 + 경로 요청을 핸들러(미들웨어) 함수에 연결한다.'],
  [/\b(router|app)\.use\s*\(/, 'app.use', '미들웨어나 하위 라우터를 연결한다. 경로 접두사를 지정할 수 있다.'],
  [/@(Get|Post|Put|Delete|Patch)\(/, 'Nest 라우트 데코레이터', 'HTTP 요청을 이 메서드에 연결한다.'],
  [/@Injectable\(/, '@Injectable', 'NestJS IoC 컨테이너가 관리하는 Provider로 등록한다.'],
  [/@Controller\(/, '@Controller (Nest)', '이 클래스의 메서드들이 받을 URL 접두사를 지정한다.'],
  [/\baxios\.create\(/, 'axios.create', '공통 설정(baseURL, 헤더)을 가진 HTTP 클라이언트 인스턴스를 만든다.'],
  [/\b(axios|api|http|client)\.(get|post|put|delete|patch)\s*\(/, 'HTTP 요청', '서버에 요청을 보내고 응답을 Promise로 받는다.'],
  [/\bres\.status\(\s*[45]\d\d/, '오류 상태 코드', '4xx는 요청 오류(검증 실패, 중복, 권한), 5xx는 서버 오류를 뜻한다.'],
  [/\bres\.status\(/, 'res.status', 'HTTP 상태 코드를 지정한다 (201: 생성됨).'],
  [/\bres\.(json|send)\(/, 'res.json', '객체를 JSON으로 직렬화해 응답한다.'],
  [/\bnext\(\s*\w+\s*\)/, 'next(err)', '오류를 에러 처리 미들웨어로 넘긴다.'],
  [/\bnext\(\s*\)/, 'next()', '검증을 통과해 다음 미들웨어/핸들러로 넘긴다.'],
  [/\bprisma\.\w+\.\w+\(/, 'Prisma 쿼리', 'ORM 메서드로 SQL 없이 DB를 조회 · 저장한다 (실행 시 SQL로 변환).'],
  [/\bawait\b/, 'await', 'Promise가 끝날 때까지 기다렸다가 결과를 받는다 (async 함수 안에서만).'],
  [/\basync\b/, 'async 함수', '항상 Promise를 반환하는 비동기 함수'],
  [/^\s*import\b/, 'import', '다른 모듈(파일)의 함수 · 객체를 가져온다. 의존 대상을 코드가 직접 선택한다.'],
  [/^\s*export\b/, 'export', '다른 파일에서 import할 수 있도록 내보낸다.'],
  [/^\s*(export\s+)?(interface|type)\s+\w+/, 'TypeScript 타입', '데이터의 모양을 정의해 컴파일 시점에 오류를 잡는다.'],
  [/\?\./, '옵셔널 체이닝 ?.', '값이 null/undefined이면 오류 대신 undefined를 돌려준다.'],
  [/\.\.\.\w+/, '전개 연산자 ...', '객체/배열의 값을 펼쳐 복사하거나 합친다.'],
]

/** Python (FastAPI · Flask · Django · SQLAlchemy · Pydantic) — 업무 흐름을 읽는 데 필요한 것 위주 */
const PY_RULES: [RegExp, string, string][] = [
  [/^\s*@\w+\.(get|post|put|delete|patch)\s*\(/, '라우트 데코레이터 (FastAPI)', '이 HTTP 메서드 + 주소로 요청이 오면 바로 아래 함수가 실행된다. 최종 주소는 include_router · APIRouter의 prefix가 앞에 붙는다.'],
  [/^\s*@\w+\.(route|api_route)\s*\(/, '라우트 데코레이터 (Flask)', '주소(와 methods)로 요청이 오면 바로 아래 함수가 실행된다. <int:id>는 주소 속 값을 매개변수로 넘긴다.'],
  [/\b(APIRouter|Blueprint)\s*\(/, '라우터 묶음', '관련된 주소들을 한 묶음으로 만든다. prefix(url_prefix)가 묶음 안 모든 주소 앞에 붙는다.'],
  [/\.(include_router|register_blueprint)\s*\(/, '라우터 연결', '다른 파일의 주소 묶음을 앱에 붙인다. 여기의 prefix도 주소 앞에 붙는다.'],
  [/\bDepends\s*\(/, 'Depends (의존성 주입)', '요청마다 FastAPI가 괄호 안 함수를 먼저 실행해 결과를 이 매개변수에 넣어 준다. 화면이 보낸 값이 아니다.'],
  [/^\s*(async\s+)?def\s+\w+\s*\(.*:\s*[A-Z]\w*(\s*[,)=])/, '타입이 적힌 매개변수', 'FastAPI는 Pydantic 모델 타입의 매개변수를 요청 본문(JSON)으로, 주소의 {이름}과 같은 매개변수를 경로 값으로, 나머지를 쿼리(?a=1)로 받는다.'],
  [/\bclass\s+\w+\s*\(\s*BaseModel\s*\)/, 'Pydantic 모델', '요청 · 응답 데이터의 모양(필드와 타입)을 정한다. 맞지 않는 값이 오면 422 오류가 자동으로 나간다.'],
  [/\b__tablename__\b|\bclass\s+\w+\s*\(.*\b(Base|db\.Model|models\.Model)\s*\)/, 'DB 모델 (테이블)', '이 클래스가 DB 테이블 하나와 연결된다. 필드(Column)가 테이블의 열이다.'],
  [/\.query\s*\(.*\.(delete|update)\s*\(|\.objects\.\w+\(.*\.(delete|update)\s*\(/, 'ORM 일괄 수정 · 삭제', '조건에 맞는 행들을 한 번에 UPDATE · DELETE 한다. commit()을 해야 반영된다.'],
  [/\.query\s*\(|\bselect\s*\(\s*[A-Z]|\.objects\.\w+\s*\(|\.query\.\w+\s*\(/, 'ORM 조회', 'SQL 대신 파이썬 코드로 DB를 조회한다. 실행할 때 SELECT SQL로 바뀐다.'],
  [/\b(Column|mapped_column|relationship|ForeignKey)\s*\(|\bmodels\.\w+Field\s*\(/, 'DB 열 · 관계', '테이블의 열(타입 · 기본 키 · 외래 키)이나 다른 테이블과의 연결을 정의한다.'],
  [/\b(db|session)\.(add|add_all|delete|merge)\s*\(/, 'ORM 저장 · 삭제 예약', '세션에 저장 · 삭제할 객체를 넣는다. commit()을 해야 실제로 DB에 반영된다.'],
  [/\.(commit|rollback)\s*\(\s*\)/, 'commit · rollback', 'commit은 지금까지의 변경을 DB에 확정하고, rollback은 확정 전 변경을 되돌린다.'],
  [/\.execute\s*\(/, 'SQL 실행', 'SQL 문을 DB에서 실행한다. 값은 문자열로 이어 붙이지 말고 매개변수(:name, ?, %s)로 넘긴다.'],
  [/\braise\s+HTTPException\s*\(|\babort\s*\(\s*\d/, 'HTTP 오류 응답', '함수를 그 자리에서 멈추고 상태 코드(404 없음, 400 잘못된 요청, 409 중복 …)와 함께 오류 응답을 보낸다.'],
  [/\braise\b(?!\s+HTTPException)/, 'raise', '예외를 던져 처리를 멈추고 호출한 쪽으로 알린다 (Java의 throw).'],
  [/^\s*except\b/, 'except', 'try 안에서 난 예외를 받아 처리한다 (Java의 catch).'],
  [/\b(jsonify|JSONResponse)\s*\(/, 'JSON 응답', 'dict · 목록을 JSON으로 바꿔 응답한다. (FastAPI는 그냥 return해도 JSON이 된다)'],
  [/\brequest\.(json|get_json|args|form|files)\b/, 'Flask 요청 값', '들어온 요청에서 값을 꺼낸다: json = 본문, args = 쿼리, form = 폼, files = 업로드 파일.'],
  [/^\s*return\b/, 'return', '함수를 끝내고 값을 돌려준다. 라우트 함수라면 이 값이 응답 본문(JSON)이 된다.'],
  [/^\s*(el)?if\b.*:\s*$/, 'if 조건문', '조건이 참일 때만 들여쓴 블록을 실행한다. 업무 흐름도의 조건 판단 노드에 해당한다.'],
  [/^\s*for\b.*\bin\b.*:\s*$/, 'for 반복문', '목록의 항목을 하나씩 꺼내 반복한다.'],
  [/^\s*with\b.*:\s*$/, 'with', '들어갈 때 준비하고 블록이 끝나면 자동으로 정리한다 (파일 닫기 · 세션 종료).'],
  [/^\s*async\s+def\b|\bawait\b/, 'async · await', '기다리는 동안(DB · 외부 요청) 서버가 다른 요청을 처리할 수 있게 하는 비동기 함수다.'],
  [/^\s*(def)\s+__init__\s*\(/, '생성자 (__init__)', '객체를 만들 때 실행된다. self.이름 = 값 으로 객체가 가질 값을 정한다.'],
  [/^\s*class\s+\w+/, 'class', '객체의 설계도. 메서드의 첫 매개변수 self가 그 객체 자신이다.'],
  [/^\s*[\w.]+\s*=\s*([\w.]+\.)?(?!(Column|ForeignKey|Field|HTTPException)\b)[A-Z]\w*\(/, '객체 만들기', '클래스 이름(...)으로 새 객체를 만든다. 파이썬에는 new가 없다.'],
  [/^\s*def\s+\w+/, 'def (함수 정의)', '이름(매개변수): 아래 들여쓴 블록이 함수 본문이다.'],
  [/^\s*(from\s+\S+\s+)?import\b/, 'import', '다른 모듈(파일)이나 라이브러리에서 이름을 가져온다. 점(.)으로 시작하면 같은 프로젝트 안의 파일이다.'],
  [/["'].*\bSELECT\b/i, 'SELECT', '테이블에서 데이터를 조회한다.'],
  [/["'].*\bINSERT\b/i, 'INSERT', '테이블에 데이터를 저장한다.'],
]

const RULES: [RegExp, string, string][] = [
  [/@RestController\b/, '@RestController', '모든 메서드의 반환값을 JSON 등 응답 본문으로 보내는 Controller Bean'],
  [/@Controller\b/, '@Controller', '스프링 MVC Controller Bean. 요청을 받아 처리를 위임하고 응답한다.'],
  [/@Service\b/, '@Service', '업무 로직 계층 Bean으로 등록한다.'],
  [/@Repository\b/, '@Repository', '데이터 접근 계층 Bean. DB 예외를 스프링 예외로 변환한다.'],
  [/@Mapper\b/, '@Mapper', 'MyBatis가 구현 객체(프록시)를 만들어 Bean으로 등록하는 Mapper 인터페이스'],
  [/@Component\b/, '@Component', '일반 Bean으로 등록한다.'],
  [/@Configuration\b/, '@Configuration', 'Bean 설정 클래스'],
  [/@Bean\b/, '@Bean', '메서드가 반환하는 객체를 컨테이너가 Bean으로 관리한다.'],
  [/@Autowired\b/, '@Autowired', '컨테이너가 타입이 맞는 Bean을 찾아 주입한다.'],
  [/@Transactional\b/, '@Transactional', '메서드를 하나의 트랜잭션으로 묶고, RuntimeException 발생 시 롤백한다.'],
  [/@(Get|Post|Put|Delete|Patch)Mapping\b/, '@XxxMapping', '해당 HTTP 메서드 + URL 요청을 이 메서드에 연결한다.'],
  [/@RequestMapping\b/, '@RequestMapping', 'URL 요청을 클래스/메서드에 연결한다.'],
  [/@RequestBody\b/, '@RequestBody', '요청 본문 JSON을 객체로 변환해 받는다.'],
  [/@ResponseBody\b/, '@ResponseBody', '반환값을 화면(JSP)이 아닌 응답 본문(JSON)으로 보낸다.'],
  [/@RequestParam\b/, '@RequestParam', '쿼리스트링/폼 파라미터를 매개변수로 받는다.'],
  [/@PathVariable\b/, '@PathVariable', 'URL 경로의 값을 매개변수로 받는다.'],
  [/@Override\b/, '@Override', '상위 타입(인터페이스/부모 클래스)의 메서드를 재정의함을 표시한다.'],
  [/\binterface\s+\w+/, 'interface', '구현 없이 메서드 규약만 선언한다.'],
  [/\bclass\s+\w+.*\bimplements\b/, 'implements', '인터페이스를 구현한다.'],
  [/\bclass\s+\w+.*\bextends\b/, 'extends', '부모 클래스를 상속한다.'],
  [/\bclass\s+\w+/, 'class', '객체의 설계도. 필드(데이터)와 메서드(동작)를 가진다.'],
  [/^\s*(?:else\s+)?if\s*\(|\}\s*else\s+if\s*\(/, 'if 조건문', '조건식이 true일 때만 블록을 실행한다. 업무 흐름도의 조건 판단 노드에 해당한다.'],
  [/\belse\b/, 'else', '앞의 조건이 false일 때 실행된다.'],
  [/^\s*for\s*\(.*:.*\)/, '향상된 for문', '컬렉션의 요소를 하나씩 꺼내 반복한다.'],
  [/^\s*for\s*\(/, 'for 반복문', '초기식; 조건식; 증감식으로 반복한다.'],
  [/^\s*while\s*\(/, 'while 반복문', '조건이 true인 동안 반복한다.'],
  [/^\s*try\b/, 'try', '예외가 발생할 수 있는 코드를 감싼다.'],
  [/\bcatch\s*\(/, 'catch', 'try에서 발생한 특정 타입의 예외를 받아 처리한다.'],
  [/\bthrow\s+new\b/, 'throw', '예외를 발생시켜 처리를 중단하고 호출한 쪽으로 알린다.'],
  [/^\s*return\b/, 'return', '메서드를 끝내고 값을 호출한 쪽에 돌려준다.'],
  [/\bprivate\s+final\b/, 'private final 필드', '생성 시 한 번만 값이 정해지는 필드. 생성자 주입과 함께 쓰인다.'],
  [/\bnew\s+[A-Z]\w*/, 'new', '객체를 생성한다. (컨테이너가 관리하는 Bean은 직접 new 하지 않는다)'],
  [/\bfetch\s*\(/, 'fetch', '서버에 HTTP 요청을 보내고 Promise를 반환한다(비동기).'],
  [/\.then\s*\(/, 'Promise.then', '비동기 작업이 끝나면 실행할 콜백을 등록한다.'],
  [/JSON\.stringify/, 'JSON.stringify', '객체를 JSON 문자열로 변환한다.'],
  [/\bfunction\s+\w+/, 'function', '자바스크립트 함수 선언'],
  [/document\.getElementById/, 'DOM 조회', '화면 요소를 id로 찾는다.'],
  [/<select\b/, '<select>', '조회 SQL. id가 Mapper 메서드 이름과 연결된다.'],
  [/<insert\b/, '<insert>', '등록 SQL. id가 Mapper 메서드 이름과 연결된다.'],
  [/<update\b/, '<update>', '수정 SQL'],
  [/<delete\b/, '<delete>', '삭제 SQL'],
  [/<mapper\b/, '<mapper namespace>', 'Mapper 인터페이스의 전체 이름과 연결된다.'],
  [/#\{\w+\}/, '#{ } 바인딩', '값을 PreparedStatement 파라미터로 안전하게 전달한다.'],
  [/\bSELECT\b/i, 'SELECT', '테이블에서 데이터를 조회한다.'],
  [/\bINSERT\b/i, 'INSERT', '테이블에 데이터를 저장한다.'],
  [/CREATE\s+TABLE/i, 'CREATE TABLE', '테이블 구조를 정의한다.'],
  [/^\s*(public|protected|private)\b.*\(.*\)\s*(throws [\w., ]+)?\s*\{?\s*$/, '메서드 선언', '접근제어자 반환타입 이름(매개변수) — 하나의 동작 단위'],
]

export function innermostSymbol(p: Project, file: string, line: number): CodeSymbol | undefined {
  return p.symbols
    .filter((s) => s.file === file && s.kind !== 'file' && line >= s.start && line <= s.end)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
}

/** 코드 위치(파일 · 줄)가 속한 업무 기능. 현재 기능에 속하면 현재 기능, 아니면 업무 흐름도 단계가 그 줄을 가리키는 기능 → 호출 경로에 그 함수가 있는 기능 순 */
export function featureAt(p: Project, file: string, line: number | null, current?: Feature | null): Feature | undefined {
  const syms = line === null
    ? p.symbols.filter((s) => s.file === file && s.kind !== 'file')
    : p.symbols.filter((s) => s.file === file && s.kind !== 'file' && line >= s.start && line <= s.end)
  const inChain = (f: Feature) => syms.some((s) => f.chain.includes(s.id) || f.viewSymbols.includes(s.id) || f.entry === s.id)
  const inFlow = (f: Feature) => line !== null && !!(p.flows[f.id] ?? p.autoFlows[f.id])?.nodes.some((n) => n.ranges.some((r) => r.file === file && line >= r.start && line <= r.end))
  if (current && current.id !== '__project__' && (inFlow(current) || inChain(current))) return current
  return p.features.find(inFlow) ?? p.features.find(inChain)
}

export function classOf(p: Project, sym: CodeSymbol | undefined): CodeSymbol | undefined {
  if (!sym) return undefined
  if (sym.kind === 'class' || sym.kind === 'interface') return sym
  return p.symbols.find((s) => s.id === sym.owner && (s.kind === 'class' || s.kind === 'interface'))
}

export function explainLine(p: Project, file: string, line: number): Explanation | null {
  const f = p.files.find((x) => x.path === file)
  if (!f) return null
  const authored = p.explanations
    .filter((e) => e.file === file && line >= e.start && line <= e.end)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
  const concepts = conceptsAt(p, file, line)
  if (authored) return { ...authored, concepts: [...new Set([...(authored.concepts ?? []), ...concepts])] }

  const text = f.lines[line - 1] ?? ''
  if (!text.trim()) return null
  const isJs = f.language === 'javascript' || f.language === 'typescript'
  const rules = f.language === 'python' ? PY_RULES : [...(isJs ? JS_RULES : []), ...RULES]
  const matched = (f.language === 'python' && /^\s*#/.test(text) ? [] : rules.filter(([re]) => re.test(text))).slice(0, 3)
  const sym = innermostSymbol(p, file, line)
  const L = LAYER_INFO[f.layer]
  return {
    file, start: line, end: line, auto: true,
    title: matched.length ? matched.map((m) => m[1]).join(' · ') : '코드 라인',
    syntax: matched.length ? matched.map((m) => `${m[1]}: ${m[2]}`).join('\n') : undefined,
    role: `${L.title} 계층(${L.desc})${sym ? ` · ${sym.kind === 'file' ? sym.name : sym.id} 안의 코드` : ''}`,
    concepts,
  }
}

export interface LineLinks {
  symbol?: CodeSymbol
  callees: { call: CallRel; target: CodeSymbol }[]
  callers: { call: CallRel; source: CodeSymbol }[]
  deps: { dep: DepRel; target?: CodeSymbol }[]
}

/** Cross-File Navigation: 선택한 줄에서 이동할 수 있는 다른 파일/심볼 */
export function lineLinks(p: Project, file: string, line: number): LineLinks {
  const byId = new Map(p.symbols.map((s) => [s.id, s]))
  const sym = innermostSymbol(p, file, line)
  const inFile = new Set(p.symbols.filter((s) => s.file === file).map((s) => s.id))
  const callees = p.calls
    .filter((c) => {
      if (!inFile.has(c.from)) return false
      const from = byId.get(c.from)!
      return c.line === line || (from.kind === 'sql' && line >= from.start && line <= from.end)
    })
    .map((c) => ({ call: c, target: byId.get(c.to)! }))
    .filter((x) => x.target && x.target.file)
  const callers = sym ? p.calls.filter((c) => c.to === sym.id || c.via === sym.id).map((c) => ({ call: c, source: byId.get(c.from)! })).filter((x) => x.source) : []
  const deps = p.deps
    .filter((d) => d.file === file && d.line === line)
    .map((d) => ({ dep: d, target: byId.get(d.to) ?? byId.get(d.to.replace(/^bean:/, '')) }))
  return { symbol: sym, callees, callers, deps }
}

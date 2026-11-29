// 문법 학습: 문법 항목 설명과 파일 안의 사용 위치 찾기
import { mask } from './analyzer.ts'
import type { SyntaxKind } from './syntaxFlow.ts'
import type { SourceFile } from './types.ts'

export interface SyntaxDoc {
  id: string
  name: string
  group: '조건 · 분기' | '반복' | '예외' | '함수 · 반환' | '객체 · 타입' | '비동기' | '표현식' | '화면(React)'
  langs: ('java' | 'js')[]
  re?: RegExp // bare(문자열·주석 제거) 줄에서 찾는다
  desc: string
  role: string
  caution?: string
  example?: string
}

export const SYNTAX: SyntaxDoc[] = [
  { id: 'if', name: 'if / else 조건문', group: '조건 · 분기', langs: ['java', 'js'], re: /\bif\s*\(/,
    desc: '조건식이 true면 if 블록을, false면 else 블록(있을 때)을 실행한다.',
    role: '검증 · 권한 · 상태에 따라 처리를 나누는 업무 규칙을 코드로 표현한다. 흐름도의 조건 판단(◇) 노드가 된다.',
    caution: '조건이 길면 의미 있는 이름의 변수나 메서드로 뽑는다. 예외 상황을 먼저 return/throw 하는 "조기 반환"으로 중첩을 줄인다.',
    example: 'if (amount <= 0) {\n  throw new Error("잘못된 금액");\n}' },
  { id: 'switch', name: 'switch / case', group: '조건 · 분기', langs: ['java', 'js'], re: /\bswitch\s*\(/,
    desc: '하나의 값을 여러 case와 비교해 같은 case로 이동한다. break가 없으면 다음 case로 이어서 실행된다(fall-through).',
    role: '등급 · 상태 코드처럼 정해진 값 목록에 따라 처리를 나눌 때 if-else 사슬보다 읽기 쉽다.',
    caution: 'break 누락으로 다음 case까지 실행되는 실수가 잦다. Java 14+의 화살표 case(->)는 fall-through가 없다.' },
  { id: 'ternary', name: '삼항 연산자 a ? b : c', group: '조건 · 분기', langs: ['java', 'js'], re: /[\w)\]]\s+\?\s+[^:]+\s:\s/,
    desc: '조건이 true면 b, false면 c를 값으로 돌려주는 식.',
    role: '간단한 값 선택(기본값, 표시 문구)을 한 줄로 쓴다.',
    caution: '중첩하면 읽기 어렵다. 처리(부수효과)가 있으면 if문을 쓴다.' },
  { id: 'logical', name: '논리 연산자 && · || · !', group: '조건 · 분기', langs: ['java', 'js'], re: /&&|\|\|/,
    desc: '&&는 둘 다 true, ||는 하나라도 true일 때 true. 왼쪽만으로 결과가 정해지면 오른쪽은 계산하지 않는다(단락 평가).',
    role: '여러 업무 조건을 하나의 판단으로 묶는다 (예: 회원이거나 5만원 이상).',
    caution: '단락 평가 때문에 오른쪽의 메서드 호출이 실행되지 않을 수 있다.' },
  { id: 'for', name: 'for 반복문', group: '반복', langs: ['java', 'js'], re: /\bfor\s*\([^)]*;/,
    desc: '초기식; 조건식; 증감식 — 조건이 true인 동안 본문을 반복한다.',
    role: '목록의 순번(index)이 필요하거나 정해진 횟수만큼 처리할 때 쓴다.',
    caution: '경계값(< 와 <=)을 틀리면 한 번 더/덜 실행된다.' },
  { id: 'foreach', name: '향상된 for / for…of', group: '반복', langs: ['java', 'js'], re: /\bfor\s*\(\s*(final\s+)?[\w<>[\],\s]+\s+\w+\s*:[^:]|\bfor\s*\(\s*(const|let|var)\s+[^;]+\s(of|in)\s/,
    desc: '컬렉션(배열 · 리스트)의 요소를 처음부터 하나씩 꺼내 반복한다.',
    role: '장바구니 상품, 주문 목록처럼 "모든 항목에 대해" 처리할 때 쓴다.',
    caution: 'JS의 for…in은 배열 값이 아니라 키(인덱스 문자열)를 돈다. 배열에는 for…of를 쓴다. Java는 반복 중 리스트에서 remove하면 예외가 난다.' },
  { id: 'while', name: 'while / do-while', group: '반복', langs: ['java', 'js'], re: /\bwhile\s*\(|\bdo\s*\{/,
    desc: 'while은 조건을 먼저 확인하고 반복한다. do-while은 본문을 한 번 실행한 뒤 조건을 확인한다.',
    role: '반복 횟수를 미리 알 수 없을 때(재시도, 페이지 넘기며 조회) 쓴다.',
    caution: '조건이 언젠가 false가 되도록 변수를 바꾸지 않으면 무한 반복이 된다.' },
  { id: 'break', name: 'break / continue', group: '반복', langs: ['java', 'js'], re: /\b(break|continue)\s*;?/,
    desc: 'break는 반복문(또는 switch)을 즉시 빠져나가고, continue는 이번 회차의 나머지를 건너뛰고 다음 반복으로 간다.',
    role: '품절 상품 건너뛰기(continue), 한도 초과 시 중단(break)처럼 반복 중의 예외 규칙을 표현한다.' },
  { id: 'stream', name: '컬렉션 함수 (stream · map · filter)', group: '반복', langs: ['java', 'js'], re: /\.stream\(\)|\.(map|filter|reduce|forEach|find|some|every|flatMap)\s*\(/,
    desc: '반복문 대신 "무엇을 할지"를 함수로 넘겨 목록을 변환 · 걸러내기 · 합계한다.',
    role: '목록 → 화면용 데이터 변환, 조건에 맞는 항목만 고르기 등에 쓴다.',
    caution: 'map 안에서 외부 변수를 바꾸는 부수효과는 피한다. Java stream은 한 번만 소비할 수 있다.' },
  { id: 'try', name: 'try / catch / finally', group: '예외', langs: ['java', 'js'], re: /\btry\s*[({]|\bcatch\b|\bfinally\b/,
    desc: 'try 블록에서 예외가 나면 즉시 맞는 catch 블록으로 이동한다. finally는 예외 여부와 관계없이 항상 실행된다.',
    role: '중복 가입 · 외부 API 실패 같은 예상 가능한 실패를 사용자에게 알맞은 응답으로 바꾼다.',
    caution: '예외를 잡고 아무것도 하지 않으면(빈 catch) 오류가 숨는다. 처리할 수 있는 곳에서만 잡는다.' },
  { id: 'throw', name: 'throw', group: '예외', langs: ['java', 'js'], re: /\bthrow\b/,
    desc: '예외를 발생시켜 현재 처리를 중단하고, 호출한 쪽(가장 가까운 catch)으로 알린다.',
    role: '업무 규칙 위반(이미 사용 중인 아이디, 재고 부족)을 호출한 계층에 알린다.',
    caution: 'Java의 checked 예외는 throws 선언이나 catch가 필요하다. 의미 있는 예외 클래스를 만들어 쓴다.' },
  { id: 'return', name: 'return', group: '함수 · 반환', langs: ['java', 'js'], re: /\breturn\b/,
    desc: '함수를 끝내고 값을 호출한 쪽에 돌려준다. 이후 코드는 실행되지 않는다.',
    role: '처리 결과(응답 객체, 계산값, 화면 JSX)를 돌려주거나, 조건이 맞지 않을 때 일찍 끝낸다(조기 반환).' },
  { id: 'method', name: '메서드 · 함수 선언', group: '함수 · 반환', langs: ['java', 'js'], re: /^\s*(public|protected|private)\b[^=;]*\([^;]*\)\s*(throws [\w., ]+)?\s*\{|\bfunction\s+\w+\s*\(/,
    desc: '이름 · 매개변수 · 본문을 가진 동작 단위. Java는 접근제어자와 반환 타입을 함께 쓴다.',
    role: '하나의 업무 동작(가입, 조회, 계산)을 이름 붙여 재사용 가능하게 만든다.',
    caution: '한 함수가 여러 일을 하면 이름 짓기와 테스트가 어려워진다.' },
  { id: 'lambda', name: '람다 · 화살표 함수', group: '함수 · 반환', langs: ['java', 'js'], re: /=>|->/,
    desc: '이름 없는 함수를 식으로 쓴다. (x) => x * 2, x -> x * 2',
    role: '이벤트 핸들러, 콜백, 컬렉션 함수에 동작을 넘길 때 쓴다.',
    caution: 'JS 화살표 함수는 자신만의 this가 없다.' },
  { id: 'class', name: 'class · 객체', group: '객체 · 타입', langs: ['java', 'js'], re: /\bclass\s+\w+/,
    desc: '필드(데이터)와 메서드(동작)를 묶은 설계도. new로 객체(인스턴스)를 만든다.',
    role: 'Controller · Service · VO처럼 역할별로 코드를 나누는 단위가 된다.' },
  { id: 'interface', name: 'interface · implements', group: '객체 · 타입', langs: ['java', 'js'], re: /\binterface\s+\w+|\bimplements\b/,
    desc: '메서드의 규약(이름 · 매개변수 · 반환)만 정하고, 구현은 implements한 클래스가 한다. TS interface는 객체의 모양을 정한다.',
    role: 'Service 인터페이스 → ServiceImpl처럼 사용하는 쪽이 구현에 묶이지 않게 한다 (DI와 함께 쓰임).' },
  { id: 'extends', name: 'extends 상속', group: '객체 · 타입', langs: ['java', 'js'], re: /\bextends\b/,
    desc: '부모 클래스의 필드 · 메서드를 물려받아 확장한다.',
    role: '공통 예외 클래스, 공통 기반 클래스를 만들 때 쓴다.',
    caution: '깊은 상속보다 조합(필드로 가지기)이 유연한 경우가 많다.' },
  { id: 'new', name: 'new 객체 생성', group: '객체 · 타입', langs: ['java', 'js'], re: /\bnew\s+[A-Z]\w*/,
    desc: '클래스로 새 객체를 만든다.',
    role: 'VO · 예외 · 컬렉션 같은 값 객체를 만든다.',
    caution: '스프링 Bean(Service, Mapper)은 직접 new 하지 않고 주입받는다.' },
  { id: 'annotation', name: '애너테이션 · 데코레이터 @', group: '객체 · 타입', langs: ['java', 'js'], re: /^\s*@[A-Z]\w*/,
    desc: '클래스 · 메서드 · 매개변수에 붙이는 표시(메타데이터). 프레임워크가 읽어서 동작을 더한다.',
    role: '@Controller · @Service · @GetMapping · @Transactional처럼 계층 등록과 요청 연결을 선언한다.' },
  { id: 'generic', name: '제네릭 <T>', group: '객체 · 타입', langs: ['java', 'js'], re: /\b[A-Z]\w*<[A-Z?][\w<>?,\s[\]]*>/,
    desc: '담을 타입을 매개변수로 받아 타입을 안전하게 쓴다. List<MemberVO>, Promise<User>',
    role: '컬렉션과 응답 객체가 어떤 데이터를 담는지 컴파일 시점에 확인한다.' },
  { id: 'final', name: 'final · const', group: '객체 · 타입', langs: ['java', 'js'], re: /\bfinal\b|\bconst\b/,
    desc: '한 번 값을 정하면 다시 대입할 수 없는 변수.',
    role: '주입받은 의존 객체(private final)나 설정값처럼 바뀌면 안 되는 값을 표시한다.',
    caution: 'const 객체도 내부 속성은 바뀔 수 있다.' },
  { id: 'types', name: 'TypeScript 타입 표기', group: '객체 · 타입', langs: ['js'], re: /:\s*(string|number|boolean|void|any|unknown|[A-Z]\w*(\[\])?)\s*[,)=;{]|\btype\s+\w+\s*=/,
    desc: '변수 · 매개변수 · 반환값의 타입을 적어 잘못된 사용을 미리 막는다.',
    role: 'API 요청/응답 데이터 모양을 화면과 서버가 같이 지키게 한다.' },
  { id: 'async', name: 'async / await · Promise', group: '비동기', langs: ['js'], re: /\basync\b|\bawait\b|\.then\s*\(/,
    desc: 'await는 Promise(나중에 끝나는 작업)가 끝날 때까지 기다렸다가 결과를 받는다. async 함수 안에서만 쓴다.',
    role: '서버 요청 · DB 조회처럼 시간이 걸리는 작업을 순서대로 읽히게 쓴다.',
    caution: 'await를 빠뜨리면 결과 대신 Promise가 들어온다. 실패는 try/catch로 잡는다.' },
  { id: 'optional', name: '옵셔널 체이닝 ?. · ??', group: '표현식', langs: ['js'], re: /\?\.|\?\?/,
    desc: 'a?.b는 a가 null/undefined면 오류 대신 undefined, a ?? b는 a가 null/undefined일 때 b.',
    role: '아직 도착하지 않은 서버 데이터를 안전하게 읽는다.' },
  { id: 'destructuring', name: '구조 분해 { a, b } = obj', group: '표현식', langs: ['js'], re: /\b(const|let|var)\s*[{[]/,
    desc: '객체 · 배열에서 필요한 값만 꺼내 변수로 만든다.',
    role: 'req.body, props, useState 결과에서 값을 꺼낼 때 쓴다.' },
  { id: 'spread', name: '전개 연산자 ...', group: '표현식', langs: ['js'], re: /\.\.\.[\w(]/,
    desc: '객체 · 배열의 값을 펼쳐 복사하거나 합친다.',
    role: '상태를 바꿀 때 기존 값을 복사해 새 객체를 만든다 (setForm({ ...form, email })).' },
  { id: 'template', name: '템플릿 문자열 `${}`', group: '표현식', langs: ['js'], re: /`/,
    desc: '백틱 안에 ${식}으로 값을 넣어 문자열을 만든다.',
    role: 'URL · 메시지를 만들 때 쓴다.',
    caution: 'SQL을 문자열로 이어 붙이면 SQL 인젝션 위험이 있다.' },
  { id: 'jsx', name: 'JSX', group: '화면(React)', langs: ['js'], re: /<[A-Za-z][\w.]*(\s[^<>]*)?\/?>|<\/[A-Za-z]/,
    desc: 'JS 안에서 HTML처럼 화면 구조를 쓰는 문법. {중괄호} 안에 JS 식을 넣는다.',
    role: '컴포넌트가 무엇을 그릴지 선언한다. onClick={handler}로 사용자 동작을 함수에 연결한다.' },
  { id: 'hook', name: 'React 훅 useXxx', group: '화면(React)', langs: ['js'], re: /\buse[A-Z]\w*\s*\(/,
    desc: 'useState(상태), useEffect(그린 뒤 실행) 등 컴포넌트에 기능을 더하는 함수.',
    role: '입력값 · 조회 결과를 상태로 보관하고, 화면이 열릴 때 데이터를 불러온다.',
    caution: '조건문 · 반복문 안에서 호출하면 안 된다 (항상 같은 순서로 호출).' },
]

export const SYNTAX_BY_ID = new Map(SYNTAX.map((s) => [s.id, s]))

/** 흐름도 노드 종류 → 문법 항목 */
export const KIND_DOC: Partial<Record<SyntaxKind, string>> = {
  if: 'if', switch: 'switch', for: 'for', foreach: 'foreach', while: 'while', do: 'while',
  try: 'try', catch: 'try', finally: 'try', throw: 'throw', return: 'return', break: 'break', continue: 'break', start: 'method', end: 'return',
}

export const NODE_ROLE: Partial<Record<SyntaxKind, string>> = {
  start: '함수가 호출되면 여기서 시작한다. 괄호 안은 호출한 쪽이 넘겨주는 매개변수다.',
  end: '함수의 마지막 줄까지 실행되면 호출한 쪽으로 돌아간다.',
  statement: '변수 선언 · 대입처럼 값을 준비하거나 바꾸는 문장들이다.',
  call: '다른 함수 · 메서드를 호출한다. 호출된 함수가 끝나면 다음 문장으로 돌아온다.',
  output: '결과를 출력하거나 돌려준다.',
}

const langOf = (f: SourceFile): 'java' | 'js' | null =>
  f.language === 'java' ? 'java' : f.language === 'javascript' || f.language === 'typescript' ? 'js' : /\.(jsp|html?)$/i.test(f.path) ? 'js' : null

/** 파일 안에서 각 문법 항목이 쓰인 줄 */
export function syntaxUsage(file: SourceFile): { doc: SyntaxDoc; lines: number[] }[] {
  const lang = langOf(file)
  if (!lang) return []
  const { bare, code } = mask(file.lines, { backtick: lang === 'js', html: /\.(jsp|html?)$/i.test(file.path) })
  const jsxFile = /\.(jsx|tsx)$/i.test(file.path)
  const out: { doc: SyntaxDoc; lines: number[] }[] = []
  for (const doc of SYNTAX) {
    if (!doc.re || !doc.langs.includes(lang)) continue
    if ((doc.id === 'jsx' || doc.id === 'hook') && !jsxFile) continue
    if (doc.id === 'types' && !/\.tsx?$/i.test(file.path)) continue
    const src = doc.id === 'template' ? code : bare
    const lines: number[] = []
    src.forEach((l, i) => { if (doc.re!.test(l)) lines.push(i + 1) })
    if (lines.length) out.push({ doc, lines })
  }
  return out
}

/** 한 줄에서 쓰인 문법 항목 */
export function syntaxAt(file: SourceFile, line: number): SyntaxDoc[] {
  return syntaxUsage(file).filter((u) => u.lines.includes(line)).map((u) => u.doc)
}

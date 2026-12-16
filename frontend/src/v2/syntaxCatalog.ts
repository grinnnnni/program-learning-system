// 문법 학습: 문법 항목 설명과 파일 안의 사용 위치 찾기
import { mask } from './analyzer.ts'
import type { SyntaxKind } from './syntaxFlow.ts'
import { PY_ONLY, PY_SHARED } from './syntaxCatalogPy.ts'
import type { SourceFile } from './types.ts'

/** 문법 목록을 나누는 문서 종류 */
export type SynLang = 'java' | 'js' | 'py' | 'html' | 'jsp' | 'css' | 'xml' | 'sql' | 'yaml' | 'props' | 'json'
type DocText = Pick<SyntaxDoc, 'name' | 'desc' | 'role' | 'caution' | 'example'>

export interface SyntaxDoc {
  id: string
  name: string
  group: string
  langs: SynLang[]
  re?: RegExp // bare(문자열·주석 제거) 줄에서 찾는다 (raw면 원래 줄)
  /** 언어마다 다른 찾기 규칙 (Python의 if 는 괄호 없이 if x: 로 쓴다) */
  reBy?: Partial<Record<SynLang, RegExp>>
  /** 문자열 · 주석을 지우지 않은 줄에서 찾는다 (마크업 · 설정 파일) */
  raw?: boolean
  /** 언어마다 다르게 보여줄 이름 · 설명 (Java와 JS가 함께 쓰는 항목) */
  by?: Partial<Record<SynLang, Partial<DocText>>>
  desc: string
  role: string
  caution?: string
  example?: string
  /** 라이브러리 · API 항목: 출처 · 공식 문서 · 이 파일에서 쓴 메서드 · import한 이름 */
  lib?: string
  docs?: string
  used?: { name: string; desc?: string }[]
  imported?: string[]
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
    caution: 'break 누락으로 다음 case까지 실행되는 실수가 잦다. Java 14+의 화살표 case(->)는 fall-through가 없다.',
    by: { js: { caution: 'break 누락으로 다음 case까지 실행되는 실수가 잦다. case 값은 === (타입까지 같음)으로 비교한다.' }, java: { caution: 'break 누락으로 다음 case까지 실행되는 실수가 잦다. Java 14+의 화살표 case(->)는 fall-through가 없다.' } } },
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
    caution: 'JS의 for…in은 배열 값이 아니라 키(인덱스 문자열)를 돈다. 배열에는 for…of를 쓴다. Java는 반복 중 리스트에서 remove하면 예외가 난다.',
    by: { java: { name: '향상된 for (for-each)', caution: '반복 중에 리스트에서 remove하면 ConcurrentModificationException이 난다. 지우려면 Iterator나 removeIf를 쓴다.' }, js: { name: 'for…of / for…in', caution: 'for…in은 배열 값이 아니라 키(인덱스 문자열)를 돈다. 배열에는 for…of를 쓴다.' } } },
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
    caution: 'map 안에서 외부 변수를 바꾸는 부수효과는 피한다. Java stream은 한 번만 소비할 수 있다.',
    by: { java: { name: 'stream · 컬렉션 처리', desc: 'list.stream().filter(…).map(…).collect(…)처럼 반복문 대신 "무엇을 할지"를 람다로 넘겨 목록을 변환 · 걸러내기 · 합계한다.', caution: 'stream은 한 번만 소비할 수 있다. 단순 반복은 for-each가 더 읽기 쉬울 때가 많다.' }, js: { name: '배열 함수 (map · filter · reduce)', desc: 'arr.map(x => …), arr.filter(x => …)처럼 반복문 대신 함수를 넘겨 새 배열을 만든다.', caution: 'map 안에서 바깥 변수를 바꾸는 부수효과는 피한다. forEach는 값을 돌려주지 않는다.' } } },
  { id: 'try', name: 'try / catch / finally', group: '예외', langs: ['java', 'js'], re: /\btry\s*[({]|\bcatch\b|\bfinally\b/,
    desc: 'try 블록에서 예외가 나면 즉시 맞는 catch 블록으로 이동한다. finally는 예외 여부와 관계없이 항상 실행된다.',
    role: '중복 가입 · 외부 API 실패 같은 예상 가능한 실패를 사용자에게 알맞은 응답으로 바꾼다.',
    caution: '예외를 잡고 아무것도 하지 않으면(빈 catch) 오류가 숨는다. 처리할 수 있는 곳에서만 잡는다.',
    by: { java: { caution: 'checked 예외는 catch하거나 throws로 넘겨야 한다. 빈 catch로 오류를 숨기지 않는다.' }, js: { caution: 'await 하지 않은 Promise의 실패는 try/catch로 잡히지 않는다. 빈 catch로 오류를 숨기지 않는다.' } } },
  { id: 'throw', name: 'throw', group: '예외', langs: ['java', 'js'], re: /\bthrow\b/,
    desc: '예외를 발생시켜 현재 처리를 중단하고, 호출한 쪽(가장 가까운 catch)으로 알린다.',
    role: '업무 규칙 위반(이미 사용 중인 아이디, 재고 부족)을 호출한 계층에 알린다.',
    caution: 'Java의 checked 예외는 throws 선언이나 catch가 필요하다. 의미 있는 예외 클래스를 만들어 쓴다.',
    by: { java: { caution: 'checked 예외는 throws 선언이나 catch가 필요하다. 의미 있는 예외 클래스(DuplicateMemberException 등)를 만들어 쓴다.' }, js: { caution: 'new Error(…) 객체를 던져야 stack 정보가 남는다. async 함수 안의 throw는 Promise reject가 된다.' } } },
  { id: 'return', name: 'return', group: '함수 · 반환', langs: ['java', 'js'], re: /\breturn\b/,
    desc: '함수를 끝내고 값을 호출한 쪽에 돌려준다. 이후 코드는 실행되지 않는다.',
    role: '처리 결과(응답 객체, 계산값, 화면 JSX)를 돌려주거나, 조건이 맞지 않을 때 일찍 끝낸다(조기 반환).' },
  { id: 'method', name: '메서드 · 함수 선언', group: '함수 · 반환', langs: ['java', 'js'], re: /^\s*(public|protected|private)\b[^=;]*\([^;]*\)\s*(throws [\w., ]+)?\s*\{|\bfunction\s+\w+\s*\(/,
    desc: '이름 · 매개변수 · 본문을 가진 동작 단위. Java는 접근제어자와 반환 타입을 함께 쓴다.',
    role: '하나의 업무 동작(가입, 조회, 계산)을 이름 붙여 재사용 가능하게 만든다.',
    caution: '한 함수가 여러 일을 하면 이름 짓기와 테스트가 어려워진다.',
    by: { java: { desc: '접근제어자 · 반환 타입 · 이름 · 매개변수 · 본문으로 이루어진 동작 단위. public MemberVO find(String id) { … }' }, js: { name: '함수 선언 function', desc: 'function 이름(매개변수) { … }로 만드는 동작 단위. 반환 타입은 적지 않는다(TypeScript는 : 타입). 선언 전에 호출해도 된다(호이스팅).' } } },
  { id: 'lambda', name: '람다 · 화살표 함수', group: '함수 · 반환', langs: ['java', 'js'], re: /=>|->/,
    desc: '이름 없는 함수를 식으로 쓴다. (x) => x * 2, x -> x * 2',
    role: '이벤트 핸들러, 콜백, 컬렉션 함수에 동작을 넘길 때 쓴다.',
    caution: 'JS 화살표 함수는 자신만의 this가 없다.',
    by: { java: { name: '람다 ->', desc: '(x) -> x * 2처럼 함수형 인터페이스를 식 하나로 구현한다.', role: 'stream().map(), Comparator, 이벤트 처리에 동작을 넘긴다.', caution: '람다 안에서 바깥 지역 변수는 바꿀 수 없다(effectively final).' }, js: { name: '화살표 함수 =>', desc: '(x) => x * 2처럼 이름 없는 함수를 식으로 쓴다. 본문이 식 하나면 그 값을 돌려준다.', role: 'onClick, map/filter, then 콜백, 짧은 함수 정의에 쓴다.', caution: '화살표 함수는 자신만의 this가 없다(바깥 this를 쓴다).' } } },
  { id: 'class', name: 'class · 객체', group: '객체 · 타입', langs: ['java', 'js'], re: /\bclass\s+\w+/,
    desc: '필드(데이터)와 메서드(동작)를 묶은 설계도. new로 객체(인스턴스)를 만든다.',
    role: 'Controller · Service · VO처럼 역할별로 코드를 나누는 단위가 된다.',
    by: { js: { desc: '생성자(constructor) · 필드 · 메서드를 묶은 설계도. new로 객체를 만든다.', role: 'NestJS 서비스 · 컨트롤러, 오류 클래스처럼 역할 단위를 만든다. React는 주로 함수 컴포넌트를 쓴다.' } } },
  { id: 'interface', name: 'interface · implements', group: '객체 · 타입', langs: ['java', 'js'], re: /\binterface\s+\w+|\bimplements\b/,
    desc: '메서드의 규약(이름 · 매개변수 · 반환)만 정하고, 구현은 implements한 클래스가 한다. TS interface는 객체의 모양을 정한다.',
    role: 'Service 인터페이스 → ServiceImpl처럼 사용하는 쪽이 구현에 묶이지 않게 한다 (DI와 함께 쓰임).',
    by: { java: { desc: '메서드의 규약(이름 · 매개변수 · 반환)만 정하고, 구현은 implements한 클래스가 한다.' }, js: { name: 'interface (TypeScript)', desc: '객체의 모양(속성 이름 · 타입)을 정한다. 컴파일 후에는 사라져 실행 코드가 생기지 않는다.', role: 'API 응답 · props · 엔티티의 모양을 화면과 서버가 함께 지키게 한다.' } } },
  { id: 'extends', name: 'extends 상속', group: '객체 · 타입', langs: ['java', 'js'], re: /\bextends\b/,
    desc: '부모 클래스의 필드 · 메서드를 물려받아 확장한다.',
    role: '공통 예외 클래스, 공통 기반 클래스를 만들 때 쓴다.',
    caution: '깊은 상속보다 조합(필드로 가지기)이 유연한 경우가 많다.',
    by: { js: { role: '오류 클래스(class NotFoundError extends Error), React 클래스 컴포넌트, TS 인터페이스 확장에 쓴다.' } } },
  { id: 'new', name: 'new 객체 생성', group: '객체 · 타입', langs: ['java', 'js'], re: /\bnew\s+[A-Z]\w*/,
    desc: '클래스로 새 객체를 만든다.',
    role: 'VO · 예외 · 컬렉션 같은 값 객체를 만든다.',
    caution: '스프링 Bean(Service, Mapper)은 직접 new 하지 않고 주입받는다.',
    by: { js: { desc: 'class나 생성자 함수로 새 객체를 만든다. new Date(), new Error(…), new Map()', caution: '' } } },
  { id: 'annotation', name: '애너테이션 · 데코레이터 @', group: '객체 · 타입', langs: ['java', 'js'], re: /^\s*@[A-Z]\w*/,
    desc: '클래스 · 메서드 · 매개변수에 붙이는 표시(메타데이터). 프레임워크가 읽어서 동작을 더한다.',
    role: '@Controller · @Service · @GetMapping · @Transactional처럼 계층 등록과 요청 연결을 선언한다.',
    by: { java: { name: '애너테이션 @' }, js: { name: '데코레이터 @', desc: '클래스 · 메서드 · 매개변수 앞에 붙여 프레임워크가 동작을 더하게 한다 (TypeScript 실험 기능).', role: '@Controller() · @Injectable() · @Get()처럼 NestJS · TypeORM이 역할과 요청 경로를 등록한다.' } } },
  { id: 'generic', name: '제네릭 <T>', group: '객체 · 타입', langs: ['java', 'js'], re: /\b[A-Z]\w*<[A-Z?][\w<>?,\s[\]]*>/,
    desc: '담을 타입을 매개변수로 받아 타입을 안전하게 쓴다. List<MemberVO>, Promise<User>',
    role: '컬렉션과 응답 객체가 어떤 데이터를 담는지 컴파일 시점에 확인한다.',
    by: { java: { desc: 'List<MemberVO>, Map<String, Integer>처럼 담을 타입을 정해 형변환 없이 안전하게 쓴다.' }, js: { name: '제네릭 <T> (TypeScript)', desc: 'Promise<User>, useState<string>()처럼 타입을 매개변수로 넘긴다.' } } },
  { id: 'final', name: 'final · const', group: '객체 · 타입', langs: ['java', 'js'], re: /\bfinal\b|\bconst\b/,
    desc: '한 번 값을 정하면 다시 대입할 수 없는 변수.',
    role: '주입받은 의존 객체(private final)나 설정값처럼 바뀌면 안 되는 값을 표시한다.',
    caution: 'const 객체도 내부 속성은 바뀔 수 있다.',
    by: { java: { name: 'final 변경 불가', caution: 'final 참조라도 객체 내부 값은 바뀔 수 있다.' }, js: { name: 'const 상수', role: '다시 대입하지 않는 값(설정, 함수 정의, useState 결과)을 표시한다. 기본은 const, 바뀌는 값만 let.', caution: 'const 객체 · 배열도 내부 값은 바뀔 수 있다.' } } },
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
  // ---------------- HTML (JSP 화면 포함): 마크업 부분 ----------------
  { id: 'html-doc', name: '문서 구조 <!DOCTYPE> · head · body', group: 'HTML 구조', langs: ['html', 'jsp'], raw: true, re: /<!DOCTYPE|<\/?(html|head|body)\b/i,
    desc: '문서 종류를 선언한 뒤, head(제목 · 스타일 · 스크립트처럼 화면에 안 보이는 정보)와 body(화면에 보이는 내용)로 나눈다.',
    role: '한 화면(페이지)의 뼈대. 업무 화면 하나가 보통 HTML/JSP 파일 하나다.' },
  { id: 'html-meta', name: '<meta> · <title> · <link>', group: 'HTML 구조', langs: ['html', 'jsp'], raw: true, re: /<(meta|title|link)\b/i,
    desc: '문자 인코딩(charset), 화면 크기(viewport), 탭 제목, 외부 CSS 연결을 head에 적는다.',
    role: '한글 깨짐 방지(UTF-8), 모바일 화면 대응(viewport)처럼 화면 전체에 적용되는 설정.' },
  { id: 'html-layout', name: '영역 태그 div · section · header · nav', group: 'HTML 구조', langs: ['html', 'jsp'], raw: true, re: /<(div|section|header|footer|main|nav|article|aside)\b/i,
    desc: '화면을 영역(상자)으로 나눈다. div는 의미 없는 상자, header · nav · main · section은 역할이 있는 영역.',
    role: '검색 영역 · 목록 · 상세처럼 업무 화면을 구획한다. CSS는 이 영역 단위로 배치한다.' },
  { id: 'html-text', name: '글자 · 목록 태그 h1~h6 · p · ul/li', group: 'HTML 구조', langs: ['html', 'jsp'], raw: true, re: /<(h[1-6]|p|ul|ol|li|span|strong|em|br)\b/i,
    desc: '제목(h1~h6), 문단(p), 목록(ul · ol의 li), 글자 일부(span)를 표시한다.',
    role: '안내 문구, 오류 메시지, 메뉴 목록을 화면에 보여준다.' },
  { id: 'html-table', name: '<table> 표', group: 'HTML 구조', langs: ['html', 'jsp'], raw: true, re: /<(table|thead|tbody|tr|td|th)\b/i,
    desc: 'tr(행) 안에 th(제목 칸) · td(칸)를 두어 표를 만든다.',
    role: '회원 목록 · 주문 내역처럼 조회 결과를 행과 열로 보여준다.' },
  { id: 'html-a', name: '링크 <a href>', group: '화면 이동 · 입력', langs: ['html', 'jsp'], raw: true, re: /<a\b[^>]*\bhref\s*=/i,
    desc: '누르면 href 주소로 이동한다 (GET 요청).',
    role: '목록 → 상세, 메뉴 이동처럼 화면 사이를 잇는다.',
    caution: '데이터를 바꾸는 동작(삭제 등)은 링크(GET) 대신 form(POST)이나 버튼 + 요청으로 한다.' },
  { id: 'html-form', name: '<form> 입력값 전송', group: '화면 이동 · 입력', langs: ['html', 'jsp'], raw: true, re: /<form\b/i,
    desc: '안에 있는 입력값을 action 주소로, method(GET · POST) 방식으로 서버에 보낸다.',
    role: '가입 · 로그인 · 등록처럼 사용자가 입력한 데이터가 서버 Controller로 가는 출발점.',
    caution: '비밀번호는 POST로 보낸다. 화면 검증과 별개로 서버에서도 반드시 다시 검증한다.' },
  { id: 'html-input', name: '입력 요소 input · select · button', group: '화면 이동 · 입력', langs: ['html', 'jsp'], raw: true, re: /<(input|select|textarea|button|label|option)\b/i,
    desc: '사용자가 값을 입력 · 선택하는 요소. name 속성이 서버로 보내지는 이름이 된다.',
    role: 'name이 서버의 요청 파라미터 · VO 필드 이름과 같아야 값이 자동으로 담긴다(바인딩).',
    caution: 'required · maxlength는 사용 편의용이고 서버 검증을 대신하지 않는다.' },
  { id: 'html-attr', name: 'id · class 속성', group: '화면 이동 · 입력', langs: ['html', 'jsp'], raw: true, re: /\s(id|class)\s*=/i,
    desc: 'id는 문서에서 하나뿐인 이름, class는 여러 요소에 함께 붙이는 묶음 이름.',
    role: '스크립트(getElementById, $(\'#id\'))와 CSS가 요소를 찾는 손잡이.',
    caution: '같은 id를 두 번 쓰면 스크립트가 첫 요소만 찾는다.' },
  { id: 'html-event', name: '이벤트 속성 onclick · onsubmit', group: '화면 이동 · 입력', langs: ['html', 'jsp'], raw: true, re: /\son[a-z]+\s*=/i,
    desc: '클릭 · 제출 같은 사용자 동작이 일어나면 적어 둔 스크립트를 실행한다.',
    role: '버튼 클릭 → JS 함수 → 서버 요청으로 이어지는 업무 흐름의 시작점.',
    caution: '로직이 길면 script 안의 함수로 빼거나 addEventListener로 연결하는 편이 관리하기 쉽다.' },
  { id: 'html-script', name: '<script> · <style> 넣기', group: 'HTML 구조', langs: ['html', 'jsp'], raw: true, re: /<(script|style)\b/i,
    desc: '페이지에 JS 코드 · CSS를 직접 넣거나, src · href로 외부 파일을 불러온다.',
    role: '화면 동작(입력 검증 · 서버 요청)과 모양을 붙인다.',
    caution: 'script는 HTML 읽기를 멈추게 하므로 body 끝에 두거나 defer를 붙인다.' },
  // ---------------- JSP ----------------
  { id: 'jsp-directive', name: 'JSP 지시어 <%@ %>', group: 'JSP', langs: ['jsp'], raw: true, re: /<%@/,
    desc: 'page(인코딩 · import), taglib(JSTL 같은 태그 묶음), include(다른 JSP 포함)를 선언한다.',
    role: '한글 인코딩 설정과 JSTL 사용 준비. 파일 맨 위에 둔다.' },
  { id: 'jsp-scriptlet', name: '스크립틀릿 <% %> · <%= %>', group: 'JSP', langs: ['jsp'], raw: true, re: /<%(?![@-])/,
    desc: 'JSP 안에 Java 코드를 직접 넣는다. <%= 값 %>은 값을 화면에 출력한다.',
    role: '예전 방식의 화면 로직.',
    caution: '화면과 로직이 섞여 고치기 어렵다. EL(${}) · JSTL로 바꾸는 것이 좋다.' },
  { id: 'jsp-el', name: 'EL 표현식 ${…}', group: 'JSP', langs: ['jsp'], raw: true, re: /\$\{/,
    desc: 'Controller가 Model에 담은 값을 이름으로 꺼내 출력한다. ${member.name}',
    role: '서버 → 화면 데이터 전달의 마지막 단계.',
    caution: '사용자가 입력한 값은 <c:out>이나 fn:escapeXml로 출력해 스크립트 삽입(XSS)을 막는다.' },
  { id: 'jsp-jstl', name: 'JSTL 태그 <c:if> · <c:forEach>', group: 'JSP', langs: ['jsp'], raw: true, re: /<\/?(c|fmt|fn|spring|form|sec):\w+/,
    desc: '조건(c:if · c:choose) · 반복(c:forEach) · 날짜/숫자 서식(fmt)을 태그로 쓴다.',
    role: '목록 출력(c:forEach), 권한 · 상태별 표시(c:if)를 Java 코드 없이 표현한다.' },
  // ---------------- XML (MyBatis · Spring 설정) ----------------
  { id: 'xml-decl', name: 'XML 선언 · DOCTYPE', group: 'XML 기본', langs: ['xml'], raw: true, re: /<\?xml|<!DOCTYPE/i,
    desc: 'XML 버전 · 인코딩과 이 문서가 따르는 규칙(DTD · 스키마)을 맨 위에 선언한다.',
    role: 'MyBatis · Spring이 파일 형식을 확인하고, 편집기가 자동 완성을 해 준다.' },
  { id: 'mb-mapper', name: 'MyBatis <mapper namespace>', group: 'MyBatis 매퍼', langs: ['xml'], raw: true, re: /<mapper\b/,
    desc: '이 파일의 SQL들이 어느 Mapper 인터페이스에 속하는지 namespace(패키지까지 포함한 인터페이스 이름)로 연결한다.',
    role: 'Java Mapper 메서드 ↔ XML SQL을 잇는 연결점.',
    caution: 'namespace는 인터페이스 전체 이름과, 각 SQL의 id는 메서드 이름과 정확히 같아야 한다.' },
  { id: 'mb-stmt', name: 'SQL 태그 <select> · <insert> · <update> · <delete>', group: 'MyBatis 매퍼', langs: ['xml'], raw: true, re: /<(select|insert|update|delete)\b/,
    desc: 'id(= Mapper 메서드 이름)에 실행할 SQL을 담는다. parameterType · resultType으로 입력 · 결과 타입을 정한다.',
    role: 'Service → Mapper 호출이 실제 SQL이 되는 지점.' },
  { id: 'mb-param', name: '#{} 파라미터 바인딩', group: 'MyBatis 매퍼', langs: ['xml'], raw: true, re: /#\{/,
    desc: '값을 ?로 바꿔 안전하게 넣는다(PreparedStatement). #{userId}는 매개변수 · VO의 userId 값.',
    role: '사용자 입력을 SQL에 넣는 기본 방법.' },
  { id: 'mb-dollar', name: '${} 문자열 치환', group: 'MyBatis 매퍼', langs: ['xml'], raw: true, re: /\$\{/,
    desc: '값을 SQL 문장에 글자 그대로 끼워 넣는다.',
    role: '정렬 컬럼 · 테이블 이름처럼 ?로 넣을 수 없는 부분에 쓴다.',
    caution: '사용자 입력에 쓰면 SQL 인젝션 위험. 정해진 값 목록에서 고른 값에만 쓴다.' },
  { id: 'mb-dynamic', name: '동적 SQL <if> · <where> · <foreach>', group: 'MyBatis 매퍼', langs: ['xml'], raw: true, re: /<(if|choose|when|otherwise|where|set|trim|foreach)\b/,
    desc: '조건에 따라 SQL 일부를 붙이거나(if · choose), 목록으로 IN (…)을 만든다(foreach).',
    role: '검색 조건이 입력됐을 때만 WHERE 조건을 붙이는 검색 화면에 쓴다.',
    caution: '<where>를 쓰면 앞에 붙는 AND · OR를 자동으로 정리해 준다.' },
  { id: 'mb-resultmap', name: '<resultMap> · <sql> 재사용', group: 'MyBatis 매퍼', langs: ['xml'], raw: true, re: /<(resultMap|sql|include|association|collection)\b/,
    desc: 'resultMap은 컬럼 ↔ VO 필드 이름을 이어 주고, sql · include는 공통 SQL 조각을 재사용한다.',
    role: 'USER_ID 컬럼 → userId 필드처럼 이름이 다를 때, 조인 결과를 객체로 묶을 때 쓴다.' },
  { id: 'xml-cdata', name: 'CDATA · 특수문자', group: 'XML 기본', langs: ['xml'], raw: true, re: /<!\[CDATA\[|&lt;|&gt;|&amp;/,
    desc: 'XML에서 < 와 &는 태그 기호라서, SQL 안에 쓰려면 <![CDATA[ … ]]>로 감싸거나 &lt; · &amp;로 쓴다.',
    role: 'WHERE age < 20 같은 비교 조건을 매퍼에 쓸 때 필요하다.' },
  { id: 'spring-xml', name: 'Spring 설정 <bean> · component-scan', group: 'Spring 설정', langs: ['xml'], raw: true, re: /<bean\b|<(context|mvc|tx|aop):/,
    desc: 'XML로 Bean을 등록하고(bean), 패키지를 스캔하고(component-scan), MVC · 트랜잭션을 설정한다.',
    role: '애너테이션 이전 방식의 IoC 컨테이너 설정. web.xml · root-context.xml 등에 있다.' },
  // ---------------- SQL (.sql 파일 · MyBatis 매퍼 안의 SQL) ----------------
  { id: 'sql-select', name: 'SELECT 조회', group: 'SQL 조회', langs: ['sql', 'xml'], re: /\bselect\b/i,
    desc: 'FROM 테이블에서 원하는 컬럼을 조회한다.',
    role: '목록 · 상세 · 중복 확인(COUNT)처럼 데이터를 읽는 모든 업무.',
    caution: 'SELECT * 대신 필요한 컬럼만 적는다.' },
  { id: 'sql-where', name: 'WHERE 조건 · ORDER BY 정렬', group: 'SQL 조회', langs: ['sql', 'xml'], re: /\bwhere\b|\border\s+by\b/i,
    desc: 'WHERE는 조건에 맞는 행만 고르고, ORDER BY는 결과 순서를 정한다.',
    role: '"이 아이디의 회원", "최근 가입 순"처럼 업무 조건을 데이터 조회에 적용한다.' },
  { id: 'sql-join', name: 'JOIN 테이블 연결', group: 'SQL 조회', langs: ['sql', 'xml'], re: /\bjoin\b/i,
    desc: '두 테이블을 ON 조건(보통 키)으로 이어 한 번에 조회한다. INNER는 양쪽 모두 있는 행, LEFT는 왼쪽 전부.',
    role: '주문 + 회원 이름처럼 여러 테이블의 정보를 한 화면에 보여줄 때.' },
  { id: 'sql-group', name: 'GROUP BY · 집계 함수', group: 'SQL 조회', langs: ['sql', 'xml'], re: /\bgroup\s+by\b|\b(count|sum|avg|max|min)\s*\(/i,
    desc: 'COUNT · SUM · AVG 같은 집계를 전체나 그룹(GROUP BY)별로 계산한다.',
    role: '중복 확인(COUNT(*)), 월별 매출 합계 같은 통계.' },
  { id: 'sql-insert', name: 'INSERT 등록', group: 'SQL 변경', langs: ['sql', 'xml'], re: /\binsert\s+into\b/i,
    desc: '테이블에 새 행을 넣는다. INSERT INTO 테이블 (컬럼…) VALUES (값…)',
    role: '가입 · 주문 · 게시글 등록처럼 새 데이터를 저장한다.' },
  { id: 'sql-update', name: 'UPDATE 수정', group: 'SQL 변경', langs: ['sql', 'xml'], re: /\bupdate\s+[\w.]+\s+set\b|\bset\s+\w+\s*=/i,
    desc: 'WHERE에 맞는 행의 컬럼 값을 SET으로 바꾼다.',
    role: '회원 정보 수정, 주문 상태 변경.',
    caution: 'WHERE를 빼면 테이블의 모든 행이 바뀐다.' },
  { id: 'sql-delete', name: 'DELETE 삭제', group: 'SQL 변경', langs: ['sql', 'xml'], re: /\bdelete\s+from\b/i,
    desc: 'WHERE에 맞는 행을 지운다.',
    role: '탈퇴 · 게시글 삭제.',
    caution: 'WHERE를 빼면 전부 지워진다. 실무에서는 삭제 표시(DEL_YN)만 바꾸는 경우가 많다.' },
  { id: 'sql-create', name: 'CREATE TABLE 테이블 정의', group: 'SQL 정의', langs: ['sql'], re: /\bcreate\s+(table|index|unique\s+index|sequence|view)\b/i,
    desc: '테이블의 컬럼 · 타입 · 제약조건을 정의한다 (인덱스 · 시퀀스 · 뷰도 만든다).',
    role: '회원 · 주문처럼 업무 데이터를 담을 구조를 만든다.' },
  { id: 'sql-constraint', name: '제약조건 PRIMARY KEY · UNIQUE · NOT NULL', group: 'SQL 정의', langs: ['sql'], re: /primary\s+key|\bunique\b|not\s+null|foreign\s+key|\breferences\b|\bcheck\s*\(/i,
    desc: 'PK(행을 구분하는 키), UNIQUE(중복 금지), NOT NULL(필수), FK(다른 테이블 참조)로 잘못된 데이터를 DB가 막는다.',
    role: '중복 아이디 방지처럼 업무 규칙의 마지막 방어선.' },
  { id: 'sql-alter', name: 'ALTER · DROP 구조 변경', group: 'SQL 정의', langs: ['sql'], re: /\b(alter|drop|truncate)\s+(table|index|sequence|view)\b/i,
    desc: '테이블 구조를 바꾸거나(ALTER) 지운다(DROP · TRUNCATE).',
    role: '컬럼 추가 같은 스키마 변경.',
    caution: '되돌릴 수 없으니 운영 DB에서는 백업 후 실행한다.' },
  { id: 'sql-tx', name: 'COMMIT · ROLLBACK 트랜잭션', group: 'SQL 변경', langs: ['sql'], re: /\b(commit|rollback|start\s+transaction|begin\s+transaction)\b/i,
    desc: '여러 변경을 한 묶음으로 확정(COMMIT)하거나 모두 취소(ROLLBACK)한다.',
    role: '주문 저장 + 재고 차감처럼 함께 성공 · 실패해야 하는 작업. Spring에서는 @Transactional이 대신한다.' },
  // ---------------- 설정 파일 (YAML · properties) ----------------
  { id: 'yaml-kv', name: '키: 값 · 들여쓰기 계층', group: '설정 파일', langs: ['yaml'], re: /^\s*[\w.-]+\s*:/,
    desc: '이름: 값 으로 적고, 들여쓰기(공백)로 계층을 나타낸다. spring: → datasource: → url:',
    role: '서버 포트, DB 주소, 로그 수준 같은 실행 설정(application.yml).',
    caution: '탭은 쓸 수 없고, 들여쓰기 칸 수가 다르면 다른 계층으로 읽힌다.' },
  { id: 'yaml-list', name: '목록 - 항목', group: '설정 파일', langs: ['yaml'], re: /^\s*-\s/,
    desc: '- 로 시작하는 줄들이 하나의 목록이 된다.',
    role: '허용 주소 목록, 여러 서버 설정처럼 값이 여러 개일 때.' },
  { id: 'yaml-profile', name: '프로필 · 문서 구분 ---', group: '설정 파일', langs: ['yaml', 'props'], re: /^---|profiles?\b|on-profile/,
    desc: '개발(dev) · 운영(prod)처럼 환경마다 다른 설정을 나누고, 실행할 때 고른다.',
    role: '개발 DB와 운영 DB를 바꿔 쓰는 방법.' },
  { id: 'props-kv', name: '키=값 (점으로 계층)', group: '설정 파일', langs: ['props'], re: /^\s*[\w.-]+\s*[=:]/,
    desc: '한 줄에 하나씩 이름=값 으로 적고, 점(.)으로 계층을 나타낸다. spring.datasource.url=…',
    role: 'application.properties, 다국어 메시지 파일.' },
  { id: 'conf-placeholder', name: '환경 변수 ${…}', group: '설정 파일', langs: ['yaml', 'props'], re: /\$\{/,
    desc: '실행 환경의 값(환경 변수 · 다른 설정)으로 바꿔 넣는다. ${DB_PASSWORD:기본값}',
    role: 'DB 비밀번호 같은 비밀값을 파일에 적지 않고 서버 환경에서 넣는다.',
    caution: '비밀번호 · API 키를 설정 파일에 그대로 적어 저장소에 올리지 않는다.' },
  { id: 'conf-datasource', name: 'DB 연결 설정', group: '설정 파일', langs: ['yaml', 'props'], re: /datasource|jdbc:|\b(url|username|password)\s*[:=]/i,
    desc: 'DB 주소(jdbc:…), 계정, 드라이버를 정한다.',
    role: 'Mapper · Repository가 어느 DB에 연결할지 결정한다.' },
  { id: 'conf-comment', name: '# 주석', group: '설정 파일', langs: ['yaml', 'props'], raw: true, re: /^\s*[#!]/,
    desc: '# 뒤는 설명이고 설정으로 읽지 않는다.',
    role: '설정값의 의미 · 바꿀 때 주의할 점을 적어 둔다.' },
  // ---------------- CSS (.css · .scss · .less · HTML의 <style>) ----------------
  { id: 'css-selector', name: '선택자 태그 · .class · #id', group: 'CSS 선택 · 선언', langs: ['css'], re: /^\s*[^@{};\s][^{};]*\{/,
    desc: '어떤 요소에 스타일을 줄지 고른다. 태그(p), 클래스(.btn), 아이디(#login), 자손(.form input), 여러 개(h1, h2).',
    role: 'HTML의 class · id와 연결되는 곳. 같은 모양의 버튼 · 입력란을 한 번에 꾸민다.',
    caution: '#id · !important는 우선순위가 너무 높아 나중에 덮어쓰기 어렵다. 보통 .class 선택자를 쓴다.' },
  { id: 'css-decl', name: '속성: 값; 선언', group: 'CSS 선택 · 선언', langs: ['css'], re: /^\s*[\w-]+\s*:\s*[^;{]+;?\s*$/,
    desc: '{ } 안에 color: red; 처럼 속성과 값을 쓰고 세미콜론(;)으로 끝낸다.',
    role: '글자색 · 크기 · 여백 · 배치 같은 모든 모양이 이 선언으로 정해진다.',
    caution: '같은 속성을 여러 번 쓰면 뒤의 것(또는 우선순위가 높은 선택자)이 이긴다.' },
  { id: 'css-pseudo', name: '가상 클래스 :hover · ::before', group: 'CSS 선택 · 선언', langs: ['css'], re: /[\w)\]*&]:{1,2}(hover|focus|focus-visible|focus-within|active|disabled|checked|visited|first-child|last-child|nth-child|nth-of-type|not|has|is|where|before|after|placeholder|root)\b/,
    desc: '마우스를 올렸을 때(:hover), 입력 중(:focus), 몇 번째(:nth-child) 같은 상태 · 위치나, 요소의 앞뒤(::before · ::after)에 스타일을 준다.',
    role: '버튼 반응, 선택된 메뉴 표시, 입력 오류 강조.' },
  { id: 'css-box', name: '박스 모델 margin · padding · border · width', group: 'CSS 배치', langs: ['css'], re: /(^|[;{\s])(margin|padding|border|width|height|min-width|max-width|min-height|max-height|box-sizing|border-radius)(-[\w-]+)?\s*:/,
    desc: '모든 요소는 상자다: 내용 → padding(안쪽 여백) → border(테두리) → margin(바깥 여백).',
    role: '입력란 사이 간격, 카드 테두리, 버튼 크기.',
    caution: 'box-sizing: border-box를 쓰면 width에 padding · border가 포함되어 크기 계산이 쉽다.' },
  { id: 'css-flex', name: 'Flexbox 한 줄 배치', group: 'CSS 배치', langs: ['css'], re: /display\s*:\s*(inline-)?flex|(^|[;{\s])(flex|flex-direction|flex-wrap|flex-grow|flex-shrink|justify-content|align-items|align-self|gap|order)\s*:/,
    desc: 'display: flex인 상자 안의 요소들을 가로(또는 세로) 한 방향으로 나란히 놓고 간격 · 정렬을 정한다.',
    role: '상단 메뉴, 버튼 줄, 입력란 + 버튼처럼 한 줄 배치.',
    caution: '줄바꿈이 필요하면 flex-wrap: wrap, 넘치는 글자가 줄지 않으면 min-width: 0을 준다.' },
  { id: 'css-grid', name: 'Grid 격자 배치', group: 'CSS 배치', langs: ['css'], re: /display\s*:\s*(inline-)?grid|(^|[;{\s])grid(-[\w-]+)?\s*:/,
    desc: '행과 열로 된 격자를 만들고 요소를 칸에 배치한다. grid-template-columns: 1fr 1fr',
    role: '카드 목록, 대시보드, 좌우 2단 화면.' },
  { id: 'css-position', name: 'position 위치 · z-index 겹침', group: 'CSS 배치', langs: ['css'], re: /(^|[;{\s])(position|z-index|top|left|right|bottom|inset)\s*:/,
    desc: 'relative · absolute · fixed · sticky로 원래 흐름에서 벗어나 위치를 정한다. z-index는 겹칠 때 위에 오는 순서.',
    role: '고정 헤더(sticky), 팝업 · 말풍선(absolute · fixed).',
    caution: 'absolute는 position이 있는 가장 가까운 조상을 기준으로 한다. z-index는 같은 쌓임 맥락 안에서만 비교된다.' },
  { id: 'css-text', name: '글자 · 색 color · font · background', group: 'CSS 꾸미기', langs: ['css'], re: /(^|[;{\s])(color|background(-[\w-]+)?|font(-[\w-]+)?|line-height|letter-spacing|text-[\w-]+|white-space|opacity|box-shadow)\s*:/,
    desc: '글자색, 배경, 글꼴 · 크기 · 굵기, 줄 간격, 정렬, 그림자를 정한다.',
    role: '강조 문구, 오류 메시지 빨간색, 버튼 색처럼 화면의 인상을 정한다.',
    caution: '글자와 배경의 명도 차이가 충분해야 읽기 쉽다.' },
  { id: 'css-anim', name: '전환 · 애니메이션 transition · @keyframes', group: 'CSS 꾸미기', langs: ['css'], re: /(^|[;{\s])(transition|animation(-[\w-]+)?|transform)\s*:|@keyframes\b/,
    desc: 'transition은 값이 바뀔 때 부드럽게, @keyframes · animation은 정해진 동작을 반복한다. transform은 이동 · 회전 · 크기.',
    role: '메뉴 열림, 로딩 표시, 버튼 눌림 효과.' },
  { id: 'css-media', name: '@media 반응형', group: 'CSS 반응형 · 재사용', langs: ['css'], re: /@media\b|@container\b/,
    desc: '화면 너비 같은 조건이 맞을 때만 안의 스타일을 적용한다. @media (max-width: 900px) { … }',
    role: '휴대폰에서는 세로로 쌓고, 넓은 화면에서는 나란히 놓는 반응형 화면.' },
  { id: 'css-var', name: 'CSS 변수 --이름 · var()', group: 'CSS 반응형 · 재사용', langs: ['css'], re: /--[\w-]+\s*:|var\(\s*--/,
    desc: '값을 --이름에 담고 var(--이름)으로 꺼내 쓴다. 보통 :root에 모아 둔다.',
    role: '브랜드 색 · 간격을 한 곳에서 바꾸고, 다크 모드 같은 테마를 만든다.' },
  { id: 'css-import', name: '@import · @font-face', group: 'CSS 반응형 · 재사용', langs: ['css'], re: /@import\b|@font-face\b|@use\b|@forward\b/,
    desc: '@import는 다른 CSS 파일을 불러오고, @font-face는 웹 글꼴을 등록한다.',
    role: '공통 스타일 파일, 회사 글꼴 적용.' },
  { id: 'css-important', name: '!important', group: 'CSS 선택 · 선언', langs: ['css'], re: /!important/,
    desc: '우선순위와 관계없이 이 선언이 이기게 한다.',
    role: '외부 라이브러리 스타일을 어쩔 수 없이 덮어쓸 때.',
    caution: '남용하면 무엇이 적용되는지 알기 어렵고 또 !important로 덮어야 한다. 선택자를 구체적으로 써서 해결한다.' },
  { id: 'css-pre', name: 'SCSS · LESS 변수 · 중첩 · &', group: 'CSS 반응형 · 재사용', langs: ['css'], re: /^\s*[$@][\w-]+\s*:|&[:.\w-]|@mixin\b|@include\b|@extend\b/,
    desc: 'CSS 전처리기 문법: $변수(LESS는 @변수), 선택자 안에 선택자 중첩, &(부모 선택자), @mixin · @include(묶음 재사용).',
    role: '반복되는 색 · 크기 · 스타일 묶음을 줄여 큰 화면의 CSS를 관리한다.',
    caution: '브라우저는 직접 읽지 못해 빌드할 때 CSS로 바뀐다. 중첩을 깊게 하면 선택자가 너무 구체적이 된다.' },
  // ---------------- JSON ----------------
  { id: 'json-obj', name: '객체 { "키": 값 }', group: 'JSON', langs: ['json'], raw: true, re: /"[^"]*"\s*:/,
    desc: '큰따옴표로 감싼 이름과 값을 묶은 것. 값으로 또 다른 객체 · 배열을 넣을 수 있다.',
    role: 'API 요청 · 응답 본문, package.json · tsconfig.json 같은 설정.',
    caution: '마지막 항목 뒤에 쉼표를 쓰면 안 되고, 주석을 쓸 수 없다.' },
  { id: 'json-arr', name: '배열 [ … ]', group: 'JSON', langs: ['json'], raw: true, re: /\[/,
    desc: '값을 순서대로 늘어놓은 목록.',
    role: '회원 목록 응답, 여러 개의 설정값.' },
  { id: 'json-value', name: '값 종류 문자열 · 숫자 · true/false · null', group: 'JSON', langs: ['json'], raw: true, re: /:\s*(true|false|null|-?\d)/,
    desc: '값은 문자열("…"), 숫자, true/false, null, 객체, 배열 중 하나다.',
    role: '서버가 보낸 값의 타입이 화면 코드의 기대와 맞는지 확인할 때 본다.' },
  { id: 'json-pkg', name: 'package.json 의존성 · 스크립트', group: 'JSON', langs: ['json'], raw: true, re: /"(dependencies|devDependencies|peerDependencies|scripts)"\s*:/,
    desc: 'dependencies는 이 프로젝트가 쓰는 라이브러리와 버전, scripts는 npm run으로 실행하는 명령이다.',
    role: '프로젝트가 어떤 기술(React · Express …)로 만들어졌는지 한눈에 알 수 있다.' },
]

// Python: 같은 개념의 항목에는 Python 이름 · 설명 · 찾는 규칙을 덧붙이고, Python에만 있는 항목은 뒤에 더한다 (syntaxCatalogPy.ts)
for (const doc of SYNTAX) {
  const py = PY_SHARED[doc.id]
  if (!py) continue
  const { re, ...text } = py
  doc.langs = [...doc.langs, 'py']
  doc.reBy = { ...doc.reBy, py: re }
  doc.by = { ...doc.by, py: text }
}
SYNTAX.push(...PY_ONLY.map((d) => ({ ...d, langs: ['py' as SynLang] })))

/** 흐름도 노드 종류 → 문법 항목 */
export const KIND_DOC: Partial<Record<SyntaxKind, string>> = {
  if: 'if', switch: 'switch', for: 'for', foreach: 'foreach', while: 'while', do: 'while',
  try: 'try', catch: 'try', finally: 'try', throw: 'throw', return: 'return', break: 'break', continue: 'break', start: 'method', end: 'return',
  iterate: 'stream', callback: 'lambda', define: 'method',
}

/** 파일 → 문법 목록의 문서 종류 */
export function synLangOf(f: SourceFile): SynLang | null {
  const ext = f.path.split('.').pop()?.toLowerCase() ?? ''
  if (f.language === 'java') return 'java'
  if (f.language === 'python') return 'py'
  if (f.language === 'javascript' || f.language === 'typescript') return 'js'
  if (ext === 'jsp' || ext === 'jspf') return 'jsp'
  if (ext === 'html' || ext === 'htm') return 'html'
  if (ext === 'xml') return 'xml'
  if (ext === 'sql') return 'sql'
  if (ext === 'yml' || ext === 'yaml') return 'yaml'
  if (ext === 'properties') return 'props'
  if (ext === 'json') return 'json'
  if (ext === 'css' || ext === 'scss' || ext === 'less') return 'css'
  return null
}

/** 문서 종류 이름 (빈 목록 안내 · 제목용) */
export const SYN_LANG_LABEL: Record<SynLang, string> = {
  java: 'Java', js: 'JavaScript · TypeScript', py: 'Python', html: 'HTML', jsp: 'JSP', css: 'CSS', xml: 'XML', sql: 'SQL', yaml: 'YAML 설정', props: 'properties 설정', json: 'JSON',
}

/** 줄 · 칸 위치를 유지한 채 글자를 공백으로 */
const blank = (t: string) => t.replace(/[^\n]/g, ' ')

/** HTML/JSP: <script> 본문(JS) · <style> 본문(CSS) · 그 밖(마크업)을 나눈 줄들 */
function splitScript(lines: string[]): { js: string[]; css: string[]; markup: string[] } {
  const src = lines.join('\n')
  let js = blank(src)
  let css = blank(src)
  let markup = src
  for (const m of src.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    const from = m.index + m[0].indexOf('>') + 1
    css = css.slice(0, from) + m[1] + css.slice(from + m[1].length)
    markup = markup.slice(0, from) + blank(m[1]) + markup.slice(from + m[1].length)
  }
  for (const m of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1]
    if (type && !/^(text\/javascript|application\/javascript|module|text\/babel)$/i.test(type)) continue
    const from = m.index + m[0].indexOf('>') + 1
    js = js.slice(0, from) + m[2] + js.slice(from + m[2].length)
    markup = markup.slice(0, from) + blank(m[2]) + markup.slice(from + m[2].length)
  }
  // 마크업의 <!-- 주석 -->은 지운다
  markup = markup.replace(/<!--[\s\S]*?-->/g, blank)
  return { js: js.split('\n'), css: css.split('\n'), markup: markup.split('\n') }
}

/** 언어에 맞는 이름 · 설명을 입힌 항목 */
const forLang = (doc: SyntaxDoc, lang: SynLang): SyntaxDoc => (doc.by?.[lang] ? { ...doc, ...doc.by[lang] } : doc)

const usageCache = new WeakMap<string[], { doc: SyntaxDoc; lines: number[] }[]>()

/** 파일 안에서 각 문법 항목이 쓰인 줄. 문서 종류(Java · JS · HTML · JSP · XML · SQL · 설정 · JSON)에 맞는 항목만 */
export function syntaxUsage(file: SourceFile): { doc: SyntaxDoc; lines: number[] }[] {
  const hit = usageCache.get(file.lines)
  if (hit) return hit
  const lang = synLangOf(file)
  const out: { doc: SyntaxDoc; lines: number[] }[] = []
  if (!lang) { usageCache.set(file.lines, out); return out }
  const isJsx = /\.(jsx|tsx)$/i.test(file.path)
  const isTs = /\.tsx?$/i.test(file.path)

  // 문서 종류별로 "어느 항목 묶음을 어느 글(줄들)에서 찾을지"
  type Region = { lang: SynLang; bare: string[]; code: string[]; raw: string[] }
  const regions: Region[] = []
  const codeRegion = (l: SynLang, lines: string[], js: boolean): Region => {
    const m = mask(lines, { backtick: js, python: l === 'py' })
    return { lang: l, bare: m.bare, code: m.code, raw: lines }
  }
  // CSS: /* */ 주석(SCSS · LESS는 // 주석도)을 지운다. url(http://…)의 //는 남긴다
  const cssRegion = (lines: string[]): Region => {
    const t = lines.join('\n').replace(/\/\*[\s\S]*?\*\//g, blank).split('\n').map((l) => l.replace(/(^|[^:])\/\/.*$/, (x) => blank(x)))
    return { lang: 'css', bare: t, code: t, raw: t }
  }
  if (lang === 'java' || lang === 'js' || lang === 'py') regions.push(codeRegion(lang, file.lines, lang === 'js'))
  else if (lang === 'css') regions.push(cssRegion(file.lines))
  else if (lang === 'html' || lang === 'jsp') {
    const { js, css, markup } = splitScript(file.lines)
    regions.push({ lang, bare: markup, code: markup, raw: markup })
    regions.push(codeRegion('js', js, true))
    regions.push(cssRegion(css))
  } else if (lang === 'xml') {
    const noComment = file.lines.join('\n').replace(/<!--[\s\S]*?-->/g, blank).split('\n')
    regions.push({ lang: 'xml', bare: noComment, code: noComment, raw: noComment })
  } else if (lang === 'sql') {
    const noComment = file.lines.join('\n').replace(/\/\*[\s\S]*?\*\//g, blank).split('\n').map((l) => l.replace(/--.*$/, (x) => blank(x)))
    regions.push({ lang: 'sql', bare: noComment, code: noComment, raw: file.lines })
  } else {
    const noComment = lang === 'json' ? file.lines : file.lines.map((l) => l.replace(/^\s*[#!].*$/, (x) => blank(x)))
    regions.push({ lang, bare: noComment, code: noComment, raw: file.lines })
  }
  // MyBatis 매퍼 안의 SQL: 태그를 지우고 SQL 항목으로도 찾는다
  const sqlInXml = lang === 'xml' && /<mapper[\s>]/.test(file.content)
    ? regions[0].bare.join('\n').replace(/<[^>]*>/g, blank).split('\n') : null

  const byId = new Map<string, { doc: SyntaxDoc; lines: Set<number> }>()
  for (const doc of SYNTAX) {
    if (!doc.re) continue
    if ((doc.id === 'jsx' || doc.id === 'hook') && !isJsx) continue
    if (doc.id === 'types' && !isTs && lang !== 'py') continue // 타입 표기: TS · Python(타입 힌트)
    for (const r of regions) {
      if (!doc.langs.includes(r.lang)) continue
      // SQL 항목은 .sql 파일 또는 매퍼 XML의 SQL 부분에서만
      const isSql = doc.id.startsWith('sql-')
      if (isSql && r.lang === 'xml' && !sqlInXml) continue
      const src = isSql && r.lang === 'xml' ? sqlInXml! : doc.raw ? r.raw : doc.id === 'template' ? r.code : r.bare
      src.forEach((l, i) => {
        if (!(doc.reBy?.[r.lang] ?? doc.re!).test(l)) return
        const e = byId.get(doc.id) ?? { doc: forLang(doc, r.lang), lines: new Set<number>() }
        e.lines.add(i + 1)
        byId.set(doc.id, e)
      })
    }
  }
  // HTML · JSP는 화면 구조(마크업) 항목을 먼저, 그다음 <style>의 CSS, <script>의 JS 항목
  const rank = (d: SyntaxDoc) => (d.langs.includes(lang) ? 0 : d.langs.includes('css') ? 1 : 2)
  const order = lang === 'html' || lang === 'jsp' ? [...SYNTAX].sort((x, y) => rank(x) - rank(y)) : SYNTAX
  for (const doc of order) {
    const e = byId.get(doc.id)
    if (e) out.push({ doc: e.doc, lines: [...e.lines].sort((a, b) => a - b) })
  }
  usageCache.set(file.lines, out)
  return out
}

/** 한 줄에서 쓰인 문법 항목 */
export function syntaxAt(file: SourceFile, line: number): SyntaxDoc[] {
  return syntaxUsage(file).filter((u) => u.lines.includes(line)).map((u) => u.doc)
}

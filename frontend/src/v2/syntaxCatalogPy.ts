// 문법 설명 목록의 Python 판.
//  - PY_SHARED: Java · JS와 같은 개념(if · for · try …)의 Python 이름 · 설명 · 찾는 규칙 → 같은 항목에 덧붙인다
//    (그래서 흐름도의 조건 상자를 고르면 다른 언어와 똑같이 'if' 항목이 펼쳐진다)
//  - PY_ONLY: Python에만 있는 문법 (self · with · 들여쓰기 블록 …)
// 찾는 규칙(re)은 문자열 · 주석을 지운 줄(bare)에 적용한다. f-문자열만 문자열이 남은 줄(code)에서 찾는다.
import type { SyntaxDoc } from './syntaxCatalog.ts'

type PyText = Partial<Pick<SyntaxDoc, 'name' | 'desc' | 'role' | 'caution' | 'example'>> & { re: RegExp }

export const PY_SHARED: Record<string, PyText> = {
  if: {
    re: /^\s*(if|elif)\b.*:|^\s*else\s*:/,
    name: 'if / elif / else 조건문',
    desc: '조건이 참이면 if 아래 블록을, 아니면 elif(다음 조건) · else 블록을 실행한다. 블록은 { } 대신 콜론(:)과 들여쓰기로 나눈다.',
    caution: 'Python에는 else if 대신 elif를 쓴다. 0 · 빈 문자열 "" · 빈 목록 [] · None 은 모두 거짓으로 본다.',
    example: 'if amount <= 0:\n    raise ValueError("잘못된 금액")\nelif amount > 100:\n    discount = 10\nelse:\n    discount = 0',
  },
  switch: {
    re: /^\s*match\s+.+:\s*$|^\s*case\s+.+:/,
    name: 'match / case (Python 3.10+)',
    desc: '값 하나를 여러 case 모양과 차례로 비교해, 처음 맞는 case 블록만 실행한다. case _: 는 "나머지 전부"다.',
    caution: 'switch와 달리 다음 case로 이어서 실행되지 않는다(break 필요 없음). Python 3.10 미만에서는 쓸 수 없다.',
    example: 'match status:\n    case "PAID":\n        ship()\n    case _:\n        wait()',
  },
  ternary: {
    re: /\S\s+if\s+.+\s+else\s+\S/,
    name: '조건 표현식 a if 조건 else b',
    desc: '조건이 참이면 a, 거짓이면 b를 값으로 돌려주는 한 줄 식. (다른 언어의 조건 ? a : b)',
    caution: '[x for x in xs if 조건] 처럼 목록 만들기 안의 if 는 "걸러내기"라서 다르다.',
    example: 'label = "성인" if age >= 19 else "미성년"',
  },
  logical: {
    re: /\b(and|or|not)\b/,
    name: '논리 연산자 and · or · not',
    desc: 'and는 둘 다 참, or는 하나라도 참일 때 참. not은 참 · 거짓을 뒤집는다. 왼쪽만으로 결과가 정해지면 오른쪽은 계산하지 않는다.',
    caution: 'a or b 는 True/False가 아니라 a나 b 값 자체를 돌려준다 (name = given or "손님" 처럼 기본값에 쓴다).',
  },
  foreach: {
    re: /^\s*(async\s+)?for\s+.+\s+in\s+.+:/,
    name: 'for … in 반복',
    desc: '목록 · 문자열 · 딕셔너리 등에서 항목을 하나씩 꺼내 반복한다. 횟수 반복은 for i in range(10):, 번호가 필요하면 for i, x in enumerate(xs):',
    caution: '딕셔너리를 그냥 돌면 키만 나온다. 키와 값을 함께 쓰려면 for k, v in d.items(): 를 쓴다. 반복 중에 그 목록에서 지우지 않는다.',
    example: 'for item in cart:\n    total += item.price',
  },
  while: {
    re: /^\s*while\b.*:/,
    name: 'while 반복',
    desc: '조건이 참인 동안 블록을 반복한다. (Python에는 do-while이 없다)',
    caution: '조건이 언젠가 거짓이 되도록 변수를 바꾸지 않으면 무한 반복이 된다.',
  },
  break: {
    re: /^\s*(break|continue)\b/,
  },
  stream: {
    re: /[[({][^[\](){}]*\S\s+for\s+.+\s+in\s+|\b(map|filter|sorted|sum|any|all|zip|enumerate)\s*\(/,
    name: '목록 만들기 [x for x in xs] · map · filter',
    desc: '[식 for 항목 in 목록 if 조건] 한 줄로 새 목록을 만든다(리스트 컴프리헨션). { } 로 쓰면 딕셔너리 · 집합, ( ) 로 쓰면 하나씩 계산하는 생성기. sum · any · sorted 같은 내장 함수와 함께 쓴다.',
    caution: '너무 길어지면 for 문으로 풀어 쓰는 편이 읽기 쉽다.',
    example: 'emails = [u.email for u in users if u.active]',
  },
  try: {
    re: /^\s*(try|finally)\s*:|^\s*except\b/,
    name: 'try / except / finally',
    desc: 'try 블록에서 예외가 나면 그 종류에 맞는 except 블록으로 이동한다. finally는 예외 여부와 관계없이 항상 실행된다. (try … else: 는 예외가 없을 때만 실행)',
    caution: 'except: 나 except Exception: 으로 모두 잡고 아무것도 안 하면 오류가 숨는다. except ValueError as e: 처럼 처리할 수 있는 종류만 잡는다.',
    example: 'try:\n    user = repo.save(data)\nexcept ValueError as e:\n    raise HTTPException(409, str(e))',
  },
  throw: {
    re: /^\s*raise\b/,
    name: 'raise 예외 발생',
    desc: '예외를 일으켜 현재 처리를 멈추고, 가장 가까운 except(없으면 호출한 쪽)로 알린다.',
    caution: 'raise X from e 로 원래 오류(e)를 함께 남기면 원인을 찾기 쉽다. FastAPI에서는 raise HTTPException(404, …)이 곧 오류 응답이 된다.',
  },
  return: {
    re: /\breturn\b/,
    caution: 'return이 없거나 return만 쓰면 None을 돌려준다. return a, b 처럼 여러 값을 쉼표로 돌려주면 튜플이 된다.',
  },
  method: {
    re: /^\s*(async\s+)?def\s+\w+/,
    name: 'def 함수 · 메서드 정의',
    desc: 'def 이름(매개변수): 아래에 들여 쓴 줄들이 본문이다. 클래스 안의 def(메서드)는 첫 매개변수로 객체 자신(self)을 받는다.',
    role: '하나의 업무 동작(가입, 조회, 계산)을 이름 붙여 재사용한다. FastAPI는 데코레이터가 붙은 def를 요청 처리 함수로 쓴다.',
    caution: '기본값에 [] · {} 같은 바뀌는 값을 쓰면 호출마다 같은 목록을 함께 쓴다 (def f(items=None): 로 쓰고 안에서 만든다).',
    example: 'def total(items: list[Item]) -> int:\n    return sum(i.price for i in items)',
  },
  lambda: {
    re: /\blambda\b/,
    name: 'lambda 이름 없는 함수',
    desc: 'lambda 매개변수: 식 으로 식 하나짜리 함수를 만든다. 식의 값을 바로 돌려준다.',
    role: 'sorted(users, key=lambda u: u.age) 처럼 짧은 동작을 넘길 때 쓴다.',
    caution: '본문에 문장(if 블록 · 대입)을 쓸 수 없다. 길어지면 def로 만든다.',
  },
  class: {
    re: /^\s*class\s+\w+/,
    desc: '데이터(속성)와 동작(메서드)을 묶은 설계도. 클래스이름(…) 으로 부르면 객체가 만들어지고 __init__ 이 먼저 실행된다.',
    role: '서비스 · 저장소(Repository) · 데이터 모양(Pydantic BaseModel, SQLAlchemy 모델)을 역할별로 나누는 단위가 된다.',
  },
  extends: {
    re: /^\s*class\s+\w+\s*\(\s*[A-Za-z_]/,
    name: '상속 class 자식(부모)',
    desc: 'class 자식(부모): 처럼 괄호 안에 부모 클래스를 적으면 부모의 속성 · 메서드를 물려받는다. 부모 것을 부를 때는 super().메서드()',
    role: 'class UserCreate(BaseModel): 처럼 프레임워크의 기반 클래스를 물려받아 기능(검사 · 변환 · DB 연결)을 얻는다.',
  },
  new: {
    re: /^(?!\s*(class|def|async\s+def)\b).*(?<![\w.])[A-Z]\w*\(/, // class X(Base): 의 괄호는 상속이라 뺀다
    name: '객체 만들기 클래스이름()',
    desc: 'Python에는 new가 없다. 클래스이름(값…) 처럼 함수처럼 부르면 새 객체가 만들어진다.',
    role: '모델 · 예외(HTTPException(404)) · 서비스 객체를 만든다.',
    caution: '대문자로 시작하는 이름을 부르는 줄을 찾아 보여준다 (대부분 클래스지만 아닐 수도 있다).',
  },
  annotation: {
    re: /^\s*@[\w.]+/,
    name: '데코레이터 @',
    desc: '함수 · 클래스 바로 위에 @이름 을 붙이면, 그 함수를 감싸 기능을 더한다(함수를 받아 새 함수를 돌려주는 함수).',
    role: '@router.post("/users") 로 요청 주소에 연결하고, @property · @staticmethod · @dataclass 로 동작을 바꾼다.',
  },
  types: {
    re: /\bdef\s+\w+\s*\(.*\w\s*:\s*[\w[]|\)\s*->\s*\S|^\s*\w+\s*:\s*[\w[\]|. ]+\s*(=|$)/,
    name: '타입 힌트 x: int · -> str',
    desc: '변수 · 매개변수 · 반환값에 기대하는 타입을 적는다. 실행에는 영향이 없고 편집기 · 검사 도구가 읽는다.',
    role: 'FastAPI · Pydantic은 이 타입 힌트를 읽어 요청 값을 검사하고 변환한다 (def create(body: UserCreate)).',
    caution: 'Python 자체는 타입이 틀려도 실행을 막지 않는다 (Pydantic 같은 도구가 검사할 때만 오류).',
  },
  async: {
    re: /\basync\s+(def|for|with)\b|\bawait\b/,
    name: 'async / await',
    desc: 'async def 함수는 바로 실행되지 않고, await 로 기다릴 때 실행된다. 기다리는 동안 서버는 다른 요청을 처리할 수 있다.',
    caution: 'async 함수 안에서 오래 걸리는 일반 함수(파일 · DB를 막는 호출)를 부르면 서버 전체가 멈춘다.',
  },
  destructuring: {
    re: /^\s*\(?\s*\w+\s*,\s*\w+(\s*,\s*\w+)*\s*\)?\s*=(?!=)/,
    name: '여러 값 한 번에 담기 a, b = …',
    desc: '튜플 · 목록의 값을 순서대로 여러 이름에 나눠 담는다 (언패킹). a, b = b, a 로 값 바꾸기도 한다.',
    caution: '왼쪽 이름 수와 오른쪽 값 수가 다르면 오류가 난다. 나머지는 *rest 로 받는다.',
  },
  spread: {
    re: /\*\*\w|(?<![\w)\]*\s])\*\w|[(,]\s*\*\w/,
    name: '*args · **kwargs 펼치기',
    desc: '*목록 은 값들을 하나씩 펼쳐 넘기고, **딕셔너리 는 키=값 들로 펼쳐 넘긴다. def f(*args, **kwargs): 로 받으면 남는 값을 모두 받는다.',
    example: 'User(**data)   # {"name": "a"} → User(name="a")',
  },
  template: {
    re: /(?<![\w])[fF][rR]?["']|(?<![\w])[rR][fF]["']/,
    name: 'f-문자열 f"{값}"',
    desc: '따옴표 앞에 f를 붙이면 { } 안의 식 값이 문자열에 들어간다.',
    example: 'msg = f"{user.name}님, 주문 {count}건"',
  },
}

/** Python에만 있는 문법 */
export const PY_ONLY: Omit<SyntaxDoc, 'langs'>[] = [
  { id: 'py-block', name: '들여쓰기 블록과 콜론 :', group: '조건 · 분기', re: /^\s*(if|elif|else|for|while|try|except|finally|with|def|class|async|match|case)\b.*:\s*$/,
    desc: 'Python은 { } 대신 "머리줄 끝의 콜론(:) + 다음 줄부터 한 단계 더 들여쓰기"로 블록을 만든다. 들여쓰기가 원래대로 돌아오면 블록이 끝난다.',
    role: '흐름도의 상자 안 · 밖이 들여쓰기로 정해진다. 들여쓰기만 보면 어느 줄이 어느 if · for 안에 있는지 알 수 있다.',
    caution: '스페이스 4칸이 관례다. 탭과 스페이스를 섞으면 오류가 난다.' },
  { id: 'py-import', name: 'import · from … import', group: '함수 · 반환', re: /^\s*(from\s+\S+\s+)?import\b/,
    desc: 'import 모듈 은 모듈 통째로, from 모듈 import 이름 은 그 안의 이름만 가져온다. from . import x 의 점(.)은 "같은 폴더"다.',
    role: '다른 파일의 함수 · 클래스를 가져와 쓴다. 이름을 Ctrl+클릭하면 가져온 파일로 이동한다.',
    caution: 'from x import * 는 어떤 이름이 들어왔는지 알기 어려워 피한다.' },
  { id: 'py-self', name: 'self — 객체 자신', group: '객체 · 타입', re: /\bself\b/,
    desc: '메서드의 첫 매개변수로 객체 자신을 받는다. self.repo 처럼 객체에 담아 둔 값을 꺼내거나 넣는다. 부를 때는 obj.save(data) 처럼 self를 넘기지 않는다.',
    role: '__init__ 에서 self.repo = Repo() 로 담아 둔 값을 다른 메서드에서 self.repo 로 꺼내 쓴다.',
    caution: 'self. 를 빼먹으면 지역 변수가 되어 다른 메서드에서 보이지 않는다.' },
  { id: 'py-init', name: '__init__ 생성자', group: '객체 · 타입', re: /\bdef\s+__init__\s*\(/,
    desc: '클래스이름(…) 으로 객체를 만들 때 자동으로 실행되는 메서드. 객체가 처음 가질 값을 self.이름 = 값 으로 넣는다.',
    role: '서비스가 쓸 저장소 · 설정을 준비한다.' },
  { id: 'py-with', name: 'with … as (자동 정리)', group: '예외', re: /^\s*(async\s+)?with\b/,
    desc: 'with 열기() as 이름: 블록이 끝나면(오류가 나도) 자동으로 닫기 · 정리를 한다.',
    role: '파일 열기, DB 세션 · 트랜잭션, 잠금처럼 "쓰고 나면 꼭 닫아야 하는 것"에 쓴다.',
    example: 'with open(path, encoding="utf-8") as f:\n    text = f.read()' },
  { id: 'py-collections', name: '리스트 [ ] · 딕셔너리 { } · 튜플 ( )', group: '표현식', re: /(=|return|:)\s*[[{]\s*($|[^\s])|\.(append|extend|items|keys|values|get|pop)\(/,
    desc: '리스트 [1, 2] 는 순서 있는 목록, 딕셔너리 {"이름": 값} 은 키로 찾는 묶음, 튜플 (1, 2) 은 바꿀 수 없는 목록이다.',
    role: '여러 데이터를 담아 넘기고, 서버 응답(JSON)으로 돌려준다. 딕셔너리는 그대로 JSON 객체가 된다.',
    caution: 'd["키"] 는 키가 없으면 오류(KeyError), d.get("키") 는 None을 돌려준다.' },
  { id: 'py-none', name: 'None · is None', group: '표현식', re: /\bNone\b/,
    desc: '"값이 없음"을 뜻하는 값 (다른 언어의 null). 비교는 == 대신 is None · is not None 으로 한다.',
    role: '찾는 데이터가 없을 때 돌려주고, 호출한 쪽은 if user is None: 으로 확인한다.' },
  { id: 'py-yield', name: 'yield 생성기', group: '함수 · 반환', re: /\byield\b/,
    desc: 'return 대신 yield를 쓰면 값을 하나씩 내주고 멈췄다가, 다음 값을 달라고 할 때 이어서 실행한다(생성기).',
    role: 'FastAPI의 Depends(get_db)처럼 "준비 → yield로 빌려줌 → 끝나면 정리" 순서를 표현한다.' },
  { id: 'py-main', name: 'if __name__ == "__main__":', group: '함수 · 반환', re: /\bif\s+__name__\s*==/,
    desc: '이 파일을 직접 실행했을 때만 아래 블록을 실행한다. 다른 파일이 import 할 때는 실행되지 않는다.',
    role: '스크립트 실행 · 간단한 테스트 코드를 넣는 자리다.' },
  { id: 'py-dataclass', name: '데이터 모양 클래스 (BaseModel · @dataclass)', group: '객체 · 타입', re: /^\s*class\s+\w+\s*\(\s*(BaseModel|\w*Base|\w*Model)\s*\)|^\s*@(dataclasses\.)?dataclass\b/,
    desc: '속성 이름: 타입 만 적으면 생성자 · 비교 · 출력이 자동으로 만들어지는 클래스. Pydantic BaseModel은 값 검사 · JSON 변환까지 해 준다.',
    role: 'FastAPI 요청 본문 · 응답의 모양(UserCreate 등)과 DB 테이블 모델을 정한다.' },
]

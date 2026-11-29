// 이전판(v1) 학습 콘텐츠: 문법 주제 하나 + 예제 코드 + 비즈니스 흐름도 + 매핑 + 설명 + 실행 시각화
import type { FlowEdgeSpec, FlowNodeSpec } from '../common/FlowCanvas.tsx'

export type InputValue = number | boolean | string
export interface SimInput { name: string; label: string; type: 'number' | 'boolean' | 'text'; default: InputValue }
export interface SimStep {
  file?: string
  line: number
  nodeId?: string
  vars: Record<string, string>
  note: string
  cond?: { expr: string; result: boolean }
}
export interface V1File { name: string; language: string; code: (v: Record<string, InputValue>) => string }
/** 앵커 기반 코드 위치: start 텍스트 줄 ~ end 텍스트 줄 */
export interface Anchor { file: string; start: string; end?: string }
export interface V1Explanation extends Anchor {
  title: string
  syntax: string
  role: string
  reason?: string
  result?: string
  alternative?: string
  caution?: string
}
export interface V1Content {
  id: string
  language: 'JavaScript' | 'Java'
  category: string
  title: string
  difficulty: '입문' | '초급' | '중급'
  requirement: string[]
  files: V1File[]
  nodes: FlowNodeSpec[]
  edges: FlowEdgeSpec[]
  mappings: Record<string, Anchor[]>
  explanations: V1Explanation[]
  inputs: SimInput[]
  /** L(file, text)로 현재 코드의 라인 번호를 얻어 실행 단계를 만든다 */
  simulate: (v: Record<string, InputValue>, L: (text: string, file?: string) => number) => { steps: SimStep[]; output: string }
}

const won = (n: number) => `${n.toLocaleString()}원`

// ---------------------------------------------------------------------------
// 1. JavaScript · 조건문 · 배송비 계산
// ---------------------------------------------------------------------------
const shippingCode = (v: Record<string, InputValue>) => `// 배송비 계산 모듈
function calculateShippingFee(orderAmount, isMember) {
  const FREE_SHIPPING_LIMIT = 50000;
  const BASE_FEE = 3000;

  if (orderAmount <= 0) {
    throw new Error('주문 금액이 올바르지 않습니다.');
  }

  if (isMember || orderAmount >= FREE_SHIPPING_LIMIT) {
    return 0;
  }

  return BASE_FEE;
}

// 주문 화면에서 배송비를 계산해 안내한다
try {
  const fee = calculateShippingFee(${v.orderAmount}, ${v.isMember});
  console.log(\`배송비: \${fee}원\`);
} catch (e) {
  console.log(\`오류: \${e.message}\`);
}
`

const shipping: V1Content = {
  id: 'js-if-shipping',
  language: 'JavaScript',
  category: '조건문',
  title: '배송비 계산 (if / 논리 연산자)',
  difficulty: '입문',
  requirement: [
    '주문 금액이 0원 이하면 잘못된 주문으로 처리한다.',
    '회원이거나 주문 금액이 50,000원 이상이면 무료 배송이다.',
    '그 외에는 기본 배송비 3,000원을 부과한다.',
  ],
  files: [{ name: 'shipping.js', language: 'javascript', code: shippingCode }],
  nodes: [
    { id: 's', type: 'START', label: '배송비 계산 요청', x: 0, y: 0 },
    { id: 'p1', type: 'PROCESS', label: '배송 정책 기준값 준비', sub: '무료 기준 50,000 · 기본 3,000', x: 0, y: 90 },
    { id: 'c1', type: 'CONDITION', label: '주문 금액이 0원 이하인가?', x: 0, y: 190 },
    { id: 'x1', type: 'EXCEPTION', label: '잘못된 주문 처리', sub: 'throw Error', x: -260, y: 290 },
    { id: 'c2', type: 'CONDITION', label: '회원이거나 5만원 이상인가?', x: 60, y: 290 },
    { id: 'p2', type: 'PROCESS', label: '무료 배송 (0원)', x: -80, y: 400 },
    { id: 'p3', type: 'PROCESS', label: '기본 배송비 (3,000원)', x: 200, y: 400 },
    { id: 'o', type: 'FUNCTION', label: '배송비 / 오류 안내', sub: 'console.log', x: 0, y: 510 },
    { id: 'e', type: 'END', label: '업무 종료', x: 0, y: 600 },
  ],
  edges: [
    { id: 'e1', source: 's', target: 'p1' },
    { id: 'e2', source: 'p1', target: 'c1' },
    { id: 'e3', source: 'c1', target: 'x1', label: 'TRUE', kind: 'true' },
    { id: 'e4', source: 'c1', target: 'c2', label: 'FALSE', kind: 'false' },
    { id: 'e5', source: 'c2', target: 'p2', label: 'TRUE', kind: 'true' },
    { id: 'e6', source: 'c2', target: 'p3', label: 'FALSE', kind: 'false' },
    { id: 'e7', source: 'p2', target: 'o' },
    { id: 'e8', source: 'p3', target: 'o' },
    { id: 'e9', source: 'x1', target: 'o', kind: 'error' },
    { id: 'e10', source: 'o', target: 'e' },
  ],
  mappings: {
    s: [{ file: 'shipping.js', start: 'function calculateShippingFee' }, { file: 'shipping.js', start: 'const fee = calculateShippingFee' }],
    p1: [{ file: 'shipping.js', start: 'const FREE_SHIPPING_LIMIT', end: 'const BASE_FEE' }],
    c1: [{ file: 'shipping.js', start: 'if (orderAmount <= 0)', end: '}' }],
    x1: [{ file: 'shipping.js', start: 'throw new Error' }, { file: 'shipping.js', start: '} catch (e)', end: 'console.log(`오류' }],
    c2: [{ file: 'shipping.js', start: 'if (isMember ||', end: '}' }],
    p2: [{ file: 'shipping.js', start: 'return 0;' }],
    p3: [{ file: 'shipping.js', start: 'return BASE_FEE;' }],
    o: [{ file: 'shipping.js', start: 'console.log(`배송비' }, { file: 'shipping.js', start: 'console.log(`오류' }],
  },
  explanations: [
    {
      file: 'shipping.js', start: 'function calculateShippingFee', title: '함수 선언',
      syntax: 'function 이름(매개변수1, 매개변수2) { ... } — 입력(매개변수)을 받아 결과(return)를 돌려주는 코드 묶음',
      role: '"배송비 계산"이라는 하나의 업무 규칙을 이름 붙은 단위로 묶는다.',
      reason: '주문 화면, 장바구니, 결제 화면 등 여러 곳에서 같은 규칙을 재사용하기 위해서다.',
      result: '배송비(숫자)를 반환하거나, 잘못된 주문이면 예외를 던진다.',
      alternative: 'const calculateShippingFee = (orderAmount, isMember) => { ... } (화살표 함수)',
      caution: '매개변수가 많아지면 순서를 헷갈리기 쉽다. { orderAmount, isMember } 처럼 객체로 받는 방법도 고려한다.',
    },
    {
      file: 'shipping.js', start: 'const FREE_SHIPPING_LIMIT', end: 'const BASE_FEE', title: '상수 선언 (const)',
      syntax: 'const 이름 = 값; — 다시 대입할 수 없는 변수',
      role: '무료 배송 기준 금액과 기본 배송비라는 "업무 정책 값"을 이름으로 표현한다.',
      reason: '코드 곳곳에 50000, 3000 같은 숫자(매직 넘버)가 흩어지면 정책이 바뀔 때 놓치기 쉽다.',
      caution: '실무에서는 정책 값을 설정 파일이나 DB에서 관리하는 경우가 많다.',
    },
    {
      file: 'shipping.js', start: 'if (orderAmount <= 0)', end: '}', title: '조건문 (if) + 비교 연산자',
      syntax: 'if (조건식) { ... } — 조건식이 true일 때만 블록을 실행. <= 는 "작거나 같다"',
      role: '잘못된 주문을 가장 먼저 걸러내는 입력 검증 단계다.',
      reason: '비정상 상황을 먼저 처리하고 빠져나가면(가드 절) 아래쪽 정상 로직의 들여쓰기와 분기가 줄어든다.',
      result: 'true → 예외 발생 / false → 다음 조건 판단으로 진행',
    },
    {
      file: 'shipping.js', start: 'throw new Error', title: '예외 발생 (throw)',
      syntax: 'throw new Error(메시지) — 실행을 중단하고 호출한 쪽으로 오류를 전달',
      role: '업무상 허용되지 않는 주문이라는 사실을 호출한 화면에 알린다.',
      result: '함수가 즉시 종료되고, 호출한 쪽의 catch 블록이 실행된다.',
      caution: '사용자에게 보여줄 문구와 개발자 로그용 정보를 구분하는 것이 좋다.',
    },
    {
      file: 'shipping.js', start: 'if (isMember ||', end: '}', title: '논리 OR 연산자 (||)',
      syntax: 'A || B — A와 B 중 하나라도 true면 true',
      role: '무료 배송 정책 두 가지(회원, 5만원 이상) 중 하나만 만족해도 무료로 처리한다.',
      reason: '여러 업무 조건을 하나의 판단으로 합칠 때 논리 연산자를 사용한다.',
      result: 'true → 0원 반환 / false → 기본 배송비 반환',
      alternative: 'return (isMember || orderAmount >= FREE_SHIPPING_LIMIT) ? 0 : BASE_FEE; (삼항 연산자)',
      caution: '||는 단락 평가를 한다. 왼쪽(isMember)이 true면 오른쪽은 계산하지 않는다.',
    },
    {
      file: 'shipping.js', start: 'return 0;', title: 'return',
      syntax: 'return 값; — 함수 실행을 끝내고 값을 돌려준다',
      role: '무료 배송 정책에 해당하므로 배송비 0원을 확정한다.',
    },
    {
      file: 'shipping.js', start: 'return BASE_FEE;', title: 'return',
      syntax: 'return 값; — 함수 실행을 끝내고 값을 돌려준다',
      role: '어떤 무료 조건에도 해당하지 않으므로 기본 배송비를 부과한다.',
    },
    {
      file: 'shipping.js', start: 'try {', title: 'try 블록',
      syntax: 'try { ... } catch (e) { ... } — 예외가 발생할 수 있는 코드를 감싼다',
      role: '배송비 계산 중 오류가 나도 화면이 멈추지 않고 안내 문구를 보여주게 한다.',
    },
    {
      file: 'shipping.js', start: 'const fee = calculateShippingFee', title: '함수 호출',
      syntax: '함수이름(인자1, 인자2) — 매개변수 자리에 실제 값을 전달해 실행',
      role: '사용자의 주문 금액과 회원 여부를 넣어 배송비 계산 업무를 실행한다.',
      result: '반환값이 fee 변수에 저장된다.',
    },
    {
      file: 'shipping.js', start: 'console.log(`배송비', title: '템플릿 리터럴',
      syntax: '`문자열 ${표현식}` — 백틱 문자열 안에 값을 끼워 넣는다',
      role: '계산된 배송비를 사용자에게 안내한다.',
    },
    {
      file: 'shipping.js', start: '} catch (e)', end: 'console.log(`오류', title: 'catch 블록',
      syntax: 'catch (e) { ... } — try 안에서 던져진 예외를 받아 처리',
      role: '잘못된 주문일 때 오류 메시지를 안내한다.',
      result: 'e.message에는 throw할 때 넣은 메시지가 들어 있다.',
    },
  ],
  inputs: [
    { name: 'orderAmount', label: '주문 금액 (orderAmount)', type: 'number', default: 32000 },
    { name: 'isMember', label: '회원 여부 (isMember)', type: 'boolean', default: false },
  ],
  simulate(v, L) {
    const amount = Number(v.orderAmount)
    const member = Boolean(v.isMember)
    const steps: SimStep[] = []
    const base = { orderAmount: String(amount), isMember: String(member) }
    steps.push({ line: L('const fee = calculateShippingFee'), nodeId: 's', vars: base, note: '함수를 호출하면서 주문 금액과 회원 여부를 매개변수로 전달한다.' })
    steps.push({ line: L('const FREE_SHIPPING_LIMIT'), nodeId: 'p1', vars: { ...base, FREE_SHIPPING_LIMIT: '50000' }, note: '무료 배송 기준 금액을 상수로 준비한다.' })
    const consts = { ...base, FREE_SHIPPING_LIMIT: '50000', BASE_FEE: '3000' }
    steps.push({ line: L('const BASE_FEE'), nodeId: 'p1', vars: consts, note: '기본 배송비를 상수로 준비한다.' })
    const c1 = amount <= 0
    steps.push({ line: L('if (orderAmount <= 0)'), nodeId: 'c1', vars: consts, cond: { expr: `${amount} <= 0`, result: c1 }, note: c1 ? '조건이 true이므로 블록 안으로 들어간다.' : '조건이 false이므로 블록을 건너뛴다.' })
    if (c1) {
      steps.push({ line: L('throw new Error'), nodeId: 'x1', vars: consts, note: '예외를 던져 함수 실행을 즉시 중단한다.' })
      steps.push({ line: L('console.log(`오류'), nodeId: 'o', vars: { ...base, 'e.message': '주문 금액이 올바르지 않습니다.' }, note: 'catch 블록에서 오류 메시지를 안내한다.' })
      return { steps, output: '오류: 주문 금액이 올바르지 않습니다.' }
    }
    const c2 = member || amount >= 50000
    steps.push({ line: L('if (isMember ||'), nodeId: 'c2', vars: consts, cond: { expr: `${member} || ${amount} >= 50000`, result: c2 }, note: member ? '회원이므로 오른쪽 비교는 계산하지 않는다(단락 평가).' : `회원이 아니므로 금액 비교(${amount >= 50000})를 계산한다.` })
    const fee = c2 ? 0 : 3000
    steps.push({ line: L(c2 ? 'return 0;' : 'return BASE_FEE;'), nodeId: c2 ? 'p2' : 'p3', vars: consts, note: `${won(fee)}을 반환하고 함수를 종료한다.` })
    steps.push({ line: L('console.log(`배송비'), nodeId: 'o', vars: { ...base, fee: String(fee) }, note: '반환된 배송비를 안내한다.' })
    return { steps, output: `배송비: ${fee}원` }
  },
}

// ---------------------------------------------------------------------------
// 2. Java · 반복문 · 장바구니 결제 금액
// ---------------------------------------------------------------------------
const cartServiceCode = () => `package shop.cart;

import java.util.List;

public class CartService {

    private static final int DISCOUNT_LIMIT = 100000;

    // 장바구니 결제 금액을 계산한다
    public int calculateTotal(List<CartItem> items) {
        int total = 0;

        for (CartItem item : items) {
            if (item.isSoldOut()) {
                continue;
            }
            total += item.getPrice() * item.getQuantity();
        }

        if (total >= DISCOUNT_LIMIT) {
            total = (int) (total * 0.9);
        }

        return total;
    }
}
`

const cartItemCode = () => `package shop.cart;

public class CartItem {

    private final String name;
    private final int price;
    private final int quantity;
    private final boolean soldOut;

    public CartItem(String name, int price, int quantity, boolean soldOut) {
        this.name = name;
        this.price = price;
        this.quantity = quantity;
        this.soldOut = soldOut;
    }

    public String getName() { return name; }
    public int getPrice() { return price; }
    public int getQuantity() { return quantity; }
    public boolean isSoldOut() { return soldOut; }
}
`

interface ParsedItem { name: string; price: number; qty: number; soldOut: boolean }
function parseItems(text: string): ParsedItem[] {
  return text.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [name, price, qty, flag] = s.split(':').map((x) => x.trim())
    return { name: name || '상품', price: Number(price) || 0, qty: Number(qty) || 1, soldOut: flag === '품절' }
  })
}

const cart: V1Content = {
  id: 'java-for-cart',
  language: 'Java',
  category: '반복문',
  title: '장바구니 결제 금액 (for-each / continue)',
  difficulty: '초급',
  requirement: [
    '장바구니의 모든 상품에 대해 "가격 × 수량"을 합산한다.',
    '품절 상품은 결제 금액에서 제외한다.',
    '합계가 100,000원 이상이면 10% 할인한다.',
  ],
  files: [
    { name: 'CartService.java', language: 'java', code: cartServiceCode },
    { name: 'CartItem.java', language: 'java', code: cartItemCode },
  ],
  nodes: [
    { id: 's', type: 'START', label: '결제 금액 계산 요청' },
    { id: 'p1', type: 'PROCESS', label: '합계 0원으로 초기화' },
    { id: 'c1', type: 'CONDITION', label: '확인할 상품이 남았는가?', sub: 'for 반복' },
    { id: 'c2', type: 'CONDITION', label: '품절 상품인가?' },
    { id: 'p2', type: 'PROCESS', label: '가격 × 수량을 합계에 누적' },
    { id: 'c3', type: 'CONDITION', label: '합계가 10만원 이상인가?' },
    { id: 'p3', type: 'PROCESS', label: '10% 할인 적용' },
    { id: 'p4', type: 'PROCESS', label: '결제 금액 반환' },
    { id: 'e', type: 'END', label: '업무 종료' },
  ],
  edges: [
    { id: 'e1', source: 's', target: 'p1' },
    { id: 'e2', source: 'p1', target: 'c1' },
    { id: 'e3', source: 'c1', target: 'c2', label: 'TRUE', kind: 'true' },
    { id: 'e4', source: 'c2', target: 'p2', label: 'FALSE', kind: 'false' },
    { id: 'e5', source: 'c2', target: 'c1', label: 'TRUE: 건너뜀', kind: 'loop' },
    { id: 'e6', source: 'p2', target: 'c1', label: '다음 상품', kind: 'loop' },
    { id: 'e7', source: 'c1', target: 'c3', label: 'FALSE: 반복 종료', kind: 'false' },
    { id: 'e8', source: 'c3', target: 'p3', label: 'TRUE', kind: 'true' },
    { id: 'e9', source: 'c3', target: 'p4', label: 'FALSE', kind: 'false' },
    { id: 'e10', source: 'p3', target: 'p4' },
    { id: 'e11', source: 'p4', target: 'e' },
  ],
  mappings: {
    s: [{ file: 'CartService.java', start: 'public int calculateTotal' }],
    p1: [{ file: 'CartService.java', start: 'int total = 0;' }],
    c1: [{ file: 'CartService.java', start: 'for (CartItem item : items)' }],
    c2: [
      { file: 'CartService.java', start: 'if (item.isSoldOut())', end: '}' },
      { file: 'CartItem.java', start: 'public boolean isSoldOut()' },
    ],
    p2: [
      { file: 'CartService.java', start: 'total += item.getPrice()' },
      { file: 'CartItem.java', start: 'public int getPrice()', end: 'public int getQuantity()' },
    ],
    c3: [{ file: 'CartService.java', start: 'if (total >= DISCOUNT_LIMIT)', end: '}' }],
    p3: [{ file: 'CartService.java', start: 'total = (int)' }],
    p4: [{ file: 'CartService.java', start: 'return total;' }],
  },
  explanations: [
    {
      file: 'CartService.java', start: 'private static final int DISCOUNT_LIMIT', title: '상수 (static final)',
      syntax: 'private static final 타입 이름 = 값; — 클래스 전체에서 공유하는 변경 불가 값',
      role: '할인 기준 금액이라는 업무 정책을 이름으로 표현한다.',
      reason: '100000이라는 숫자에 의미를 부여하고, 정책이 바뀌면 한 곳만 수정하면 된다.',
    },
    {
      file: 'CartService.java', start: 'public int calculateTotal', title: '메서드 선언 + 제네릭 List',
      syntax: 'public 반환타입 이름(List<CartItem> items) — CartItem만 담는 목록을 매개변수로 받는다',
      role: '장바구니 결제 금액 계산 업무의 시작점이다.',
      result: 'int 결제 금액을 반환한다.',
    },
    {
      file: 'CartService.java', start: 'int total = 0;', title: '누적 변수 초기화',
      syntax: 'int total = 0; — 반복하며 값을 더해 갈 변수를 0으로 시작',
      role: '상품 금액을 차곡차곡 더해 갈 "합계"를 준비한다.',
      caution: '반복문 안에서 선언하면 매 반복마다 0으로 초기화되므로 반드시 반복문 밖에 선언한다.',
    },
    {
      file: 'CartService.java', start: 'for (CartItem item : items)', title: '향상된 for문 (for-each)',
      syntax: 'for (타입 변수 : 컬렉션) { ... } — 컬렉션의 요소를 처음부터 끝까지 하나씩 꺼낸다',
      role: '장바구니의 모든 상품을 한 번씩 확인한다.',
      reason: '인덱스(i)가 필요 없고 "모든 상품에 대해"라는 업무 표현과 코드가 그대로 대응된다.',
      alternative: 'for (int i = 0; i < items.size(); i++) { CartItem item = items.get(i); ... } 또는 items.stream().filter(...).mapToInt(...).sum()',
      caution: 'for-each 안에서 items.remove()를 호출하면 ConcurrentModificationException이 발생한다.',
    },
    {
      file: 'CartService.java', start: 'if (item.isSoldOut())', end: '}', title: '조건문 + continue',
      syntax: 'continue; — 이번 반복의 남은 코드를 건너뛰고 다음 반복으로 이동',
      role: '품절 상품은 결제 금액에서 제외한다는 업무 규칙이다.',
      reason: '제외 조건을 먼저 걸러내면 아래 누적 로직을 if로 감쌀 필요가 없다.',
      result: 'true → 다음 상품으로 / false → 금액 누적',
    },
    {
      file: 'CartService.java', start: 'total += item.getPrice()', title: '복합 대입 연산자 (+=)',
      syntax: 'total += 값; 은 total = total + 값; 과 같다',
      role: '상품 금액(가격 × 수량)을 합계에 더한다.',
      caution: '금액이 매우 크면 int 범위(약 21억)를 넘을 수 있어 long이나 BigDecimal을 쓰기도 한다.',
    },
    {
      file: 'CartService.java', start: 'if (total >= DISCOUNT_LIMIT)', end: '}', title: '조건문 (할인 정책)',
      syntax: 'if (total >= DISCOUNT_LIMIT) — 합계가 기준 이상인지 비교',
      role: '반복이 끝난 뒤 최종 합계로 할인 여부를 판단한다.',
      reason: '할인은 "합계" 기준이므로 반복문 밖에서 한 번만 판단해야 한다.',
    },
    {
      file: 'CartService.java', start: 'total = (int)', title: '형변환 (casting)',
      syntax: '(int) (total * 0.9) — double 계산 결과를 int로 변환(소수점 버림)',
      role: '10% 할인된 금액을 원 단위 정수로 만든다.',
      caution: '버림/반올림 정책은 업무 규칙이므로 기획과 확인해야 한다. (Math.round 등)',
    },
    {
      file: 'CartItem.java', start: 'private final String name;', end: 'private final boolean soldOut;', title: '불변 필드 (private final)',
      syntax: 'private final — 외부에서 접근 불가, 생성 후 변경 불가',
      role: '장바구니 상품 한 건의 정보(이름, 가격, 수량, 품절 여부)를 담는다.',
    },
    {
      file: 'CartItem.java', start: 'public CartItem(', end: '}', title: '생성자',
      syntax: '클래스이름(매개변수) { this.필드 = 매개변수; } — 객체가 만들어질 때 필드 값을 채운다',
      role: '상품 정보를 한 번에 받아 CartItem 객체를 만든다.',
    },
    {
      file: 'CartItem.java', start: 'public boolean isSoldOut()', title: 'getter (boolean은 is 접두어)',
      syntax: 'public boolean isXxx() { return xxx; }',
      role: 'CartService의 품절 판단에서 호출된다. → 다른 파일과 연결되는 지점',
    },
    {
      file: 'CartItem.java', start: 'public int getPrice()', end: 'public int getQuantity()', title: 'getter',
      syntax: 'public 타입 getXxx() { return xxx; }',
      role: 'CartService의 금액 누적에서 가격과 수량을 읽을 때 호출된다.',
    },
  ],
  inputs: [
    { name: 'items', label: '장바구니 (이름:가격:수량[:품절], 쉼표 구분)', type: 'text', default: '키보드:45000:1, 마우스:25000:2, 모니터:320000:1:품절, 마우스패드:9000:1' },
  ],
  simulate(v, L) {
    const items = parseItems(String(v.items))
    const steps: SimStep[] = []
    const listText = `[${items.map((i) => i.name).join(', ')}]`
    steps.push({ line: L('public int calculateTotal'), nodeId: 's', vars: { items: listText }, note: `상품 ${items.length}개가 담긴 목록을 받아 계산을 시작한다.` })
    let total = 0
    steps.push({ line: L('int total = 0;'), nodeId: 'p1', vars: { items: listText, total: '0' }, note: '합계를 0으로 초기화한다.' })
    items.forEach((it, idx) => {
      const base = { items: listText, item: `${it.name} (${it.price}원 × ${it.qty})`, '반복 회차': `${idx + 1} / ${items.length}`, total: String(total) }
      steps.push({ line: L('for (CartItem item : items)'), nodeId: 'c1', vars: base, cond: { expr: '남은 상품 있음', result: true }, note: `${idx + 1}번째 상품 "${it.name}"을 꺼낸다.` })
      steps.push({ line: L('if (item.isSoldOut())'), nodeId: 'c2', vars: base, cond: { expr: `item.isSoldOut() → ${it.soldOut}`, result: it.soldOut }, note: it.soldOut ? '품절 상품이다.' : '판매 중인 상품이다.' })
      if (it.soldOut) {
        steps.push({ line: L('continue;'), nodeId: 'c2', vars: base, note: 'continue: 금액을 더하지 않고 다음 상품으로 넘어간다.' })
      } else {
        const add = it.price * it.qty
        total += add
        steps.push({ line: L('total += item.getPrice()'), nodeId: 'p2', vars: { ...base, total: String(total) }, note: `${it.price} × ${it.qty} = ${add}원을 더해 합계가 ${won(total)}이 된다.` })
      }
    })
    steps.push({ line: L('for (CartItem item : items)'), nodeId: 'c1', vars: { items: listText, total: String(total) }, cond: { expr: '남은 상품 없음', result: false }, note: '모든 상품을 확인했으므로 반복을 종료한다.' })
    const disc = total >= 100000
    steps.push({ line: L('if (total >= DISCOUNT_LIMIT)'), nodeId: 'c3', vars: { total: String(total) }, cond: { expr: `${total} >= 100000`, result: disc }, note: disc ? '할인 기준 이상이다.' : '할인 기준 미만이다.' })
    if (disc) {
      total = Math.trunc(total * 0.9)
      steps.push({ line: L('total = (int)'), nodeId: 'p3', vars: { total: String(total) }, note: `10% 할인 후 ${won(total)}이 된다.` })
    }
    steps.push({ line: L('return total;'), nodeId: 'p4', vars: { total: String(total) }, note: '최종 결제 금액을 반환한다.' })
    return { steps, output: `결제 금액: ${won(total)}` }
  },
}

export const V1_CONTENTS: V1Content[] = [shipping, cart]

// 문장 하나가 "무엇을 하는지"(의미)와 "어떤 순서로 실행되는지"를 규칙으로 읽는다.
// 함수 흐름도 상자의 말풍선(의미 · 업무 호출)과 문법 학습 ③의 실행 순서 풀이에 쓴다.
// 규칙 기반이므로 처음 보는 표현은 일반적인 설명으로 남는다.

export interface Meaning { tag: string; text: string }
export interface OrderStep { text: string; callee?: string; callback?: boolean }

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'super', 'this', 'new', 'await', 'throw', 'sizeof'])
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/[;,]\s*$/, '').trim()
const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** 깊이 0의 콤마로 인자 나누기 */
function splitArgs(s: string, angle = true): string[] {
  const out: string[] = []
  let d = 0
  let cur = ''
  let q: string | null = null
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; continue }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; cur += ch; continue }
    if ((angle ? '([{<' : '([{').includes(ch)) d++
    if ((angle ? ')]}>' : ')]}').includes(ch)) d--
    if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; continue }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/** 맨 바깥 호출: obj.method(args) 형태로 끝나는 식 */
function outerCall(expr: string): { obj: string; method: string; args: string[] } | null {
  const e = expr.trim()
  if (!e.endsWith(')')) return null
  let d = 0
  for (let i = e.length - 1; i >= 0; i--) {
    if (e[i] === ')') d++
    else if (e[i] === '(') {
      d--
      if (d === 0) {
        const head = e.slice(0, i).trim()
        const m = head.match(/(?:^|[^\w$.])((?:[\w$]+(?:\(\))?\.)*)([\w$]+)$/) ?? head.match(/^(.*\.)([\w$]+)$/)
        if (!m) return null
        return { obj: (m[1] ?? '').replace(/\.$/, ''), method: m[2], args: splitArgs(e.slice(i + 1, -1)) }
      }
    }
  }
  return null
}

const DB_OBJ = /(mapper|repository|repo|dao|prisma|knex|db|model)\b/i
const dbVerb = (m: string) =>
  /^(find|select|get|count|exists|list|search|query|read|load)/i.test(m) ? 'DB 조회'
    : /^(insert|save|create|add|register|persist|upsert)/i.test(m) ? 'DB 저장'
      : /^(update|modify|change|set)/i.test(m) ? 'DB 수정'
        : /^(delete|remove|destroy)/i.test(m) ? 'DB 삭제' : 'DB 접근'

/** 호출식의 의미 */
function callMeaning(expr: string): Meaning | null {
  // fetch(...).then(...) · axios.post(...) · $.ajax(...) 사슬은 맨 앞 호출로 판단한다
  if (/^(fetch|\$\.ajax|axios(\.\w+)?|(api|http|client)\.(get|post|put|delete|patch))\s*\(/.test(expr.trim())) {
    return { tag: '서버 요청', text: /\.then\s*\(/.test(expr) ? '서버에 HTTP 요청을 보내고, 응답이 오면 then의 콜백을 차례로 실행한다' : '서버에 HTTP 요청을 보내고 응답을 받는다' }
  }
  const c = outerCall(expr)
  if (!c) return null
  const { obj, method: m, args } = c
  const full = obj ? `${obj}.${m}` : m
  if (/^(console\.(log|info|warn|error)|System\.(out|err)\.print(ln|f)?)$/.test(full)) return { tag: '출력', text: '값을 콘솔(로그)에 출력한다' }
  if (full === 'alert') return { tag: '알림', text: '사용자에게 알림 창을 띄운다' }
  if (/^res\.(status)$/.test(full) || /^res\.(json|send)$/.test(full) || /\.json$/.test(full) && /^res\b/.test(obj)) return { tag: '응답', text: '요청한 쪽(브라우저)에 응답을 보낸다' }
  if (/^res\.status/.test(expr.trim())) return { tag: '응답', text: 'HTTP 상태 코드를 정하고 응답을 보낸다' }
  if (m === 'next' && !obj) return { tag: '다음 단계로', text: args.length ? '오류를 에러 처리 미들웨어로 넘긴다' : '다음 미들웨어 · 핸들러로 넘긴다' }
  if (m === 'preventDefault') return { tag: '기본 동작 막기', text: '폼 제출 시 페이지가 새로고침되는 기본 동작을 막는다' }
  if (m === 'navigate' || full === 'router.push' || full === 'location.assign') return { tag: '화면 이동', text: `${args[0] ?? ''} 화면으로 이동한다` }
  if (!obj && /^set[A-Z]/.test(m)) return { tag: '상태 변경', text: `상태 ${m.slice(3, 4).toLowerCase()}${m.slice(4)}의 값을 바꾼다 (화면이 다시 그려진다)` }
  if (obj && DB_OBJ.test(obj)) return { tag: dbVerb(m), text: `${short(full, 36)}()로 데이터베이스에 접근한다 (${dbVerb(m)})` }
  if (m === 'put' && args.length === 2) return { tag: '값 저장', text: `${obj}에 키 ${short(args[0], 24)}로 값을 저장한다 (Map.put)` }
  if (m === 'set' && args.length === 2) return { tag: '값 저장', text: `${obj}에 키 ${short(args[0], 24)}로 값을 저장한다 (Map.set)` }
  if (m === 'get' && args.length === 1) return { tag: '값 꺼내기', text: `${obj}에서 ${short(args[0], 24)}에 해당하는 값을 꺼낸다` }
  if (/^(add|push|append|offer)$/.test(m)) return { tag: '목록에 추가', text: `${obj} 목록에 값을 추가한다` }
  if (/^(remove|delete|splice)$/.test(m)) return { tag: '목록에서 제거', text: `${obj}에서 값을 제거한다` }
  if (/^set[A-Z]/.test(m) && obj) return { tag: '속성 설정', text: `${obj}의 ${m.slice(3, 4).toLowerCase()}${m.slice(4)} 값을 설정한다 (setter)` }
  if (/^(get|is)[A-Z]/.test(m) && obj && !args.length) return { tag: '값 읽기', text: `${obj}의 ${m.replace(/^(get|is)/, '').replace(/^./, (x) => x.toLowerCase())} 값을 읽는다 (getter)` }
  if (/^(equals|equalsIgnoreCase|includes|contains|startsWith|endsWith|matches|test)$/.test(m)) return { tag: '비교 · 검사', text: `${obj}가 조건에 맞는지 true/false로 확인한다` }
  if (/^(map|filter|reduce|forEach|stream|collect|sort|find|some|every)$/.test(m)) return { tag: '목록 처리', text: `${obj}의 요소들을 하나씩 처리한다 (${m})` }
  if (/^(encode|hash|encrypt)/i.test(m)) return { tag: '암호화', text: '값을 암호화(해시)한다' }
  if (/^(fetch|axios)$/.test(full) || /^(axios|api|http|client)\.(get|post|put|delete|patch)$/.test(full)) return { tag: '서버 요청', text: '서버에 HTTP 요청을 보내고 응답을 기다린다' }
  return { tag: '메서드 호출', text: `${short(full, 36)}()를 호출한다` }
}

/** const / let / var / 자료형 선언에서 깊이 0의 쉼표로 나뉜 변수가 2개 이상이면 [{이름, 값}] */
function multiDecl(s: string): { name: string; value: string }[] | null {
  const m = s.match(/^(?:export\s+)?(?:(?:final\s+)?(?:const|let|var)\s+|(?:final\s+)?[A-Za-z_$][\w$.]*(?:<[^=;]*>)?(?:\[\])*\s+(?=[\w$]+\s*(?:=|,)))/)
  if (!m || /^(return|throw|new|typeof|await|yield|else|case)\s/.test(s)) return null
  const parts = splitArgs(s.slice(m[0].length), false)
  if (parts.length < 2) return null
  const out: { name: string; value: string }[] = []
  for (const p of parts) {
    const eq = p.search(/(?<![=!<>])=(?![=>])/)
    const name = (eq < 0 ? p : p.slice(0, eq)).replace(/:[\s\S]*$/, '').trim()
    if (!/^([\w$]+|\{[\s\S]*\}|\[[\s\S]*\])$/.test(name)) return null
    out.push({ name, value: eq < 0 ? '' : p.slice(eq + 1).trim() })
  }
  return out
}

/** 문장의 의미 */
export function meaningOf(stmt: string): Meaning | null {
  const s = clean(stmt)
  if (!s) return null
  if (/^return\b/.test(s)) {
    const v = s.replace(/^return\s*/, '')
    return { tag: '반환', text: v ? `${short(v, 36)} 값을 돌려주고 함수를 끝낸다` : '함수를 끝내고 호출한 쪽으로 돌아간다' }
  }
  if (/^throw\b/.test(s)) return { tag: '예외 발생', text: '예외를 던져 처리를 멈추고 호출한 쪽(catch)으로 알린다' }
  if (/^(break|continue)\b/.test(s)) return { tag: s.startsWith('break') ? '빠져나가기' : '다음 반복', text: s.startsWith('break') ? '반복문 · switch를 빠져나간다' : '이번 반복을 건너뛰고 다음 반복으로 간다' }

  // 한 문장에 여러 변수: const a = 1, b = a + 1 / int a = 1, b = 2 → 변수마다 따로 (앞의 것부터 차례로)
  const multi = multiDecl(s)
  if (multi) {
    const parts = multi.map((d) => (d.value ? `${d.name}에 ${short(d.value, 20)}` : `${d.name}(값 없음)`))
    return { tag: '변수 선언', text: `변수 ${multi.length}개를 앞에서부터 차례로 만든다: ${parts.join(' · ')}` }
  }

  // 선언 · 대입: [타입] 이름 = 값
  const decl =s.match(/^(?:(?:final|const|let|var)\s+)?(?:[\w$.<>[\],?\s]+\s+)?(\[[^\]]*\]|\{[^}]*\}|[\w$.]+(?:\[[^\]]+\])?)\s*([+\-*/]?=)(?!=)\s*([\s\S]+)$/)
  if (decl) {
    const [, target, op, rhsRaw] = decl
    const rhs = rhsRaw.trim()
    const isDecl = /^(final\s+)?(const|let|var)\s/.test(s) || /^[\w$.<>[\],?]+\s+[\w$]+\s*=/.test(s)
    if (op === '=' && /^(async\s*)?(\([^()]*\)|[\w$]+)\s*=>|^(async\s+)?function\b/.test(rhs)) return { tag: '함수 정의', text: `함수를 만들어 ${target}에 담아 둔다 (본문은 ${target}(…)를 호출할 때 실행)` }
    if (op !== '=') return { tag: '값 갱신', text: `${target}에 ${op[0]} 연산한 결과를 다시 넣는다` }
    if (/^use(State|Reducer)\b/.test(rhs) && target.startsWith('[')) return { tag: '상태 만들기', text: `상태 값과 그 값을 바꾸는 함수 ${target}를 만든다 (useState)` }
    if (/^use[A-Z]/.test(rhs)) return { tag: '훅 사용', text: `${rhs.split('(')[0]} 훅의 결과를 ${target}에 담는다` }
    if (/^new\s+([\w$.<>]+)/.test(rhs)) return { tag: '객체 생성', text: `${rhs.match(/^new\s+([\w$.]+)/)![1]} 객체를 새로 만들어 ${target}에 담는다` }
    if (/^await\s/.test(rhs)) return { tag: '결과 기다리기', text: `비동기 작업이 끝날 때까지 기다렸다가 결과를 ${target}에 담는다` }
    const cm = callMeaning(rhs)
    if (cm && cm.tag !== '메서드 호출') return { tag: cm.tag, text: `${cm.text} → 결과를 ${target}에 담는다` }
    if (cm) return { tag: isDecl ? '변수 선언' : '값 대입', text: `${rhs.split('(')[0]}() 호출 결과를 ${target}에 담는다` }
    if (target.startsWith('{') || target.startsWith('[')) return { tag: '구조 분해', text: `${short(rhs, 24)}에서 필요한 값만 꺼내 변수로 만든다` }
    if (/^this\./.test(target)) return { tag: '필드 저장', text: `객체의 필드 ${target.slice(5)}에 값을 저장한다` }
    if (/[.[]/.test(target)) return { tag: '값 대입', text: `${target}에 값을 넣는다` }
    return { tag: isDecl ? '변수 선언' : '값 대입', text: `${target}에 ${short(rhs, 28)} 값을 담는다` }
  }
  if (/^await\s/.test(s)) {
    const cm = callMeaning(s.replace(/^await\s+/, ''))
    return { tag: cm?.tag ?? '결과 기다리기', text: `${cm?.text ?? '비동기 작업을 실행하고'} — 끝날 때까지 기다린다 (await)` }
  }
  if (/(\+\+|--)$/.test(s) || /^(\+\+|--)/.test(s)) return { tag: '값 증감', text: `${s.replace(/\+\+|--/g, '')} 값을 1 ${s.includes('++') ? '늘린다' : '줄인다'}` }
  return callMeaning(s)
}

/**
 * 실행 순서: 안쪽(인자) 호출이 먼저, 바깥 호출이 나중. 콜백(=> / ->) 안의 호출은 나중에 실행된다고 표시한다.
 * projectNames: 이 문장에서 호출하는 프로젝트 함수 이름들 (업무 호출로 표시)
 */
export function evalOrder(stmt: string, projectNames: Set<string>): OrderStep[] {
  // 여러 변수 선언: 앞의 변수부터 하나씩 (뒤의 값은 앞에서 만든 변수를 쓸 수 있다)
  const multi = multiDecl(clean(stmt))
  if (multi) return multi.flatMap((d) => (d.value ? evalOrder(`${d.name} = ${d.value}`, projectNames) : [{ text: `→ ${d.name} 변수를 만든다 (값 없음)` }]))
  const fm = meaningOf(stmt)
  if (fm?.tag === '함수 정의') return [{ text: `→ ${fm.text}` }]
  const s = clean(stmt).replace(/^return\s+/, '')
  const calls: { name: string; depth: number; pos: number; callback: boolean; awaited: boolean }[] = []
  let depth = 0
  let q: string | null = null
  const opens: number[] = []
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (q) { if (ch === q && s[i - 1] !== '\\') q = null; continue }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue }
    if (ch === '(') {
      const head = s.slice(0, i)
      const m = head.match(/((?:[\w$]+\s*\.\s*)*[\w$]+|\)\s*\.\s*[\w$]+)\s*$/)
      if (m) {
        const name = m[1].replace(/\s+/g, '').replace(/^\)\./, '….')
        const last = name.split('.').pop()!
        const isNew = /\bnew\s+$/.test(head.slice(0, head.length - m[0].length))
        if (!KEYWORDS.has(last) || isNew) {
          const enclosing = opens.length ? s.slice(opens[opens.length - 1], i) : ''
          calls.push({
            name: isNew ? `new ${name}` : name, depth, pos: i,
            callback: /=>|->/.test(enclosing),
            awaited: /\bawait\s+$/.test(head.slice(0, head.length - m[0].length)),
          })
        }
      }
      opens.push(i)
      depth++
    } else if (ch === ')') { depth--; opens.pop() }
  }
  const steps: OrderStep[] = calls
    .sort((a, b) => (a.callback === b.callback ? b.depth - a.depth || a.pos - b.pos : a.callback ? 1 : -1))
    .slice(0, 6)
    .map((c) => {
      const last = c.name.replace(/^new\s+/, '').split('.').pop()!
      const project = projectNames.has(last)
      const label = c.name.startsWith('new ') ? `${c.name.slice(4)} 객체 생성` : `${c.name}() 호출`
      return {
        text: `${project ? '업무 호출: ' : ''}${label}${c.awaited ? ' — 끝날 때까지 기다림 (await)' : ''}${c.callback ? ' — 콜백: 앞의 작업이 끝난 뒤 나중에 실행' : ''}`,
        callee: project ? last : undefined,
        callback: c.callback,
      }
    })
  const m = meaningOf(stmt)
  if (m && calls.length !== 1) steps.push({ text: `→ ${m.text}` })
  else if (m && calls.length === 1 && m.tag !== '메서드 호출') steps.push({ text: `→ ${m.text}` })
  if (!steps.length && m) steps.push({ text: m.text })
  return steps
}

// 문법 학습용 함수 흐름도: 함수 하나의 제어 구조(if · 반복 · switch · try · return · throw)를
// 순서도로 바꾼다. 업로드한 어떤 Java / JS / TS 함수에도 쓸 수 있도록 중괄호 기반으로 구문을 읽는다.
// (코드를 실행하지 않는다. 문자열 · 주석은 mask()로 지운 뒤 구조만 본다)
import type { FlowEdgeSpec, FlowNodeSpec } from '../common/FlowCanvas.tsx'
import { mask } from './analyzer.ts'
import type { CodeSymbol, SourceFile } from './types.ts'

export type SyntaxKind =
  | 'start' | 'end' | 'statement' | 'call' | 'output'
  | 'if' | 'for' | 'foreach' | 'while' | 'do' | 'switch'
  | 'try' | 'catch' | 'finally' | 'return' | 'throw' | 'break' | 'continue'

export interface SStmt { text: string; s: number; e: number }
export interface SNode extends FlowNodeSpec { kind: SyntaxKind; start: number; end: number; code: string; /** 이 단계에 들어 있는 문장(또는 조건식) */ stmts: SStmt[] }
export interface SyntaxFlow { nodes: SNode[]; edges: FlowEdgeSpec[] }

/** 문법 흐름도를 만들 수 있는 심볼 종류 */
export const FN_KINDS = new Set(['method', 'constructor', 'function', 'component', 'hook', 'jsfunction'])

type EdgeKind = NonNullable<FlowEdgeSpec['kind']>
type Stmt =
  | { t: 'simple'; text: string; s: number; e: number }
  | { t: 'if'; cond: string; s: number; e: number; then: Stmt[]; els: Stmt[] | null }
  | { t: 'loop'; kind: 'for' | 'foreach' | 'while'; head: string; s: number; e: number; body: Stmt[] }
  | { t: 'do'; cond: string; s: number; e: number; body: Stmt[] }
  | { t: 'try'; s: number; e: number; body: Stmt[]; catches: { param: string; s: number; e: number; body: Stmt[] }[]; fin: { s: number; e: number; body: Stmt[] } | null }
  | { t: 'switch'; expr: string; s: number; e: number; cases: { label: string; arrow: boolean; s: number; body: Stmt[] }[] }
  | { t: 'case'; label: string; arrow: boolean; s: number }
  | { t: 'jump'; kind: 'return' | 'throw' | 'break' | 'continue'; text: string; s: number; e: number }

const OPEN = '([{'
const CLOSE = ')]}'
const isWord = (c: string | undefined) => !!c && /[\w$]/.test(c)

class Parser {
  private starts: number[] = []
  private S: string
  private C: string
  private js: boolean
  private base: number

  constructor(S: string, C: string, base: number, js: boolean) {
    this.S = S
    this.C = C
    this.base = base
    this.js = js
    this.starts.push(0)
    for (let i = 0; i < S.length; i++) if (S[i] === '\n') this.starts.push(i + 1)
  }

  /** 문자 위치 → 파일 줄 번호(1-based) */
  line(pos: number) {
    let lo = 0
    let hi = this.starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.starts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return this.base + lo
  }

  ws(i: number) {
    while (i < this.S.length && /\s/.test(this.S[i])) i++
    return i
  }

  word(i: number, w: string) {
    return this.S.startsWith(w, i) && !isWord(this.S[i - 1]) && !isWord(this.S[i + w.length])
  }

  match(i: number) {
    let d = 0
    for (let j = i; j < this.S.length; j++) {
      const c = this.S[j]
      if (OPEN.includes(c)) d++
      else if (CLOSE.includes(c)) { d--; if (d === 0) return j }
    }
    return this.S.length - 1
  }

  text(a: number, b: number) { return this.C.slice(a, b) }

  /** b 직전의 마지막 글자가 있는 줄 */
  lastLine(a: number, b: number) {
    let k = b - 1
    while (k > a && /\s/.test(this.S[k])) k--
    return this.line(Math.max(a, k))
  }

  list(i: number, end: number): Stmt[] {
    const out: Stmt[] = []
    while (true) {
      i = this.ws(i)
      if (i >= end) break
      const r = this.stmt(i, end)
      out.push(...r.list)
      i = r.next > i ? r.next : i + 1
    }
    return out
  }

  /** if/for 뒤의 본문: { 블록 } 또는 한 문장 */
  body(i: number, end: number): { list: Stmt[]; next: number } {
    i = this.ws(i)
    if (this.S[i] === '{') {
      const j = this.match(i)
      return { list: this.list(i + 1, j), next: j + 1 }
    }
    return this.stmt(i, end)
  }

  /** 단순 문장의 끝: 깊이 0의 ';' (JS는 줄바꿈으로 끝나는 문장도 허용) */
  simpleEnd(i: number, end: number) {
    const S = this.S
    let d = 0
    for (let j = i; j < end; j++) {
      const c = S[j]
      if (OPEN.includes(c)) d++
      else if (CLOSE.includes(c)) { if (d === 0) return j; d-- }
      else if (c === ';' && d === 0) return j + 1
      else if (c === '\n' && d === 0 && this.js) {
        const prev = S.slice(i, j).trimEnd()
        const k = this.ws(j)
        const nx = S.slice(k, k + 8)
        if (prev && !/[=+\-*/%&|^!<>?:,.([{]$/.test(prev) && !/^([.?:&|+\-*/%=>,]|else\b|catch\b|finally\b)/.test(nx)) return j
      }
    }
    return end
  }

  stmt(i: number, end: number): { list: Stmt[]; next: number } {
    const S = this.S
    const c = S[i]
    if (c === '{') {
      const j = this.match(i)
      return { list: this.list(i + 1, j), next: j + 1 }
    }
    if (c === ';' || CLOSE.includes(c)) return { list: [], next: i + 1 }

    if (this.word(i, 'if')) {
      const p = this.ws(i + 2)
      if (S[p] === '(') {
        const q = this.match(p)
        const cond = this.text(p + 1, q)
        const th = this.body(q + 1, end)
        let next = th.next
        let els: Stmt[] | null = null
        const k = this.ws(next)
        if (this.word(k, 'else')) {
          const k2 = this.ws(k + 4)
          const r = this.word(k2, 'if') ? this.stmt(k2, end) : this.body(k + 4, end)
          els = r.list
          next = r.next
        }
        return { list: [{ t: 'if', cond, s: this.line(i), e: this.line(next - 1), then: th.list, els }], next }
      }
    }

    for (const kw of ['for', 'while'] as const) {
      if (!this.word(i, kw)) continue
      let p = this.ws(i + kw.length)
      if (kw === 'for' && this.word(p, 'await')) p = this.ws(p + 5)
      if (S[p] !== '(') break
      const q = this.match(p)
      const inner = S.slice(p + 1, q)
      const each = kw === 'for' && !inner.includes(';') && (/\s(of|in)\s/.test(inner) || /[^:]:[^:]/.test(inner))
      const b = this.body(q + 1, end)
      const kind = kw === 'while' ? 'while' : each ? 'foreach' : 'for'
      return { list: [{ t: 'loop', kind, head: this.text(i, q + 1), s: this.line(i), e: this.line(b.next - 1), body: b.list }], next: b.next }
    }

    if (this.word(i, 'do')) {
      const b = this.body(i + 2, end)
      let next = b.next
      let cond = ''
      const k = this.ws(next)
      if (this.word(k, 'while')) {
        const p = this.ws(k + 5)
        if (S[p] === '(') {
          const q = this.match(p)
          cond = this.text(p + 1, q)
          next = q + 1
          const sc = this.ws(next)
          if (S[sc] === ';') next = sc + 1
        }
      }
      return { list: [{ t: 'do', cond, s: this.line(i), e: this.line(next - 1), body: b.list }], next }
    }

    if (this.word(i, 'try')) {
      let p = this.ws(i + 3)
      if (S[p] === '(') p = this.ws(this.match(p) + 1)
      if (S[p] === '{') {
        let j = this.match(p)
        const body = this.list(p + 1, j)
        const catches: { param: string; s: number; e: number; body: Stmt[] }[] = []
        let fin: { s: number; e: number; body: Stmt[] } | null = null
        let next = j + 1
        let k = this.ws(next)
        while (this.word(k, 'catch')) {
          let q = this.ws(k + 5)
          let param = ''
          if (S[q] === '(') { const r = this.match(q); param = this.text(q + 1, r).trim(); q = this.ws(r + 1) }
          if (S[q] !== '{') break
          j = this.match(q)
          catches.push({ param, s: this.line(k), e: this.line(j), body: this.list(q + 1, j) })
          next = j + 1
          k = this.ws(next)
        }
        if (this.word(k, 'finally')) {
          const q = this.ws(k + 7)
          if (S[q] === '{') {
            j = this.match(q)
            fin = { s: this.line(k), e: this.line(j), body: this.list(q + 1, j) }
            next = j + 1
          }
        }
        return { list: [{ t: 'try', s: this.line(i), e: this.line(next - 1), body, catches, fin }], next }
      }
    }

    if (this.word(i, 'switch')) {
      const p = this.ws(i + 6)
      if (S[p] === '(') {
        const q = this.match(p)
        const b = this.ws(q + 1)
        if (S[b] === '{') {
          const j = this.match(b)
          const inner = this.list(b + 1, j)
          const cases: { label: string; arrow: boolean; s: number; body: Stmt[] }[] = []
          for (const st of inner) {
            if (st.t === 'case') cases.push({ label: st.label, arrow: st.arrow, s: st.s, body: [] })
            else if (cases.length) cases[cases.length - 1].body.push(st)
          }
          return { list: [{ t: 'switch', expr: this.text(p + 1, q), s: this.line(i), e: this.line(j), cases }], next: j + 1 }
        }
      }
    }

    if (this.word(i, 'case') || this.word(i, 'default')) {
      let d = 0
      for (let j = i; j < end; j++) {
        const ch = S[j]
        if (OPEN.includes(ch)) d++
        else if (CLOSE.includes(ch)) d--
        else if (d === 0 && ch === ':' && S[j + 1] !== ':' && S[j - 1] !== ':') {
          return { list: [{ t: 'case', label: this.text(i, j).trim(), arrow: false, s: this.line(i) }], next: j + 1 }
        } else if (d === 0 && ch === '-' && S[j + 1] === '>') {
          return { list: [{ t: 'case', label: this.text(i, j).trim(), arrow: true, s: this.line(i) }], next: j + 2 }
        }
      }
    }

    if (this.word(i, 'else')) return { list: [], next: i + 4 }

    for (const kw of ['return', 'throw', 'break', 'continue'] as const) {
      if (!this.word(i, kw)) continue
      const e = this.simpleEnd(i, end)
      return { list: [{ t: 'jump', kind: kw, text: this.text(i, e), s: this.line(i), e: this.lastLine(i, e) }], next: e }
    }

    const e = this.simpleEnd(i, end)
    const txt = this.text(i, e).trim()
    if (!txt) return { list: [], next: e + 1 }
    return { list: [{ t: 'simple', text: txt, s: this.line(i), e: this.lastLine(i, e) }], next: e }
  }
}

// ---------------------------------------------------------------------------
// 순서도 만들기
// ---------------------------------------------------------------------------
interface Pend { from: string; kind?: EdgeKind; label?: string }
interface Ctx { brk: Pend[] | null; cont: string | null; catches: string[] | null }

const squash = (s: string, n = 46) => {
  const t = s.replace(/\s+/g, ' ').replace(/[;,]\s*$/, '').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

function simpleKind(text: string): 'statement' | 'call' | 'output' {
  if (/^(console\.(log|info|warn|error)|System\.(out|err)\.print|alert\s*\(|print(ln|f)?\s*\()/.test(text.trim())) return 'output'
  if (/^(await\s+)?(this\.)?[\w$]+(\.[\w$]+)*\s*\(/.test(text.trim())) return 'call'
  return 'statement'
}

const NODE_TYPE: Record<SyntaxKind, string> = {
  start: 'START', end: 'END', statement: 'PROCESS', call: 'FUNCTION', output: 'OUTPUT',
  if: 'CONDITION', for: 'LOOP', foreach: 'LOOP', while: 'LOOP', do: 'LOOP', switch: 'CONDITION',
  try: 'TRY', catch: 'EXCEPTION', finally: 'PROCESS', return: 'OUTPUT', throw: 'ERROR', break: 'PROCESS', continue: 'PROCESS',
}

class Builder {
  nodes: SNode[] = []
  edges: FlowEdgeSpec[] = []
  endId = ''
  private lines: string[]

  constructor(lines: string[]) { this.lines = lines }

  add(kind: SyntaxKind, label: string, s: number, e: number, sub?: string, stmts: SStmt[] = []): string {
    const id = `n${this.nodes.length}`
    const code = this.lines.slice(s - 1, e).join('\n')
    this.nodes.push({ id, kind, type: NODE_TYPE[kind], label, sub: sub ?? (s === e ? `L${s}` : `L${s}-${e}`), start: s, end: e, code, stmts })
    return id
  }

  link(pend: Pend[], to: string) {
    for (const p of pend) this.edges.push({ id: `e${this.edges.length}`, source: p.from, target: to, label: p.label, kind: p.kind ?? 'normal' })
  }

  seq(stmts: Stmt[], pend: Pend[], ctx: Ctx): Pend[] {
    let cur = pend
    let buf: Extract<Stmt, { t: 'simple' }>[] = []
    const flush = () => {
      if (!buf.length) return
      const kind = simpleKind(buf[0].text)
      const s = buf[0].s
      const e = buf[buf.length - 1].e
      const id = this.add(kind, squash(buf[0].text), s, e, buf.length > 1 ? `외 ${buf.length - 1}문장 · L${s}-${e}` : undefined, buf.map((b) => ({ text: b.text, s: b.s, e: b.e })))
      this.link(cur, id)
      cur = [{ from: id }]
      buf = []
    }

    for (const st of stmts) {
      if (st.t === 'simple') {
        if (buf.length && (buf.length >= 4 || simpleKind(buf[0].text) !== simpleKind(st.text))) flush()
        buf.push(st)
        continue
      }
      flush()
      cur = this.one(st, cur, ctx)
    }
    flush()
    return cur
  }

  one(st: Exclude<Stmt, { t: 'simple' }>, cur: Pend[], ctx: Ctx): Pend[] {
    switch (st.t) {
      case 'if': {
        const c = this.add('if', `${squash(st.cond, 40)} ?`, st.s, st.s, undefined, [{ text: st.cond, s: st.s, e: st.s }])
        this.link(cur, c)
        const thenEx = this.seq(st.then, [{ from: c, kind: 'true', label: 'TRUE' }], ctx)
        const elseEx = st.els ? this.seq(st.els, [{ from: c, kind: 'false', label: 'FALSE' }], ctx) : [{ from: c, kind: 'false' as const, label: 'FALSE' }]
        return [...thenEx, ...elseEx]
      }
      case 'loop': {
        const L = this.add(st.kind, squash(st.head, 44), st.s, st.s, undefined, [{ text: st.head.replace(/^(for|while)\s*\(([\s\S]*)\)$/, '$2'), s: st.s, e: st.s }])
        this.link(cur, L)
        const brk: Pend[] = []
        const ex = this.seq(st.body, [{ from: L, kind: 'true', label: '반복' }], { ...ctx, brk, cont: L })
        this.link(ex.map((p) => ({ ...p, kind: p.kind === 'true' || p.kind === 'false' ? p.kind : 'loop' })), L)
        return [{ from: L, kind: 'false', label: '반복 종료' }, ...brk]
      }
      case 'do': {
        const D = this.add('do', `while (${squash(st.cond, 36)}) ?`, st.e, st.e, `do-while · L${st.s}-${st.e}`, [{ text: st.cond, s: st.e, e: st.e }])
        const before = this.nodes.length
        const brk: Pend[] = []
        const ex = this.seq(st.body, cur, { ...ctx, brk, cont: D })
        this.link(ex, D)
        const first = this.nodes[before]?.id ?? D
        if (first !== D) this.edges.push({ id: `e${this.edges.length}`, source: D, target: first, label: 'TRUE · 다시 반복', kind: 'loop' })
        else this.link(cur, D)
        return [{ from: D, kind: 'false', label: 'FALSE · 종료' }, ...brk]
      }
      case 'try': {
        const T = this.add('try', 'try — 예외 감시 시작', st.s, st.s)
        this.link(cur, T)
        const catchIds = st.catches.map((c) => this.add('catch', `catch (${squash(c.param || '오류', 34)})`, c.s, c.s))
        catchIds.forEach((id) => this.edges.push({ id: `e${this.edges.length}`, source: T, target: id, label: '예외 발생 시', kind: 'error' }))
        const bodyEx = this.seq(st.body, [{ from: T }], { ...ctx, catches: catchIds.length ? catchIds : ctx.catches })
        const catchEx = st.catches.flatMap((c, k) => this.seq(c.body, [{ from: catchIds[k] }], ctx))
        const all = [...bodyEx, ...catchEx]
        if (!st.fin) return all
        const F = this.add('finally', 'finally — 항상 실행', st.fin.s, st.fin.s)
        this.link(all, F)
        return this.seq(st.fin.body, [{ from: F }], ctx)
      }
      case 'switch': {
        const W = this.add('switch', `switch (${squash(st.expr, 36)})`, st.s, st.s, undefined, [{ text: st.expr, s: st.s, e: st.s }])
        this.link(cur, W)
        const brk: Pend[] = []
        let prev: Pend[] = []
        let hasDefault = false
        for (const c of st.cases) {
          if (/^default\b/.test(c.label)) hasDefault = true
          const entry: Pend[] = [{ from: W, label: squash(c.label, 22) }, ...prev]
          const ex = this.seq(c.body, entry, { ...ctx, brk })
          if (c.arrow) { brk.push(...ex); prev = [] } else prev = ex
        }
        return [...brk, ...prev, ...(hasDefault ? [] : [{ from: W, label: '해당 case 없음' }])]
      }
      case 'case':
        return cur
      case 'jump': {
        if (st.kind === 'return') {
          const R = this.add('return', squash(st.text), st.s, st.e, undefined, [{ text: st.text, s: st.s, e: st.e }])
          this.link(cur, R)
          this.link([{ from: R, label: '값 반환' }], this.endId)
          return []
        }
        if (st.kind === 'throw') {
          const X = this.add('throw', squash(st.text), st.s, st.e, undefined, [{ text: st.text, s: st.s, e: st.e }])
          this.link(cur, X)
          if (ctx.catches) ctx.catches.forEach((id) => this.link([{ from: X, kind: 'error', label: 'catch로 이동' }], id))
          else this.link([{ from: X, kind: 'error', label: '호출한 쪽으로 예외 전달' }], this.endId)
          return []
        }
        if (st.kind === 'break') {
          const B = this.add('break', 'break — 빠져나가기', st.s, st.e)
          this.link(cur, B)
          if (ctx.brk) ctx.brk.push({ from: B })
          return ctx.brk ? [] : [{ from: B }]
        }
        const K = this.add('continue', 'continue — 다음 반복으로', st.s, st.e)
        this.link(cur, K)
        if (ctx.cont) { this.link([{ from: K, kind: 'loop' }], ctx.cont); return [] }
        return [{ from: K }]
      }
    }
  }
}

/** 심볼(함수 · 메서드 · 컴포넌트)의 순서도 */
export function buildSyntaxFlow(file: SourceFile, fn: CodeSymbol): SyntaxFlow {
  const js = file.language === 'javascript' || file.language === 'typescript'
  const { code, bare } = mask(file.lines, { backtick: js, html: /\.(jsp|html?)$/i.test(file.path) })
  const s0 = Math.max(1, fn.start)
  const e0 = Math.min(file.lines.length, Math.max(fn.end, fn.start))
  const S = bare.slice(s0 - 1, e0).join('\n')
  const C = code.slice(s0 - 1, e0).join('\n')
  const P = new Parser(S, C, s0, js)
  const B = new Builder(file.lines)

  const startId = B.add('start', `${fn.name}(${squash(fn.params ?? '', 30)})`, fn.start, fn.start, `${fn.kind === 'component' ? '컴포넌트' : fn.kind === 'constructor' ? '생성자' : '함수'} 시작 · L${fn.start}`)
  B.endId = `n_end`

  // 함수 본문 찾기: 첫 매개변수 괄호 다음의 '{' 또는 '=>'
  let stmts: Stmt[] = []
  let hasBody = false
  const paren = S.indexOf('(')
  if (paren >= 0) {
    const q = P.match(paren)
    for (let j = q + 1; j < S.length; j++) {
      if (S.startsWith('=>', j)) {
        const k = P.ws(j + 2)
        hasBody = true
        if (S[k] === '{') stmts = P.list(k + 1, P.match(k))
        else {
          const e = P.simpleEnd(k, S.length)
          stmts = [{ t: 'jump', kind: 'return', text: 'return ' + C.slice(k, e).trim(), s: P.line(k), e: P.lastLine(k, e) }]
        }
        break
      }
      if (S[j] === '{') { hasBody = true; stmts = P.list(j + 1, P.match(j)); break }
      if (S[j] === ';') break // 추상 · 인터페이스 메서드
    }
  }

  const ex = B.seq(stmts, [{ from: startId }], { brk: null, cont: null, catches: null })
  B.nodes.push({ id: B.endId, kind: 'end', type: 'END', label: hasBody ? '함수 종료' : '본문 없음 (인터페이스 · 추상 메서드)', sub: `L${fn.end}`, start: fn.end, end: fn.end, code: '', stmts: [] })
  B.link(ex, B.endId)
  return { nodes: B.nodes, edges: B.edges }
}

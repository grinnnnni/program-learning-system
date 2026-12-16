// 문법 학습용 함수 흐름도: 함수 하나의 제어 구조(if · 반복 · switch · try · return · throw)를
// 순서도로 바꾼다. 업로드한 어떤 Java / JS / TS 함수에도 쓸 수 있도록 중괄호 기반으로 구문을 읽는다.
// (코드를 실행하지 않는다. 문자열 · 주석은 mask()로 지운 뒤 구조만 본다)
import type { FlowEdgeSpec, FlowNodeSpec } from '../common/FlowCanvas.tsx'
import { mask } from './analyzer.ts'
import { parsePythonSymbol, pythonHasTopCode } from './syntaxFlowPy.ts'
import type { CodeSymbol, SourceFile } from './types.ts'

const isPython = (file: SourceFile) => file.language === 'python'

export type SyntaxKind =
  | 'start' | 'end' | 'statement' | 'call' | 'output'
  | 'if' | 'for' | 'foreach' | 'while' | 'do' | 'switch'
  | 'try' | 'catch' | 'finally' | 'return' | 'throw' | 'break' | 'continue'
  | 'iterate' | 'callback' | 'define'

export interface SStmt { text: string; s: number; e: number }
export interface SNode extends FlowNodeSpec { kind: SyntaxKind; start: number; end: number; code: string; /** 이 단계에 들어 있는 문장(또는 조건식) */ stmts: SStmt[]; /** 말풍선 첫 줄 설명 (콜백 반복 · 정의 등) */ note?: string; /** 이 단계가 정의하거나 호출하는 안쪽 함수 (본문 흐름도로 들어갈 수 있다) */ locals?: { id: string; name: string }[] }
export interface SyntaxFlow { nodes: SNode[]; edges: FlowEdgeSpec[] }

/** 문법 흐름도를 만들 수 있는 심볼 종류 */
export const FN_KINDS = new Set(['method', 'constructor', 'function', 'component', 'hook', 'jsfunction'])

/** 함수 밖(파일 최상위)에서 바로 실행되는 코드를 가짜 함수 하나로 다룬다 */
export const TOP_SUFFIX = '#top'
export const isTopSymbol = (s: CodeSymbol) => s.id.endsWith(TOP_SUFFIX)

/** JS 문법으로 읽을 파일: .js · .ts 와 <script>를 품은 화면 파일(.html · .jsp · .vue …) */
export const isJsLike = (file: SourceFile) => file.language === 'javascript' || file.language === 'typescript' || /\.(html?|jsp|jspf|vue|svelte|ejs|hbs|php)$/i.test(file.path)

const isHtml = (file: SourceFile) => /\.html?$/i.test(file.path)

/** HTML의 <script> 본문만 남기고 나머지(마크업 · 외부 · JSON 스크립트)는 공백으로 바꾼 줄들 (줄 · 칸 위치 유지) */
const scriptCache = new WeakMap<string[], string[]>()
function scriptOnly(lines: string[]): string[] {
  const hit = scriptCache.get(lines)
  if (hit) return hit
  const src = lines.join('\n')
  let out = src.replace(/[^\n]/g, ' ')
  for (const m of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = m[1]
    if (/\bsrc\s*=/i.test(attrs)) continue
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]
    if (type && !/^(text\/javascript|application\/javascript|module|text\/babel)$/i.test(type)) continue
    const from = m.index + m[0].indexOf('>') + 1
    out = out.slice(0, from) + m[2] + out.slice(from + m[2].length)
  }
  const res = out.split('\n')
  scriptCache.set(lines, res)
  return res
}

/** JS / TS 파일(또는 HTML의 <script>)에 함수 밖 실행 코드가 있으면 '파일 최상위 코드' 심볼을 돌려준다 */
export function topLevelSymbol(file: SourceFile, fns: CodeSymbol[]): CodeSymbol | null {
  // CSS: 함수가 없으므로 파일 전체(규칙이 적용되는 순서)를 흐름도 하나로 본다
  if (/\.(css|scss|less)$/i.test(file.path)) {
    if (!file.content.includes('{')) return null
    return { id: file.path + TOP_SUFFIX, kind: 'function', name: '스타일 규칙 (위에서 아래로 적용)', file: file.path, start: 1, end: file.lines.length, layer: file.layer, annotations: [], params: '' }
  }
  // Python: 함수 · 클래스 밖의 코드(app = FastAPI() · app.include_router(…) 등)
  if (isPython(file)) {
    if (!pythonHasTopCode(file)) return null
    return { id: file.path + TOP_SUFFIX, kind: 'function', name: '파일 최상위 코드', file: file.path, start: 1, end: file.lines.length, layer: file.layer, annotations: [], params: '' }
  }
  const html = isHtml(file)
  if (file.language !== 'javascript' && file.language !== 'typescript' && !html) return null
  const bare = html ? mask(scriptOnly(file.lines), { backtick: true }).bare : mask(file.lines, { backtick: true }).bare
  const inFn = (l: number) => fns.some((f) => l >= f.start && l <= f.end)
  const has = bare.some((t, i) => {
    const x = t.trim()
    return !!x && !inFn(i + 1) && !/^(import\b|export\s+(type|interface)\b|[})\]]+[;,)]*$)/.test(x)
  })
  if (!has) return null
  return { id: file.path + TOP_SUFFIX, kind: 'function', name: '파일 최상위 코드', file: file.path, start: 1, end: file.lines.length, layer: file.layer, annotations: [], params: '' }
}

/** 함수 안에서 정의한 함수(const f = () => {…} · function f() {…})를 가리키는 가짜 심볼 id 구분자: 부모id#local@줄:칸 */
export const LOCAL_SEP = '#local@'
export const isLocalSymbol = (s: CodeSymbol) => s.id.includes(LOCAL_SEP)

/** 요소마다 콜백을 실행하는 배열 · 컬렉션 메서드 */
const ITER = new Set(['forEach', 'map', 'filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'reduce', 'reduceRight', 'flatMap', 'sort', 'forEachOrdered', 'removeIf', 'replaceAll', 'anyMatch', 'allMatch', 'noneMatch', 'peek'])

type EdgeKind = NonNullable<FlowEdgeSpec['kind']>
type Stmt =
  | { t: 'simple'; text: string; s: number; e: number }
  | { t: 'if'; cond: string; s: number; e: number; then: Stmt[]; els: Stmt[] | null }
  | { t: 'loop'; kind: 'for' | 'foreach' | 'while'; head: string; s: number; e: number; body: Stmt[] }
  | { t: 'do'; cond: string; s: number; e: number; body: Stmt[] }
  | { t: 'try'; s: number; e: number; body: Stmt[]; catches: { param: string; s: number; e: number; body: Stmt[] }[]; fin: { s: number; e: number; body: Stmt[] } | null }
  | { t: 'switch'; expr: string; s: number; e: number; cases: { label: string; arrow: boolean; s: number; body: Stmt[] }[] }
  | { t: 'case'; label: string; arrow: boolean; s: number }
  | { t: 'jump'; kind: 'return' | 'throw' | 'break' | 'continue'; text: string; s: number; e: number; implicit?: boolean }
  /** 호출 인자로 넘긴 콜백(화살표 함수 · 람다 · function)의 본문. iter면 요소마다 반복 */
  | { t: 'cb'; iter: boolean; method: string; head: string; s: number; e: number; body: Stmt[]; expr?: boolean }
  /** 중첩 함수 · 클래스 선언: 정의만 하고 지금 실행하지 않는다 */
  | { t: 'def'; text: string; what: string; s: number; e: number; /** 함수면 시작 위치(매개변수 · function 키워드)와 이름. 조건부 함수(c ? f : g)는 갈래마다 하나 */ locs?: Loc[] }
interface Loc { line: number; col: number; end: number; name: string; params: string }

/** 안쪽 함수 이름 'small (far 참일 때)' → 호출할 때 쓰는 이름 'small' */
export const localBase = (name: string) => name.replace(/\s.*$/, '')
/** 화면 표시용: 'small (far 참일 때)' → 'small() (far 참일 때)', 'place' → 'place()' */
export const fnTitle = (name: string, params = '') => name.includes(' ') ? name.replace(' ', `(${params}) `) : `${name}(${params})`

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

  /** 문자 위치 → 그 줄 안의 칸(0-based) */
  col(pos: number) { return pos - this.starts[this.line(pos) - this.base] }

  /** k에서 함수 식이 시작하면(async? function(…) · (…) => · x =>) 매개변수와 본문 시작 위치 */
  fnExpr(k: number, b: number): { ps: number; params: string; body: number } | null {
    const S = this.S
    k = this.ws(k)
    let p = k
    if (this.word(p, 'async')) p = this.ws(p + 5)
    if (this.word(p, 'function')) {
      const q = S.indexOf('(', p)
      if (q < 0 || q >= b) return null
      const r = this.match(q)
      const x = this.bodyAt(r + 1, b)
      return x >= 0 && S[x] === '{' ?{ ps: k, params: this.text(q + 1, r).trim(), body: x } : null
    }
    let pe: number
    let params: string
    if (S[p] === '(') { pe = this.match(p) + 1; params = this.text(p + 1, pe - 1) }
    else {
      let x = p
      while (isWord(S[x])) x++
      if (x === p || /^\d/.test(S[p])) return null
      pe = x
      params = this.text(p, x)
    }
    let x = this.ws(pe)
    if (S[x] === ':') { // TS 반환 타입
      let d = 0
      for (; x < b; x++) {
        const c = S[x]
        if (OPEN.includes(c)) d++
        else if (CLOSE.includes(c)) { if (d === 0) return null; d-- }
        else if (d === 0 && S.startsWith('=>', x)) break
      }
    }
    if (!S.startsWith('=>', x)) return null
    return { ps: k, params: params.replace(/\s+/g, ' ').trim(), body: this.ws(x + 2) }
  }

  /** 식의 끝: 깊이 0의 ',' · ';' · 닫는 괄호, 또는 JS 줄바꿈 문장 끝 */
  exprEnd(k: number, end: number) {
    const S = this.S
    const se = this.simpleEnd(k, end)
    let d = 0
    let t = 0
    for (let x = k; x < se; x++) {
      const c = S[x]
      if (OPEN.includes(c)) d++
      else if (CLOSE.includes(c)) { if (d === 0) return x; d-- }
      else if (d === 0 && (c === ',' || c === ';')) return x
      else if (d === 0 && c === '?' && S[x + 1] !== '.' && S[x + 1] !== '?' && S[x - 1] !== '?') t++
      else if (d === 0 && c === ':') { if (t === 0) return x; t-- }
    }
    return se
  }

  /** 깊이 0에서 처음 나오는 대입 '=' (==, =>, <=, >=, != 제외) */
  assignAt(a: number, b: number) {
    const S = this.S
    let d = 0
    for (let x = a; x < b; x++) {
      const c = S[x]
      if (OPEN.includes(c)) d++
      else if (CLOSE.includes(c)) d--
      else if (d === 0 && c === '=' && S[x + 1] !== '=' && S[x + 1] !== '>' && !'=!<>+-*/%&|^?'.includes(S[x - 1])) return x
    }
    return -1
  }

  /**
   * JS 선언 · 대입문: const a = …, b = () => {…} 를 선언 하나씩 나눈다.
   * 값이 함수인 선언은 지금 실행하지 않으므로 '함수 정의'로, 나머지는 보통 문장(안의 콜백 펼침)으로.
   */
  declaration(i: number, end: number): { list: Stmt[]; next: number } | null {
    if (!this.js) return null
    const S = this.S
    let k = i
    if (this.word(k, 'export')) k = this.ws(k + 6)
    const kw = ['const', 'let', 'var'].find((w) => this.word(k, w))
    if (kw) k = this.ws(k + kw.length)
    if (kw && this.word(k, 'enum')) return null
    const e = this.simpleEnd(i, end)
    const parts: [number, number][] = []
    if (kw) {
      let d = 0
      let a = k
      for (let j = k; j < e; j++) {
        const c = S[j]
        if (OPEN.includes(c)) d++
        else if (CLOSE.includes(c)) d--
        else if (c === ',' && d === 0) { parts.push([a, j]); a = j + 1 }
      }
      parts.push([a, e])
    } else {
      // 대입문 a.b = function … / x = () => … 만 다룬다
      if (!/^[\w$]+(?:\s*\.\s*[\w$]+)*\s*=(?![=>])/.test(S.slice(i, Math.min(e, i + 200)))) return null
      const eq = this.assignAt(i, e)
      if (eq < 0 || !this.fnExpr(eq + 1, e)) return null
      parts.push([i, e])
    }

    const out: Stmt[] = []
    parts.forEach(([a, b], n) => {
      a = this.ws(a)
      if (a >= b) return
      const eq = this.assignAt(a, b)
      const name = (eq < 0 ? this.text(a, b) : this.text(a, eq)).replace(/:[\s\S]*$/, '').replace(/\s+/g, ' ').trim()
      const f = eq < 0 ? null : this.fnExpr(eq + 1, b)
      if (f && S.slice(this.ws(eq + 1), b).trim()) {
        const fe = S[f.body] === '{' ? this.match(f.body) + 1 : this.exprEnd(f.body, b)
        if (fe >= b - 1 || S.slice(fe, b).trim().replace(/[;,]/g, '') === '') {
          out.push({ t: 'def', what: '함수', text: `${name}(${f.params})`, s: this.line(a), e: this.lastLine(a, b),
            locs: [{ line: this.line(f.ps), col: this.col(f.ps), end: this.lastLine(a, b), name: name.replace(/^.*\./, ''), params: f.params }] })
          return
        }
      }
      // 조건에 따라 고르는 함수: x = cond ? (p) => … : () => …
      if (eq > 0) {
        // 깊이 0의 삼항 '?' (a?.b · a ?? b 는 제외)
        let qm = -1
        for (let x = eq + 1, d = 0; x < b; x++) {
          const c = S[x]
          if (OPEN.includes(c)) d++
          else if (CLOSE.includes(c)) d--
          else if (d === 0 && S.startsWith('=>', x)) break // 화살표 함수 본문 안의 ?는 그 함수의 것
          else if (d === 0 && c === '?' && S[x + 1] !== '.' && S[x + 1] !== '?' && S[x - 1] !== '?') { qm = x; break }
        }
        if (qm > 0) {
          const qa = qm + 1 // 참 갈래 시작
          const colon = this.exprEnd(qa, b) // 참 갈래 끝(깊이 0의 ':')
          if (S[colon] === ':') {
            const cond = squash(this.text(eq + 1, qa - 1), 20)
            const base = name.replace(/^.*\./, '')
            const fa = this.fnExpr(qa, colon)
            const fb = this.fnExpr(colon + 1, b)
            if (fa || fb) {
              const locs: Loc[] = []
              if (fa) locs.push({ line: this.line(fa.ps), col: this.col(fa.ps), end: this.lastLine(qa, colon), name: `${base} (${cond} 참일 때)`, params: fa.params })
              if (fb) locs.push({ line: this.line(fb.ps), col: this.col(fb.ps), end: this.lastLine(colon + 1, b), name: `${base} (${cond} 거짓일 때)`, params: fb.params })
              out.push({ t: 'def', what: '함수', text: `${name} = ${cond} ? ${fa ? '함수' : '값'} : ${fb ? '함수' : '값'}`, s: this.line(a), e: this.lastLine(a, b), locs })
              return
            }
          }
        }
      }
      const from = n === 0 ? i : a
      const cbs = this.callbacks(from, b)
      if (cbs.length) out.push(...cbs)
      else out.push({ t: 'simple', text: this.text(from, b).trim(), s: this.line(from), e: this.lastLine(from, b) })
    })
    return { list: out, next: e }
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

  /** 매개변수 괄호 뒤 x부터 본문 시작('{' 또는 '=>') 위치. ';'를 만나거나 못 찾으면 -1.
   *  TS 반환 타입의 객체 타입 `: { a: string } | null {` 은 본문이 아니므로 건너뛴다 */
  bodyAt(x: number, b: number) {
    const S = this.S
    let prev = ')'
    for (; x < b; x++) {
      const c = S[x]
      if (/\s/.test(c)) continue
      if (c === ';') return -1
      if (S.startsWith('=>', x)) return x
      if (c === '{') {
        if (!':|&<,('.includes(prev)) return x
        x = this.match(x) // 타입 자리의 { … } (객체 타입)
        prev = '}'
        continue
      }
      if (c === '(' || c === '[') { x = this.match(x); prev = ')'; continue }
      prev = c
    }
    return -1
  }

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
        // d++ · i-- 처럼 증감 연산자로 끝나면 문장이 끝난 것으로 본다
        if (prev && (/(\+\+|--)$/.test(prev) || !/[=+\-*/%&|^!<>?:,.([{]$/.test(prev)) && !/^[.?:&|+\-*/%=>,]/.test(nx)) return j // 다음 줄의 else는 if 쪽에서 이어 읽는다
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

    const def = this.definition(i, end)
    if (def) return def
    const dec = this.declaration(i, end)
    if (dec) return dec

    for (const kw of ['return', 'throw', 'break', 'continue'] as const) {
      if (!this.word(i, kw)) continue
      const e = this.simpleEnd(i, end)
      const jump: Stmt = { t: 'jump', kind: kw, text: this.text(i, e), s: this.line(i), e: this.lastLine(i, e) }
      return { list: [...(kw === 'return' ? this.callbacks(i, e) : []), jump], next: e }
    }

    const e = this.simpleEnd(i, end)
    const txt = this.text(i, e).trim()
    if (!txt) return { list: [], next: e + 1 }
    const cbs = this.callbacks(i, e)
    if (cbs.length) return { list: cbs, next: e }
    return { list: [{ t: 'simple', text: txt, s: this.line(i), e: this.lastLine(i, e) }], next: e }
  }

  /** JS 중첩 함수 · 클래스 · 인터페이스 선언(export 포함): 본문은 지금 실행되지 않으므로 상자 하나로 */
  definition(i: number, end: number): { list: Stmt[]; next: number } | null {
    if (!this.js) return null
    const S = this.S
    let k = i
    if (this.word(k, 'export')) { k = this.ws(k + 6); if (this.word(k, 'default')) k = this.ws(k + 7) }
    for (const w of ['declare', 'abstract', 'async']) if (this.word(k, w)) k = this.ws(k + w.length)
    const kw = ['function', 'class', 'interface', 'enum'].find((w) => this.word(k, w))
    if (!kw) return null
    const what = kw === 'function' ? '함수' : kw === 'interface' ? '인터페이스' : kw === 'enum' ? '열거형' : '클래스'
    let b = k + kw.length
    if (kw === 'function') {
      const q = S.indexOf('(', b)
      if (q < 0 || q >= end) return null
      b = this.match(q) + 1
    }
    b = this.bodyAt(b, end)
    if (b < 0 || S[b] !== '{') return null
    const j = this.match(b)
    const head = this.text(i, b).replace(/\s+/g, ' ').trim()
    const nm = kw === 'function' ? /function\s*\*?\s*([\w$]+)/.exec(S.slice(k, b))?.[1] : undefined
    const f = nm ? this.fnExpr(k, j + 1) : null
    const locs = nm && f ? [{ line: this.line(f.ps), col: this.col(f.ps), end: this.line(j), name: nm, params: f.params }] : undefined
    return { list: [{ t: 'def', text: head, what, s: this.line(i), e: this.line(j), locs }], next: j + 1 }
  }

  /** 문장 [i, e) 안에서 호출 인자로 넘긴 콜백(본문이 있는 함수)을 실행 순서대로 찾는다 */
  callbacks(i: number, e: number): Stmt[] {
    const S = this.S
    const arrow = this.js ? '=>' : '->'
    const out: Stmt[] = []
    const stack: number[] = []
    let j = i
    while (j < e) {
      const c = S[j]
      if (OPEN.includes(c)) { stack.push(j); j++; continue }
      if (CLOSE.includes(c)) { stack.pop(); j++; continue }
      const top = stack[stack.length - 1]
      if (top === undefined || S[top] !== '(') { j++; continue }

      // 콜백: (a, b) => { … } · x -> { … } · function (x) { … }
      let headEnd = -1
      let paramsStart = -1
      const isArrow = S.startsWith(arrow, j)
      if (isArrow) {
        let k = j - 1
        while (k > top && /\s/.test(S[k])) k--
        if (S[k] === ')') {
          let d = 0
          for (; k > top; k--) { if (S[k] === ')') d++; else if (S[k] === '(') { d--; if (d === 0) break } }
        } else while (k > top + 1 && isWord(S[k - 1])) k--
        const a = /\basync\s*$/.exec(S.slice(top + 1, k))
        paramsStart = a ? top + 1 + a.index : k
        headEnd = j + 2
      } else if (this.js && this.word(j, 'function')) {
        const q = S.indexOf('(', j)
        if (q > 0 && q < e) { paramsStart = j; headEnd = this.match(q) + 1 }
      }
      if (headEnd < 0) { j++; continue }

      const method = /([\w$]+)\s*$/.exec(S.slice(Math.max(i, top - 60), top))?.[1] ?? ''
      const iter = ITER.has(method)
      const head = (out.length === 0 ? this.text(i, headEnd) : `….${method}(${this.text(paramsStart, headEnd)}`).trim().replace(/^return\s+/, '')
      const k = this.ws(headEnd)
      if (S[k] === '{') {
        const bEnd = this.match(k)
        out.push({ t: 'cb', iter, method, head, s: this.line(paramsStart), e: this.line(bEnd), body: this.list(k + 1, bEnd) })
        j = bEnd + 1
        continue
      }
      if (iter && isArrow) {
        // 식 본문: 콜백 인자의 끝(깊이 0의 ',' 또는 닫는 괄호)까지가 반환값
        let d = 0
        let x = k
        for (; x < e; x++) {
          const ch = S[x]
          if (OPEN.includes(ch)) d++
          else if (CLOSE.includes(ch)) { if (d === 0) break; d-- }
          else if (ch === ',' && d === 0) break
        }
        const body = this.text(k, x).trim()
        if (body) {
          const inner = this.callbacks(k, x)
          out.push({ t: 'cb', iter, method, head, expr: true, s: this.line(paramsStart), e: this.lastLine(k, x),
            body: [...inner, { t: 'jump', kind: 'return', text: body, implicit: true, s: this.line(k), e: this.lastLine(k, x) }] })
        }
        j = x
        continue
      }
      j = headEnd
    }
    return out
  }
}

// ---------------------------------------------------------------------------
// 순서도 만들기
// ---------------------------------------------------------------------------
interface Pend { from: string; kind?: EdgeKind; label?: string }
interface Ctx { brk: Pend[] | null; cont: string | null; catches: string[] | null; /** 콜백 안의 return이 가는 곳 */ ret?: { list: Pend[]; label: string } | null }

/** 콜백 메서드별 [반복 간선 이름, 설명] */
function iterInfo(method: string): [string, string] {
  switch (method) {
    case 'sort': return ['비교마다', 'sort(): 두 요소(a, b)를 비교할 때마다 콜백을 실행해 순서를 정한다. 결과가 음수면 a가 앞, 양수면 b가 앞. 원래 배열이 바뀐다.']
    case 'map': return ['요소마다', 'map(): 요소를 하나씩 꺼내 콜백을 실행하고, 콜백이 돌려준 값들로 새 배열을 만든다.']
    case 'filter': return ['요소마다', 'filter(): 요소를 하나씩 꺼내 콜백을 실행하고, 결과가 true인 요소만 모아 새 배열을 만든다.']
    case 'flatMap': return ['요소마다', 'flatMap(): 요소마다 콜백이 돌려준 배열을 한 겹 펼쳐 이어 붙인 새 배열을 만든다.']
    case 'some': case 'anyMatch': return ['요소마다', method + '(): 요소마다 콜백을 실행하다가 true가 하나라도 나오면 바로 멈추고 true를 돌려준다. 끝까지 없으면 false.']
    case 'every': case 'allMatch': return ['요소마다', method + '(): 요소마다 콜백을 실행하다가 false가 나오면 바로 멈추고 false를 돌려준다. 모두 true면 true.']
    case 'noneMatch': return ['요소마다', 'noneMatch(): 콜백 결과가 하나도 true가 아니면 true를 돌려준다.']
    case 'find': case 'findLast': return ['요소마다', method + '(): 콜백 결과가 true인 첫 요소를 찾으면 바로 멈추고 그 요소를 돌려준다. 없으면 undefined.']
    case 'findIndex': case 'findLastIndex': return ['요소마다', method + '(): 콜백 결과가 true인 첫 요소의 위치(번호)를 돌려준다. 없으면 -1.']
    case 'reduce': case 'reduceRight': return ['요소마다', method + '(): 요소를 하나씩 꺼내 「지금까지의 누적값」과 함께 콜백을 실행하고, 콜백이 돌려준 값이 다음 누적값이 된다.']
    default: return ['요소마다', method + '(): 배열(컬렉션)의 요소를 하나씩 꺼내 콜백 본문을 실행한다. 요소 수만큼 반복한다.']
  }
}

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
  start: 'START', end: 'END', statement: 'PROCESS', call: 'FUNCTION', output: 'PRINT', iterate: 'LOOP', callback: 'FUNCTION', define: 'PROCESS',
  if: 'CONDITION', for: 'LOOP', foreach: 'LOOP', while: 'LOOP', do: 'LOOP', switch: 'CONDITION',
  try: 'TRY', catch: 'EXCEPTION', finally: 'PROCESS', return: 'RETURN', throw: 'ERROR', break: 'PROCESS', continue: 'PROCESS',
}

class Builder {
  nodes: SNode[] = []
  edges: FlowEdgeSpec[] = []
  endId = ''
  private lines: string[]
  private owner: string
  /** Python이면 catch → except, switch → match 로 표시 */
  py = false

  constructor(lines: string[], owner: string) { this.lines = lines; this.owner = owner }

  /** 안쪽 함수 정의 상자: 이어진 정의(const X = …, Y = …)는 상자 하나로 */
  defs(list: Extract<Stmt, { t: 'def' }>[], cur: Pend[]): Pend[] {
    const s = list[0].s
    const e = list[list.length - 1].e
    const names = list.map((d) => squash(d.text.replace(/\{$/, ''), list.length > 1 ? 24 : 38))
    const label = list.length > 1
      ? `함수 정의: ${names.slice(0, 3).join(', ')}${list.length > 3 ? ` 외 ${list.length - 3}개` : ''}`
      : `${list[0].what} 정의: ${names[0]}`
    const D = this.add('define', label, s, e, `정의만 함 · 호출될 때 실행 · ${s === e ? `L${s}` : `L${s}-${e}`}`, list.map((d) => ({ text: d.text, s: d.s, e: d.e })))
    const n = this.nodes[this.nodes.length - 1]
    const locals = list.flatMap((d) => d.locs ?? []).map((l) => ({ id: `${this.owner}${LOCAL_SEP}${l.line}:${l.col}`, name: l.name }))
    if (locals.length) n.locals = locals
    n.note = `${list.length > 1 ? '함수들을' : list[0].what === '열거형' ? '열거형을' : list[0].what + '를'} 만들어 이름에 담아 두기만 하고, 본문은 지금 실행하지 않는다. 나중에 ${locals[0] ? localBase(locals[0].name) : '이름'}(…)처럼 호출할 때 실행된다.${locals.length ? ' 상자를 고른 뒤 위의 「본문 흐름 보기」로 안쪽 흐름을 볼 수 있다.' : ''}`
    this.link(cur, D)
    return [{ from: D }]
  }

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
    let dbuf: Extract<Stmt, { t: 'def' }>[] = []
    const flush = () => {
      if (dbuf.length) { cur = this.defs(dbuf, cur); dbuf = [] }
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
      if (st.t === 'def') {
        if (buf.length || dbuf.length >= 6) flush()
        dbuf.push(st)
        continue
      }
      if (st.t === 'simple') {
        if (dbuf.length || (buf.length && (buf.length >= 4 || simpleKind(buf[0].text) !== simpleKind(st.text)))) flush()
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
        const c = this.add('if', squash(st.cond, 40), st.s, st.s, undefined, [{ text: st.cond, s: st.s, e: st.s }])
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
        const catchIds = st.catches.map((c) => this.add('catch', this.py ? `except ${squash(c.param || '(모든 예외)', 34)}` : `catch (${squash(c.param || '오류', 34)})`, c.s, c.s))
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
        const W = this.add('switch', this.py ? `match ${squash(st.expr, 36)}` : `switch (${squash(st.expr, 36)})`, st.s, st.s, undefined, [{ text: st.expr, s: st.s, e: st.s }])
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
      case 'def':
        return this.defs([st], cur)
      case 'cb': {
        const lines = st.s === st.e ? `L${st.s}` : `L${st.s}-${st.e}`
        const label = squash(st.head, 40) + (st.expr ? ' …' : ' { … }')
        const ret: Pend[] = []
        if (st.iter) {
          const [each, note] = iterInfo(st.method)
          const L = this.add('iterate', label, st.s, st.s, `${st.method} 콜백 · ${each} 실행 · ${lines}`)
          this.nodes[this.nodes.length - 1].note = note
          this.link(cur, L)
          const ex = this.seq(st.body, [{ from: L, kind: 'true', label: each }], { brk: null, cont: null, catches: ctx.catches, ret: { list: ret, label: '다음 요소로' } })
          this.link([...ex, ...ret].map((p) => ({ ...p, kind: p.kind === 'true' || p.kind === 'false' ? p.kind : 'loop' as const })), L)
          return [{ from: L, kind: 'false', label: '모든 요소 처리 후' }]
        }
        const K = this.add('callback', label, st.s, st.s, `콜백 함수 · 호출될 때 실행 · ${lines}`)
        this.nodes[this.nodes.length - 1].note = `${st.method || '함수'}()에 인자로 넘겨준 함수(콜백). 지금 바로 실행되지 않고, ${st.method || '그 함수'}()가 나중에 불러 줄 때(클릭 이벤트, 서버 응답 도착 등) 본문이 실행된다.`
        this.link(cur, K)
        const ex = this.seq(st.body, [{ from: K, label: '콜백 실행' }], { brk: null, cont: null, catches: null, ret: { list: ret, label: '콜백 끝' } })
        return [...ex, ...ret]
      }
      case 'jump': {
        if (st.kind === 'return') {
          const R = this.add('return', squash(st.implicit ? '→ ' + st.text : st.text), st.s, st.e, undefined, [{ text: st.text, s: st.s, e: st.e }])
          if (st.implicit) this.nodes[this.nodes.length - 1].note = '화살표 함수 본문이 식 하나뿐이면 return을 쓰지 않아도 그 식의 값을 바로 돌려준다.'
          this.link(cur, R)
          if (ctx.ret) { ctx.ret.list.push({ from: R, label: ctx.ret.label }); return [] }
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

interface Parsed { P?: Parser; stmts: Stmt[]; hasBody: boolean; local: { params: string } | null }

/** 같은 파일을 여러 번 읽을 때(안쪽 함수 찾기) mask를 다시 하지 않는다 */
const maskCache = new WeakMap<string[], ReturnType<typeof mask>>()

/** 심볼의 본문을 구문 목록으로 읽는다 (보통 함수 · 파일 최상위 · 안쪽 함수) */
function parseSymbol(file: SourceFile, fn: CodeSymbol): Parsed {
  if (isPython(file)) {
    // Python은 들여쓰기로 블록을 읽는 별도 해석기 (syntaxFlowPy.ts). 안쪽 함수 id 끝의 '줄:칸'에서 줄만 쓴다
    const li = fn.id.lastIndexOf(LOCAL_SEP)
    const localLine = li >= 0 ? Number(fn.id.slice(li + LOCAL_SEP.length).split(':')[0]) || null : null
    const r = parsePythonSymbol(file, fn, { top: isTopSymbol(fn), localLine })
    return { stmts: r.stmts, hasBody: r.hasBody, local: localLine != null ? { params: r.params } : null }
  }
  const js = isJsLike(file)
  let masked = maskCache.get(file.lines)
  // HTML은 <script> 본문만 남기고 읽는다: 마크업 글자가 최상위 코드로 섞여 들어가지 않게
  if (!masked) { masked = isHtml(file) ? mask(scriptOnly(file.lines), { backtick: true }) : mask(file.lines, { backtick: js, html: /\.jsp$/i.test(file.path) }); maskCache.set(file.lines, masked) }
  const { code, bare } = masked
  const s0 = Math.max(1, fn.start)
  const e0 = Math.min(file.lines.length, Math.max(fn.end, fn.start))
  const S = bare.slice(s0 - 1, e0).join('\n')
  const C = code.slice(s0 - 1, e0).join('\n')
  const P = new Parser(S, C, s0, js)

  if (isTopSymbol(fn)) return { P, stmts: P.list(0, S.length), hasBody: true, local: null }

  // 안쪽 함수: id 끝의 '줄:칸'이 매개변수(또는 function 키워드) 시작 위치
  const li = fn.id.lastIndexOf(LOCAL_SEP)
  if (li >= 0) {
    const col = Number(fn.id.slice(li + LOCAL_SEP.length).split(':')[1]) || 0
    const f = P.fnExpr(col, S.length)
    if (!f) return { P, stmts: [], hasBody: false, local: { params: '' } }
    if (S[f.body] === '{') return { P, stmts: P.list(f.body + 1, P.match(f.body)), hasBody: true, local: { params: f.params } }
    const e = P.exprEnd(f.body, S.length)
    const body = C.slice(f.body, e).trim()
    return { P, stmts: [...P.callbacks(f.body, e), { t: 'jump', kind: 'return', text: body, implicit: true, s: P.line(f.body), e: P.lastLine(f.body, e) }], hasBody: true, local: { params: f.params } }
  }

  // 함수 본문 찾기: 첫 매개변수 괄호 다음의 '{' 또는 '=>'
  const arrowBody = (j: number): Parsed => {
    const k = P.ws(j + 2)
    if (S[k] === '{') return { P, stmts: P.list(k + 1, P.match(k)), hasBody: true, local: null }
    const e = P.simpleEnd(k, S.length)
    return { P, stmts: [{ t: 'jump', kind: 'return', text: C.slice(k, e).trim(), implicit: true, s: P.line(k), e: P.lastLine(k, e) }], hasBody: true, local: null }
  }
  const paren = S.indexOf('(')
  // 괄호 없는 매개변수 하나짜리 화살표 함수: const f = o => {…} (첫 '('는 본문 안의 if( 등)
  const bare1 = /^[^({;]*?[\w$]\s*=>/.exec(S)
  if (bare1 && (paren < 0 || bare1[0].length <= paren + 2)) return arrowBody(bare1[0].length - 2)
  if (paren >= 0) {
    // 반환 타입의 { … } 객체 타입은 건너뛴다. ';'가 먼저 나오면 본문 없는 추상 · 인터페이스 메서드
    const j = P.bodyAt(P.match(paren) + 1, S.length)
    if (j >= 0 && S.startsWith('=>', j)) return arrowBody(j)
    if (j >= 0) return { P, stmts: P.list(j + 1, P.match(j)), hasBody: true, local: null }
  }
  return { P, stmts: [], hasBody: false, local: null }
}

/** 구문 트리 안의 함수 정의(안쪽 함수)를 모두 찾는다. 콜백 · 조건 · 반복 안쪽까지 */
function defsIn(stmts: Stmt[], out: Extract<Stmt, { t: 'def' }>[] = []) {
  for (const st of stmts) {
    switch (st.t) {
      case 'def': if (st.locs?.length) out.push(st); break
      case 'if': defsIn(st.then, out); if (st.els) defsIn(st.els, out); break
      case 'loop': case 'do': case 'cb': defsIn(st.body, out); break
      case 'try': defsIn(st.body, out); st.catches.forEach((c) => defsIn(c.body, out)); if (st.fin) defsIn(st.fin.body, out); break
      case 'switch': st.cases.forEach((c) => defsIn(c.body, out)); break
    }
  }
  return out
}

/**
 * 함수 안에서 정의한 함수들(안쪽 함수)을 가짜 심볼로 돌려준다. owner = 바깥 함수 id.
 * 안쪽 함수 안의 안쪽 함수도 depth 단계까지 찾는다.
 */
export function localFunctions(file: SourceFile, fn: CodeSymbol, depth = 3): CodeSymbol[] {
  if (!isPython(file) && (!isJsLike(file) || isTopSymbol(fn) && file.language !== 'javascript' && file.language !== 'typescript')) return []
  const out: CodeSymbol[] = []
  for (const d of defsIn(parseSymbol(file, fn).stmts)) {
    for (const loc of d.locs!) {
      const sym: CodeSymbol = { id: `${fn.id}${LOCAL_SEP}${loc.line}:${loc.col}`, kind: 'function', name: loc.name, file: file.path, start: loc.line, end: Math.max(loc.line, loc.end), layer: fn.layer, owner: fn.id, annotations: [], params: loc.params }
      out.push(sym)
      if (depth > 1) out.push(...localFunctions(file, sym, depth - 1))
    }
  }
  return out
}

/**
 * 심볼(함수 · 메서드 · 컴포넌트 · 안쪽 함수)의 순서도.
 * locals: 이 파일의 안쪽 함수 목록. 주면 그 함수를 호출하는 단계에 '본문 흐름 보기' 연결을 단다.
 */
// ---------------------------------------------------------------------------
// CSS: 함수가 없으므로 "규칙이 위에서 아래로 적용되는 순서"를 흐름도로 그린다.
// 규칙(선택자 { … })은 차례로, @media는 조건(◇: 맞으면 안의 규칙 적용 · 아니면 건너뜀), @keyframes · @font-face는 정의.
// ---------------------------------------------------------------------------
export const isCssFile = (file: SourceFile) => /\.(css|scss|less)$/i.test(file.path)

interface CssItem { kind: 'rule' | 'cond' | 'def' | 'stmt'; head: string; s: number; e: number; decls: number; body: CssItem[] }

function parseCss(lines: string[]): CssItem[] {
  const blankOut = (t: string) => t.replace(/[^\n]/g, ' ')
  // 주석 지우기 (/* */, SCSS · LESS의 // — url(http://…)의 //는 남김). 위치는 유지
  const T = lines.join('\n').replace(/\/\*[\s\S]*?\*\//g, blankOut).split('\n').map((l) => l.replace(/(^|[^:])\/\/.*$/, blankOut)).join('\n')
  const starts = [0]
  for (let k = 0; k < T.length; k++) if (T[k] === '\n') starts.push(k + 1)
  const lineAt = (pos: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= pos) lo = m; else hi = m - 1 } return lo + 1 }
  let i = 0
  const skipStr = (q: string) => { i++; while (i < T.length && T[i] !== q) { if (T[i] === '\\') i++; i++ } }
  const block = (): CssItem[] => {
    const out: CssItem[] = []
    while (i < T.length) {
      while (i < T.length && /\s/.test(T[i])) i++
      if (i >= T.length) break
      if (T[i] === '}') { i++; break }
      const from = i
      let paren = 0
      while (i < T.length && !(paren === 0 && (T[i] === '{' || T[i] === ';' || T[i] === '}'))) {
        if (T[i] === '"' || T[i] === "'") skipStr(T[i])
        else if (T[i] === '(') paren++
        else if (T[i] === ')') paren--
        i++
      }
      const head = T.slice(from, i).replace(/\s+/g, ' ').trim()
      if (T[i] === ';' || T[i] === '}' || i >= T.length) {
        if (T[i] === ';') i++
        // 규칙 밖의 문장: @import · $변수 등. 규칙 안의 선언(색: 값)은 세기만 한다
        if (head) out.push({ kind: 'stmt', head, s: lineAt(from), e: lineAt(Math.max(from, i - 1)), decls: 0, body: [] })
        continue
      }
      i++ // '{'
      const inner = block()
      const s = lineAt(from)
      const e = lineAt(Math.max(from, i - 1))
      const decls = inner.filter((x) => x.kind === 'stmt').length
      const nested = inner.filter((x) => x.kind !== 'stmt')
      if (/^@(media|supports|container)\b/i.test(head)) out.push({ kind: 'cond', head, s, e, decls, body: nested })
      else if (/^@(keyframes|-webkit-keyframes|font-face|page|property|counter-style|mixin|function)\b/i.test(head)) out.push({ kind: 'def', head, s, e, decls, body: [] })
      else {
        out.push({ kind: 'rule', head, s, e, decls, body: [] })
        // SCSS · LESS 중첩 규칙: 바깥 규칙 다음에 차례로 적용되는 규칙으로 펼친다
        out.push(...nested)
      }
    }
    return out
  }
  return block()
}

function buildCssFlow(file: SourceFile, fn: CodeSymbol): SyntaxFlow {
  const B = new Builder(file.lines, fn.id)
  const items = parseCss(file.lines)
  const startId = B.add('start', `${file.name} 스타일 적용`, 1, 1, '위에서 아래로 차례로 적용 (뒤의 규칙이 앞을 덮어씀)')
  const RULE_NOTE = '선택자에 맞는 요소에 { } 안의 속성을 적용한다. 같은 요소에 여러 규칙이 맞으면 더 구체적인 선택자가, 같으면 뒤에 오는 규칙이 이긴다.'
  // 구역 제목: 줄 맨 앞에서 시작하는 /* … */ 주석 (예: /* ---------- 흐름도 노드 ---------- */)
  const sections: { line: number; title: string }[] = []
  {
    const src = file.lines.join('\n')
    for (const m of src.matchAll(/\/\*([\s\S]*?)\*\//g)) {
      const before = src.lastIndexOf('\n', m.index) + 1
      if (src.slice(before, m.index).trim()) continue // 줄 중간의 주석은 제목이 아님
      const title = m[1].split('\n').map((x) => x.replace(/[-=*#~_]{2,}/g, ' ').trim()).find(Boolean)
      if (title) sections.push({ line: src.slice(0, m.index).split('\n').length, title: squash(title, 28) })
    }
  }
  const sectionBetween = (a: number, b: number) => sections.filter((x) => x.line > a && x.line < b).pop()
  const MAX_RULES = 12 // 구역 제목이 없을 때 한 상자에 묶는 규칙 수
  const span = (s: number, e: number) => (s === e ? `L${s}` : `L${s}-${e}`)

  const seq = (list: CssItem[], pend: Pend[], parentEnd: number): Pend[] => {
    let cur = pend
    let buf: CssItem[] = []
    let bufKind: CssItem['kind'] | null = null
    let title: string | null = null
    let lastEnd = parentEnd
    const flush = () => {
      if (!buf.length) return
      const s = buf[0].s
      const e = buf[buf.length - 1].e
      let id: string
      if (bufKind === 'rule') {
        const label = title ? `${title} · 규칙 ${buf.length}개` : buf.length > 1 ? `${squash(buf[0].head, 28)} 외 ${buf.length - 1}개 규칙` : `${squash(buf[0].head, 40)} { … }`
        id = B.add('statement', label, s, e, `${buf.reduce((n, r) => n + r.decls, 0)}개 속성 · ${span(s, e)}`,
          buf.map((r) => ({ text: `${r.head} { 속성 ${r.decls}개 }`, s: r.s, e: r.e })))
        B.nodes[B.nodes.length - 1].note = RULE_NOTE
      } else if (bufKind === 'def') {
        const names = buf.map((d) => d.head.replace(/^@[\w-]+\s*/, '') || d.head)
        const label = buf.length > 1 ? `정의: ${squash(names.slice(0, 3).join(', '), 34)}${buf.length > 3 ? ` 외 ${buf.length - 3}개` : ''}` : `${squash(buf[0].head, 40)} 정의`
        id = B.add('define', label, s, e, `정의만 함 · ${span(s, e)}`, buf.map((d) => ({ text: d.head, s: d.s, e: d.e })))
        const kf = buf.some((d) => /keyframes/i.test(d.head))
        const ff = buf.some((d) => /font-face/i.test(d.head))
        B.nodes[B.nodes.length - 1].note = kf && !ff
          ? '애니메이션 동작을 이름으로 등록만 한다. animation: 이름 … 을 쓴 규칙에서 실제로 움직인다.'
          : ff && !kf ? '웹 글꼴을 이름으로 등록만 한다. font-family로 그 이름을 쓴 곳에 적용된다.'
            : '애니메이션 · 글꼴 · 묶음을 이름으로 등록만 한다. 그 이름을 쓰는 규칙에서 적용된다.'
      } else {
        const imp = buf.every((x) => /^@(import|use|forward|charset)\b/i.test(x.head))
        const label = buf.length > 1 ? `${imp ? '불러오기' : '변수 · 설정'} ${buf.length}개: ${squash(buf[0].head, 26)} …` : squash(buf[0].head, 44)
        id = B.add(imp ? 'call' : 'statement', label, s, e, `${imp ? '다른 스타일 불러오기' : '변수 · 설정'} · ${span(s, e)}`, buf.map((x) => ({ text: x.head, s: x.s, e: x.e })))
        B.nodes[B.nodes.length - 1].note = imp ? '다른 CSS(또는 SCSS) 파일의 규칙을 이 자리에 불러온다.' : '이후 규칙에서 쓸 값(변수)이나 문서 설정을 정한다.'
      }
      B.link(cur, id)
      cur = [{ from: id }]
      buf = []
      bufKind = null
    }
    for (const it of list) {
      // 구역 제목(주석)이 나오면 새 상자로 나누고, 그 제목을 상자 이름으로 쓴다
      const sec = sectionBetween(lastEnd, it.s)
      if (sec) { flush(); title = sec.title }
      lastEnd = it.e
      if (it.kind === 'rule' || it.kind === 'def' || it.kind === 'stmt') {
        if (bufKind !== it.kind || (it.kind === 'rule' && !title && buf.length >= MAX_RULES)) flush()
        bufKind = it.kind
        buf.push(it)
        continue
      }
      flush()
      const cond = it.head.replace(/^@\w[\w-]*\s*/, '').trim() || it.head
      const c = B.add('if', squash(cond, 40), it.s, it.s, `${it.head.split(' ')[0]} · ${span(it.s, it.e)}`, [{ text: it.head, s: it.s, e: it.s }])
      B.nodes[B.nodes.length - 1].note = '조건(화면 너비 · 지원 기능 등)이 맞을 때만 안의 규칙을 적용하고, 맞지 않으면 건너뛴다.'
      B.link(cur, c)
      const thenEx = it.body.length ? seq(it.body, [{ from: c, kind: 'true', label: 'TRUE' }], it.s) : [{ from: c, kind: 'true' as const, label: 'TRUE' }]
      cur = [...thenEx, { from: c, kind: 'false', label: 'FALSE' }]
    }
    flush()
    return cur
  }
  const ex = seq(items, [{ from: startId }], 0)
  B.endId = 'n_end'
  const last = file.lines.length
  B.nodes.push({ id: B.endId, kind: 'end', type: 'END', label: '스타일 적용 끝', sub: `L${last}`, start: last, end: last, code: '', stmts: [] })
  B.link(ex, B.endId)
  return { nodes: B.nodes, edges: B.edges }
}

export function buildSyntaxFlow(file: SourceFile, fn: CodeSymbol, locals: CodeSymbol[] = []): SyntaxFlow {
  if (isCssFile(file)) return buildCssFlow(file, fn)
  const { stmts, hasBody, local } = parseSymbol(file, fn)
  const B = new Builder(file.lines, fn.id)
  B.py = isPython(file)

  const top = isTopSymbol(fn)
  const startId = top
    ? B.add('start', `${file.name} 실행`, 1, 1, '파일을 불러올 때 위에서부터 차례로 실행')
    : B.add('start', fnTitle(fn.name), fn.start, fn.start, `${local ? '안쪽 함수' : fn.kind === 'component' ? '컴포넌트' : fn.kind === 'constructor' ? '생성자' : '함수'} 시작 · L${fn.start}`)
  B.endId = `n_end`

  const ex = B.seq(stmts, [{ from: startId }], { brk: null, cont: null, catches: null })
  B.nodes.push({ id: B.endId, kind: 'end', type: 'END', label: top ? '파일 실행 끝' : hasBody ? '함수 종료' : '본문 없음 (인터페이스 · 추상 메서드)', sub: `L${fn.end}`, start: fn.end, end: fn.end, code: '', stmts: [] })
  B.link(ex, B.endId)

  // 안쪽 함수를 호출하는 단계: 이 함수와 바깥 함수들에서 정의한 안쪽 함수 이름으로 찾는다
  if (locals.length) {
    const scope = new Set<string>()
    for (let id: string | undefined = fn.id; id; id = locals.find((l) => l.id === id)?.owner) scope.add(id)
    const visible = locals.filter((l) => l.owner && scope.has(l.owner) && l.id !== fn.id)
    if (visible.length) {
      for (const n of B.nodes) {
        if (n.kind === 'define' || n.kind === 'start' || !n.stmts.length) continue
        const text = n.stmts.map((x) => x.text).join('\n')
        const hit = visible.filter((l) => new RegExp(`(^|[^\\w$.])${localBase(l.name).replace(/\$/g, '\\$')}\\s*\\(`).test(text))
        const seen = new Set<string>()
        const list = hit.filter((l) => !seen.has(l.name) && seen.add(l.name)).map((l) => ({ id: l.id, name: l.name }))
        if (list.length) n.locals = list
      }
    }
  }
  return { nodes: B.nodes, edges: B.edges }
}

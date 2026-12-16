// 변수 정의 · 사용 위치 찾기 (VS Code의 "정의로 이동" · "같은 기호 강조"를 흉내 낸 규칙 기반 버전)
// 코드를 실행하지 않고, 문자열 · 주석을 지운 텍스트에서 괄호 구조와 선언 문법만 보고 판단한다.
// - 지역 변수 · 매개변수 · 구조 분해 · catch 변수 · 함수 · 클래스 · import · Java 필드
// - 같은 이름이 안쪽 범위에서 다시 선언되면(가려짐) 그 안의 사용은 따로 본다
import { mask } from './analyzer.ts'
import { pyIdentAt, pyImportLinkRange, pyImportTarget } from './identRefsPy.ts'
import type { Project, SourceFile } from './types.ts'

export interface Loc { line: number; col: number; len: number }
export interface IdentInfo {
  name: string
  /** 이 파일 안의 정의 위치 */
  def: (Loc & { kind: string; code: string }) | null
  /** 다른 파일에 있는 정의 */
  ext: { file: string; line: number; kind: string; code: string } | null
  /** 같은 정의를 가리키는 사용 위치 (정의 포함) */
  refs: Loc[]
  /** 정의를 못 찾았을 때의 안내 */
  note?: string
}

const OPEN = '([{'
const CLOSE = ')]}'
const isW = (c: string | undefined) => !!c && /[\w$]/.test(c)

const KEYWORDS = new Set(('abstract arguments as async await boolean break byte case catch char class const continue debugger default delete do double else enum export extends false final finally float for from function get if implements import in instanceof int interface let long native new null of package private protected public return set short static super switch synchronized this throw throws transient true try type typeof undefined var void volatile while with yield').split(' '))
const BUILTIN: Record<string, string> = {
  console: '브라우저 · Node.js 내장 객체 (로그 출력)', Object: 'JavaScript 내장 객체', Array: 'JavaScript 내장 객체', Math: 'JavaScript 내장 객체', JSON: 'JavaScript 내장 객체',
  Promise: 'JavaScript 내장 객체', String: '내장 타입', Number: 'JavaScript 내장 객체', Date: 'JavaScript 내장 객체', Map: 'JavaScript 내장 객체', Set: 'JavaScript 내장 객체',
  window: '브라우저 전역 객체', document: '브라우저 전역 객체 (화면 문서)', localStorage: '브라우저 저장소', fetch: '브라우저 내장 함수 (HTTP 요청)', setTimeout: '내장 타이머 함수',
  System: 'Java 표준 클래스', List: 'Java 컬렉션 인터페이스', ArrayList: 'Java 컬렉션 클래스', HashMap: 'Java 컬렉션 클래스', Integer: 'Java 표준 클래스', Optional: 'Java 표준 클래스',
}

interface Index { S: string; starts: number[]; match: Int32Array; parent: Int32Array; js: boolean }
const cache = new WeakMap<SourceFile, Index>()

function indexOf(file: SourceFile): Index {
  const hit = cache.get(file)
  if (hit) return hit
  const js = file.language !== 'java'
  const { bare } = mask(file.lines, { backtick: js, html: /\.(jsp|html?)$/i.test(file.path) })
  const S = bare.join('\n')
  const starts = [0]
  for (let i = 0; i < S.length; i++) if (S[i] === '\n') starts.push(i + 1)
  const match = new Int32Array(S.length).fill(-1)
  const parent = new Int32Array(S.length).fill(-1)
  const stack: number[] = []
  for (let i = 0; i < S.length; i++) {
    const c = S[i]
    if (CLOSE.includes(c)) { const o = stack.pop(); if (o !== undefined) { match[o] = i; match[i] = o } }
    parent[i] = stack.length ? stack[stack.length - 1] : -1
    if (OPEN.includes(c)) stack.push(i)
  }
  const idx = { S, starts, match, parent, js }
  cache.set(file, idx)
  return idx
}

const lineOf = (ix: Index, o: number) => {
  let lo = 0
  let hi = ix.starts.length - 1
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ix.starts[m] <= o) lo = m; else hi = m - 1 }
  return lo
}
const locOf = (ix: Index, o: number, len: number): Loc => { const l = lineOf(ix, o); return { line: l + 1, col: o - ix.starts[l] + 1, len } }

const prevNonWs = (S: string, o: number) => { let k = o - 1; while (k >= 0 && /\s/.test(S[k])) k--; return k }
const nextNonWs = (S: string, o: number) => { let k = o; while (k < S.length && /\s/.test(S[k])) k++; return k }

/** o를 감싸는 가장 안쪽 { } 블록 범위 (없으면 파일 전체) */
function blockOf(ix: Index, o: number): [number, number] {
  let p = ix.parent[o]
  while (p >= 0 && ix.S[p] !== '{') p = ix.parent[p]
  return p >= 0 ? [p, ix.match[p] >= 0 ? ix.match[p] : ix.S.length] : [0, ix.S.length]
}

/** TS 반환 타입 (a): T => · (a): Promise<T> { 를 건너뛴다. 삼항 연산자의 ':'는 타입이 아니므로 그대로 둔다 */
function afterReturnType(S: string, k: number): number {
  if (S[k] !== ':') return k
  const m = /^:\s*[\w$.<>[\]|&, ?]+?\s*(?==>|\{)/.exec(S.slice(k, k + 120))
  return m ? k + m[0].length : k
}

/** 괄호 P(…) 다음에 오는 함수 본문 · 반복문 본문의 끝 */
function bodyEnd(ix: Index, P: number): number {
  const S = ix.S
  const Q = ix.match[P]
  if (Q < 0) return blockOf(ix, P)[1]
  let k = afterReturnType(S, nextNonWs(S, Q + 1))
  if (S.startsWith('=>', k) || S.startsWith('->', k)) k = nextNonWs(S, k + 2)
  if (S[k] === '{' && ix.match[k] > 0) return ix.match[k]
  return stmtEnd(ix, k)
}

/** k에서 시작하는 식 · 한 문장의 끝: 깊이 0의 ';' ',' 또는 감싸는 괄호가 닫히는 곳 */
function stmtEnd(ix: Index, k: number): number {
  const S = ix.S
  const outer = blockOf(ix, k)[1]
  let d = 0
  for (let j = k; j < outer; j++) {
    const c = S[j]
    if (OPEN.includes(c)) d++
    else if (CLOSE.includes(c)) { if (d === 0) return j; d-- }
    else if ((c === ';' || c === ',') && d === 0) return j
  }
  return outer
}

/** 바로 감싸는 여는 괄호 (같은 괄호 안의 쉼표 목록을 건너뛴다) */
const enclosing = (ix: Index, o: number) => ix.parent[o]

const wordBefore = (S: string, p: number) => /([\w$]+)\s*$/.exec(S.slice(Math.max(0, p - 30), p))?.[1] ?? ''

const JAVA_TYPE = /(?:^|[\s(,<])(?:final\s+)?(?:[A-Z][\w$]*(?:\.[A-Z][\w$]*)*|int|long|double|float|boolean|char|byte|short|var)(?:\s*<[^;(){}=]*>)?(?:\s*\[\s*\])*\s+$/

interface Decl { o: number; kind: string; scope: [number, number] }

/** 위치 o에 있는 이름이 선언이면 그 종류와 유효 범위 */
function declAt(ix: Index, o: number, name: string): Decl | null {
  const S = ix.S
  const pre = S.slice(Math.max(0, o - 160), o)
  const pk = prevNonWs(S, o)
  const pc = S[pk]
  if (pc === '.' && S[pk - 1] !== '.') return null
  const nk = nextNonWs(S, o + name.length)
  const nc = S[nk]
  const P = enclosing(ix, o)
  // 구조 분해 패턴 [a, b] · { a } 을 감싼 괄호
  let PP = P
  // 패턴 괄호 바로 앞이 ( , : [ { 일 때만 패턴으로 본다 (JSX 속성 ={x} · 객체 리터럴 = { } 는 제외)
  while (PP >= 0 && (S[PP] === '[' || S[PP] === '{') && (pc === ',' || pc === '[' || pc === '{' || pc === ':') && '(,:[{'.includes(S[prevNonWs(S, PP)] ?? '')) PP = ix.parent[PP]
  const inFor = PP >= 0 && S[PP] === '(' && wordBefore(S, PP) === 'for'
  const localScope = (kind: string): Decl => ({ o, kind, scope: inFor ? [PP, bodyEnd(ix, PP)] : [o, blockOf(ix, o)[1]] })

  if (ix.js) {
    const kw = /\b(const|let|var)\s+$/.exec(pre)
    if (kw) return localScope(`변수 선언 (${kw[1]})`)
    if (/\bfunction\s*\*?\s*$/.test(pre)) return { o, kind: '함수 선언', scope: blockOf(ix, o) }
    if (/\bclass\s+$/.test(pre)) return { o, kind: '클래스 선언', scope: blockOf(ix, o) }
    if (/\b(interface|type|enum)\s+$/.test(pre)) return { o, kind: '타입 선언', scope: blockOf(ix, o) }
    // import 문 안: 줄 첫머리의 import 뒤로 아직 from '…' 이 나오지 않았을 때
    const imp = /(?:^|\n)\s*import\b(?![\s\S]*\bfrom\s*['"])(?![\s\S]*\n\s*(?:const|let|var|function|export|import)\b)[^;'"]*$/.test(S.slice(Math.max(0, o - 400), o))
    if (imp && !/\bfrom\s*$/.test(pre)) {
      if (!/\bas\s*$/.test(pre) && nk < S.length && /^\s*as\b/.test(S.slice(o + name.length, o + name.length + 5))) return null
      return { o, kind: 'import로 가져온 이름', scope: [0, S.length] }
    }
    // 여러 개 선언: const a = 1, b = 2 의 b
    if (pc === ',' && (nc === '=' || nc === ';' || nc === ',' || nc === ':' || nk >= S.length || S.slice(o + name.length, nk).includes(String.fromCharCode(10))) && S[nk + 1] !== '=') {
      let d = 0
      let k = pk - 1
      for (; k >= 0; k--) {
        const c = S[k]
        if (CLOSE.includes(c)) d++
        else if (OPEN.includes(c)) { if (d === 0) break; d-- }
        else if (c === ';' && d === 0) break
      }
      const m = /^\s*(?:export\s+)?(const|let|var)\s/.exec(S.slice(k + 1, o))
      if (m) return localScope(`변수 선언 (${m[1]})`)
    }
    // 구조 분해: const { a, b: c } = … / const [x, y] = …
    const de = /\b(const|let|var)\s*[[{][^;=]*$/.exec(pre)
    if (de && (pc === '{' || pc === '[' || pc === ',' || pc === ':' || pc === '.')) {
      if (nc === ':' && S[nk + 1] !== ':') return null // 속성 이름 (b: c 의 b)
      if (inFor) return localScope(`구조 분해 변수 (${de[1]})`)
      // 유효 범위는 패턴 { } [ ] 바깥의 블록
      let R = o
      for (;;) {
        const q = ix.parent[R]
        if (q < 0 || (S[q] !== '[' && S[q] !== '{')) break
        if ('(,:[{'.includes(S[prevNonWs(S, q)] ?? '') || /\b(const|let|var)\s*$/.test(S.slice(Math.max(0, q - 8), q))) R = q
        else break
      }
      return { o, kind: `구조 분해 변수 (${de[1]})`, scope: [o, blockOf(ix, R)[1]] }
    }
  } else {
    if (/\b(class|interface|enum|record)\s+$/.test(pre)) return { o, kind: '클래스 선언', scope: [0, S.length] }
    if (JAVA_TYPE.test(pre) && !/\b(return|new|throw|else|case)\s+$/.test(pre)) {
      if (nc === '(') {
        const Q = ix.match[nk]
        const after = Q > 0 ? nextNonWs(S, Q + 1) : -1
        if (after > 0 && (S[after] === '{' || S.startsWith('throws', after) || S[after] === ';')) return { o, kind: '메서드 선언', scope: blockOf(ix, o) }
        return null
      }
      if ('=;,):'.includes(nc)) {
        if (P >= 0 && S[P] === '(' && !inFor) return { o, kind: wordBefore(S, P) === 'catch' ? '예외 변수 (catch)' : '매개변수', scope: [P, bodyEnd(ix, P)] }
        const [b] = blockOf(ix, o)
        if (b > 0 && /\b(class|enum|record|interface)\b[^;{}]*$/.test(S.slice(Math.max(0, b - 200), b))) return { o, kind: '필드 (멤버 변수)', scope: blockOf(ix, o) }
        return localScope(inFor ? '반복 변수' : '지역 변수')
      }
    }
  }

  // 매개변수: (a, b) => … · function f(a, b) { … } · method(a, b) { … } · catch (e)
  if (PP >= 0 && S[PP] === '(' && (pc === '(' || pc === ',' || pc === '[' || pc === '{' || (pc === '.' && S[pk - 2] === '.'))) {
    const nextOk = nc === ',' || nc === ')' || nc === '=' || nc === ':' || nc === '?' || nc === ']' || nc === '}'
    if (nextOk && !(nc === '=' && (S[nk + 1] === '=' || S[nk + 1] === '>'))) {
      const Q = ix.match[PP]
      const k = Q > 0 ? afterReturnType(S, nextNonWs(S, Q + 1)) : -1
      const w = wordBefore(S, PP)
      if (k > 0 && w === 'catch') return { o, kind: '예외 변수 (catch)', scope: [PP, bodyEnd(ix, PP)] }
      if (k > 0 && (S.startsWith('=>', k) || S.startsWith('->', k))) return { o, kind: '화살표 함수 매개변수', scope: [PP, bodyEnd(ix, PP)] }
      if (k > 0 && S[k] === '{' && !['if', 'for', 'while', 'switch', 'with', 'synchronized'].includes(w)) return { o, kind: '함수 매개변수', scope: [PP, bodyEnd(ix, PP)] }
    }
  }
  // 괄호 없는 화살표 매개변수: x => …
  if ((S.startsWith('=>', nk) || (!ix.js && S.startsWith('->', nk))) && pc !== '.') {
    const k = nextNonWs(S, nk + 2)
    const end = S[k] === '{' && ix.match[k] > 0 ? ix.match[k] : stmtEnd(ix, k)
    return { o, kind: '화살표 함수 매개변수', scope: [o, Math.max(end, o + name.length)] }
  }
  return null
}

function occurrences(S: string, name: string): number[] {
  const re = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  const out: number[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(S))) out.push(m.index)
  return out
}

/** 객체 리터럴의 키 { name: … } 는 변수 사용이 아니다 */
function isKey(ix: Index, o: number, name: string) {
  const S = ix.S
  const nk = nextNonWs(S, o + name.length)
  if (S[nk] !== ':' || S[nk + 1] === ':') return false
  const pc = S[prevNonWs(S, o)]
  return (pc === '{' || pc === ',') && S[enclosing(ix, o)] === '{'
}

function lineCode(file: SourceFile, line: number) { return (file.lines[line - 1] ?? '').trim().slice(0, 140) }

/** 1-based (line, col) 위치의 이름이 어디서 정의되고 어디서 쓰이는지 */
export function identAt(file: SourceFile, line: number, col: number, project?: Project | null): IdentInfo | null {
  if (file.language === 'python') return pyIdentAt(file, line, col, project, projectDef) // 들여쓰기 범위 규칙이 달라 따로 본다
  if (!/^(java|javascript|typescript)$/.test(file.language) && !/\.(jsp|html?)$/i.test(file.path)) return null
  const ix = indexOf(file)
  const S = ix.S
  const base = ix.starts[line - 1]
  if (base === undefined) return null
  let o = base + col - 1
  if (!isW(S[o]) && isW(S[o - 1])) o--
  if (!isW(S[o])) return null
  let a = o
  let b = o
  while (a > 0 && isW(S[a - 1])) a--
  while (b < S.length && isW(S[b])) b++
  const name = S.slice(a, b)
  if (!name || /^\d/.test(name) || KEYWORDS.has(name)) return null

  const pk = prevNonWs(S, a)
  const member = S[pk] === '.' && S[pk - 1] !== '.'
  const thisMember = member && /\bthis\s*\.?\s*$/.test(S.slice(Math.max(0, pk - 6), pk + 1))

  // 속성 접근 obj.name: 같은 파일의 this.name = … 또는 프로젝트의 같은 이름 함수 · 메서드
  if (member) {
    const refs = occurrences(S, name).filter((x) => { const p = prevNonWs(S, x); return S[p] === '.' && S[p - 1] !== '.' }).map((x) => locOf(ix, x, name.length))
    if (thisMember && !ix.js) {
      const field = occurrences(S, name).map((x) => declAt(ix, x, name)).find((d) => d?.kind.startsWith('필드'))
      if (field) {
        const loc = locOf(ix, field.o, name.length)
        const all = occurrences(S, name).filter((x) => x === field.o || resolve(ix, x, name)?.o === field.o || S[prevNonWs(S, x)] === '.').map((x) => locOf(ix, x, name.length))
        return { name, def: { ...loc, kind: field.kind, code: lineCode(file, loc.line) }, ext: null, refs: all }
      }
    }
    if (thisMember) {
      const asg = new RegExp(`\\bthis\\s*\\.\\s*${name.replace(/\$/g, '\\$')}\\s*=(?!=)`).exec(S)
      if (asg) {
        const loc = locOf(ix, asg.index + asg[0].indexOf(name, 4), name.length)
        return { name, def: { ...loc, kind: '객체 속성 (this.' + name + ' = …)', code: lineCode(file, loc.line) }, ext: null, refs }
      }
    }
    const ext = projectDef(project, file, name)
    return { name, def: ext && ext.file === file.path ? { ...locOf(ix, ix.starts[ext.line - 1] ?? 0, 0), kind: ext.kind, code: ext.code } : null, ext: ext && ext.file !== file.path ? ext : null, refs,
      note: ext ? undefined : '객체의 속성 · 메서드입니다. 어떤 객체인지는 실행해 봐야 알 수 있어 정의 위치를 정하지 못했습니다.' }
  }

  const d = resolve(ix, a, name)
  if (d) {
    const field = d.kind.startsWith('필드')
    const refs = occurrences(S, name)
      .filter((x) => { const p = prevNonWs(S, x); if (field && /\bthis\s*\.$/.test(S.slice(Math.max(0, p - 6), p + 1))) return x >= d.scope[0] && x <= d.scope[1]; return !(S[p] === '.' && S[p - 1] !== '.') && (x === d.o || !isKey(ix, x, name)) && resolve(ix, x, name)?.o === d.o })
      .map((x) => locOf(ix, x, name.length))
    const loc = locOf(ix, d.o, name.length)
    // import로 가져온 이름: 정의는 import 줄이 아니라 가져온 파일 쪽
    if (d.kind === 'import로 가져온 이름') {
      const t = importTargetFor(project, file, loc.line, name)
      if (t) return { name, def: null, ext: { ...t, kind: 'import한 파일의 정의' }, refs }
    }
    return { name, def: { ...loc, kind: d.kind, code: lineCode(file, loc.line) }, ext: null, refs }
  }

  const refs = occurrences(S, name).filter((x) => { const p = prevNonWs(S, x); return !(S[p] === '.' && S[p - 1] !== '.') && !isKey(ix, x, name) }).map((x) => locOf(ix, x, name.length))
  const ext = projectDef(project, file, name)
  if (ext) return { name, def: null, ext, refs }
  return { name, def: null, ext: null, refs, note: BUILTIN[name] ?? '이 프로젝트 안에서 정의를 찾지 못했습니다 (외부 라이브러리 · 전역 변수일 수 있습니다).' }
}

/** 위치 o의 이름이 가리키는 선언: 범위가 o를 포함하는 선언 중 가장 안쪽, 같으면 가장 가까운 앞쪽 */
function resolve(ix: Index, o: number, name: string): Decl | null {
  const decls = declsOf(ix, name)
  let best: Decl | null = null
  for (const d of decls) {
    if (o < d.scope[0] || o > d.scope[1]) continue
    if (!best) { best = d; continue }
    const span = d.scope[1] - d.scope[0]
    const bs = best.scope[1] - best.scope[0]
    if (span < bs || (span === bs && d.o <= o && (best.o > o || d.o > best.o))) best = d
  }
  return best
}

const declCache = new WeakMap<Index, Map<string, Decl[]>>()
function declsOf(ix: Index, name: string): Decl[] {
  let m = declCache.get(ix)
  if (!m) { m = new Map(); declCache.set(ix, m) }
  let ds = m.get(name)
  if (!ds) {
    ds = occurrences(ix.S, name).map((x) => declAt(ix, x, name)).filter((d): d is Decl => !!d)
    m.set(name, ds)
  }
  return ds
}

/** 다른 파일(또는 분석 결과 심볼)에서 이름의 정의를 찾는다 */
function projectDef(project: Project | null | undefined, file: SourceFile, name: string): IdentInfo['ext'] {
  if (!project) return null
  const KIND: Record<string, string> = { class: '클래스', interface: '인터페이스', method: '메서드', constructor: '생성자', function: '함수', jsfunction: '함수', component: '컴포넌트', hook: '훅' }
  const syms = project.symbols.filter((s) => s.name === name && s.file && KIND[s.kind])
  const sym = syms.find((s) => s.file === file.path) ?? syms[0]
  if (sym) {
    const f = project.files.find((x) => x.path === sym.file)
    return { file: sym.file, line: sym.start, kind: KIND[sym.kind] + ' 정의', code: f ? lineCode(f, sym.start) : '' }
  }
  // 다른 JS 파일의 최상위 const · function · class
  const re = new RegExp(`(?:^|[^\\w$.])(?:const|let|var|function|class|interface|type|enum)\\s+${name.replace(/\$/g, '\\$')}(?![\\w$])`)
  for (const f of project.files) {
    if (f.path === file.path || f.language !== file.language) continue
    const ix = indexOf(f)
    const m = re.exec(ix.S)
    if (m) { const l = lineOf(ix, m.index + m[0].length - 1) + 1; return { file: f.path, line: l, kind: '다른 파일의 선언', code: lineCode(f, l) } }
  }
  return null
}

// ---------------------------------------------------------------------------
// import 문 → 실제 파일로 이동 (Ctrl+클릭 · 「열기 →」)
// JS/TS: import X from './a' · import { Y } from '../b' · export … from · require('./c') · import('./d')
// Java : import com.x.y.Z;  (import static …Z.method;)

const JS_EXTS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.d.ts', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']

function joinPath(dir: string, rel: string): string {
  const out = dir ? dir.split('/') : []
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}

/** 모듈 이름(spec)을 프로젝트 파일 경로로. 외부 패키지(react 등)면 null */
function resolveModule(project: Project, from: SourceFile, spec: string): SourceFile | null {
  const paths = new Map(project.files.map((f) => [f.path, f]))
  const dir = from.path.includes('/') ? from.path.slice(0, from.path.lastIndexOf('/')) : ''
  const tryBase = (base: string) => {
    for (const ext of JS_EXTS) { const f = paths.get(base + ext); if (f) return f }
    // ./a.js 로 쓰고 실제 파일은 a.ts 인 경우 (TS의 ESM 관례)
    const m = /\.(m?js|cjs|jsx)$/.exec(base)
    if (m) for (const ext of ['.ts', '.tsx', '.mts', '.cts']) { const f = paths.get(base.slice(0, -m[0].length) + ext); if (f) return f }
    return null
  }
  if (spec.startsWith('.')) return tryBase(joinPath(dir, spec))
  // 별칭 @/… · ~/… → src/… (가장 가까운 src 폴더 기준)
  const alias = /^[@~]\/(.*)$/.exec(spec)
  if (alias) {
    const parts = dir.split('/')
    for (let k = parts.length; k >= 0; k--) {
      const root = parts.slice(0, k)
      const srcIdx = root.lastIndexOf('src')
      if (srcIdx >= 0) { const f = tryBase(joinPath(root.slice(0, srcIdx + 1).join('/'), alias[1])); if (f) return f }
    }
    for (const f of project.files) { const hit = tryBase(joinPath(f.path.split('/src/')[0] + '/src', alias[1])); if (hit) return hit }
  }
  return null
}

/** 대상 파일에서 이름의 정의 줄 (default면 export default 줄). 못 찾으면 1 */
function lineInTarget(project: Project, target: SourceFile, name: string | null, isDefault: boolean): number {
  if (name) {
    const sym = project.symbols.find((s) => s.file === target.path && s.name === name && s.kind !== 'file')
    if (sym) return sym.start
    const re = new RegExp(`(?:^|[^\\w$.])(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:const|let|var|function\\*?|class|interface|type|enum)\\s+${name.replace(/\$/g, '\\$')}(?![\\w$])`)
    const k = target.lines.findIndex((l) => re.test(l))
    if (k >= 0) return k + 1
  }
  if (isDefault || name) {
    const k = target.lines.findIndex((l) => /^\s*export\s+default\b/.test(l))
    if (k >= 0) return k + 1
  }
  return 1
}

/**
 * line 줄이 import 문(또는 require · import())이면 가져오는 파일과 그 안의 줄.
 * name: 누른 이름 (import { A } 의 A 등). null이면 경로 문자열을 누른 경우 → 파일 첫 줄 · default
 */
export function importTargetFor(project: Project | null | undefined, file: SourceFile, line: number, name: string | null): { file: string; line: number; code: string } | null {
  if (!project) return null
  const done = (t: SourceFile, l: number) => ({ file: t.path, line: l, code: lineCode(t, l) })

  if (file.language === 'python') return pyImportTarget(project, file, line, name)
  if (file.language === 'java') {
    const m = /^\s*import\s+(static\s+)?([\w.]+?)(\.\*)?\s*;/.exec(file.lines[line - 1] ?? '')
    if (!m) return null
    const segs = m[2].split('.')
    // static import면 마지막 조각은 멤버 이름 → 클래스는 그 앞
    const cls = m[1] ? segs.slice(0, -1) : segs
    const suffix = '/' + cls.join('/') + '.java'
    const t = project.files.find((f) => ('/' + f.path).endsWith(suffix))
    if (!t) return null
    const member = m[1] ? segs[segs.length - 1] : null
    return done(t, lineInTarget(project, t, member && name === member ? member : cls[cls.length - 1], false))
  }

  // JS/TS: 누른 줄이 들어 있는 import/export 문 전체 (여러 줄)
  let s = line
  while (s > 1 && line - s < 40 && !/^\s*(import|export)\b/.test(file.lines[s - 1] ?? '')) s--
  let text = ''
  let spec: string | null = null
  const SPEC = /(?:\bfrom\s*|^\s*import\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/
  if (/^\s*(import|export)\b/.test(file.lines[s - 1] ?? '')) {
    for (let e = s; e <= Math.min(file.lines.length, s + 40); e++) {
      text += file.lines[e - 1] + '\n'
      const m = SPEC.exec(text)
      if (m) { spec = m[2]; break }
      if (e > s && /^\s*(import|export|const|let|var|function|class)\b/.test(file.lines[e - 1] ?? '')) break
    }
    // 찾은 문장이 누른 줄까지 닿지 않으면 다른 문장
    if (spec && s + text.split('\n').length - 2 < line) spec = null
  }
  if (!spec) {
    // require('./x') · import('./x') 가 누른 줄에 있는 경우
    const m = /\b(?:require|import)\s*\(\s*(['"`])([^'"`]+)\1/.exec(file.lines[line - 1] ?? '')
    if (!m) return null
    spec = m[2]
    text = file.lines[line - 1] ?? ''
  }
  const t = resolveModule(project, file, spec)
  if (!t) return null
  // import Foo, { a } from … 의 Foo = default
  const defName = /^\s*import\s+(?:type\s+)?([\w$]+)\s*(?:,|\bfrom\b)/.exec(text)?.[1] ?? null
  const isDefault = !name || name === defName
  // import { a as b } 에서 b를 눌렀으면 원래 이름 a로 찾는다
  const orig = name ? new RegExp(`([\\w$]+)\\s+as\\s+${name.replace(/\$/g, '\\$')}(?![\\w$])`).exec(text)?.[1] ?? name : null
  return done(t, isDefault && !orig ? 1 : lineInTarget(project, t, isDefault && name === defName ? null : orig, isDefault))
}

/**
 * Ctrl+마우스 올리기 밑줄용: (line, col)이 import 경로(이동할 수 있는 파일명) 위면 그 글자 범위(1부터, end는 포함 안 함).
 * JS/TS: 따옴표 안의 './FileTree.tsx' · Java: import com.x.y.Z; 의 com.x.y.Z
 */
export function importLinkAt(project: Project | null | undefined, file: SourceFile, line: number, col: number): { start: number; end: number } | null {
  if (!project) return null
  const text = file.lines[line - 1] ?? ''
  let hit: { start: number; end: number } | null = null
  if (file.language === 'java') {
    const m = /^(\s*import\s+(?:static\s+)?)([\w.]+)/.exec(text)
    if (m) hit = { start: m[1].length + 1, end: m[1].length + m[2].length + 1 }
  } else if (file.language === 'python') {
    hit = pyImportLinkRange(text)
  } else {
    const re = /(['"`])([^'"`\n]+)\1/g
    for (let m = re.exec(text); m; m = re.exec(text)) {
      // 따옴표 안의 경로 글자만 (따옴표는 이동 대상이 아니다)
      const s = m.index + 2
      const e = s + m[2].length
      if (col >= s - 1 && col <= e) { hit = { start: s, end: e }; break }
    }
  }
  if (!hit || col < hit.start - 1 || col > hit.end) return null
  return importTargetFor(project, file, line, null) ? hit : null
}

/**
 * Ctrl+마우스 올리기 밑줄: 이동할 수 있는 곳의 글자 범위만.
 * ① import 경로(파일명) ② 다른 위치(같은 파일의 다른 줄 · 다른 파일)에 정의가 있는 이름.
 * 정의 자리 자체 · 정의를 못 찾은 이름(외부 라이브러리 등)은 밑줄 없음.
 */
export function linkRangeAt(project: Project | null | undefined, file: SourceFile, line: number, col: number): { start: number; end: number } | null {
  const path = importLinkAt(project, file, line, col)
  if (path) return path
  const info = identAt(file, line, col, project)
  if (!info) return null
  const here = info.refs.find((r) => r.line === line && col >= r.col && col <= r.col + r.len)
  if (!here) return null
  const isDefItself = !!info.def && info.def.line === here.line && info.def.col === here.col
  if (info.ext || (info.def && !isDefItself)) return { start: here.col, end: here.col + here.len }
  return null
}

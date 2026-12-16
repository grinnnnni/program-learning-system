// Python 판 "변수 정의 · 사용 위치 찾기" (identRefs.ts 의 Python 버전)
//
// Python은 { } 대신 들여쓰기로 범위를 나누고, 변수 선언 키워드(const · let)가 없다.
// 그래서 규칙이 조금 다르다.
//   - 범위(scope)는 def(함수) · class 와 파일 전체(모듈) 뿐이다. if · for 안에서 만든 변수도 함수 전체에서 보인다.
//   - 함수 안 어디서든 "이름 = 값"으로 담으면, 그 이름은 그 함수의 지역 변수다.
//   - 담는(binding) 방법: 이름 = 값 · 매개변수 · for 이름 in · with … as 이름 · except … as 이름 · import · def · class
// 코드를 실행하지 않고 글자만 보고 판단한다(규칙 기반).
import { mask } from './analyzer.ts'
import type { IdentInfo, Loc } from './identRefs.ts'
import type { Project, SourceFile } from './types.ts'

const KEYWORDS = new Set(('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield').split(' '))
const BUILTIN: Record<string, string> = {
  print: 'Python 내장 함수 (화면에 출력)', len: 'Python 내장 함수 (길이)', range: 'Python 내장 함수 (숫자 범위)', str: 'Python 내장 타입 (문자열)',
  int: 'Python 내장 타입 (정수)', float: 'Python 내장 타입 (실수)', dict: 'Python 내장 타입 (사전)', list: 'Python 내장 타입 (목록)', set: 'Python 내장 타입 (집합)',
  tuple: 'Python 내장 타입 (튜플)', bool: 'Python 내장 타입 (참/거짓)', isinstance: 'Python 내장 함수 (타입 검사)', super: 'Python 내장 함수 (부모 클래스)',
  open: 'Python 내장 함수 (파일 열기)', enumerate: 'Python 내장 함수 (번호 붙여 돌기)', zip: 'Python 내장 함수 (여러 목록 묶기)', sorted: 'Python 내장 함수 (정렬)',
  Exception: 'Python 내장 예외 클래스', ValueError: 'Python 내장 예외 클래스', KeyError: 'Python 내장 예외 클래스', getattr: 'Python 내장 함수', hasattr: 'Python 내장 함수',
}

const OPEN = '([{'
const CLOSE = ')]}'
const isW = (c: string | undefined) => !!c && /\w/.test(c)

/** def · class 하나의 범위 */
interface Scope {
  kind: 'def' | 'class'
  name: string
  /** 범위가 시작되는 곳: def는 매개변수 '(' (함수 이름 자체는 바깥 범위에 속한다), class는 이름 바로 뒤 */
  begin: number
  /** 범위의 끝 (마지막 줄 끝) */
  end: number
  /** def의 매개변수 괄호 '(' 위치 */
  paramsOpen: number
}

interface PyIndex {
  file: SourceFile
  /** 주석 · 문자열을 지운 파일 전체 */
  S: string
  starts: number[]
  match: Int32Array
  parent: Int32Array
  scopes: Scope[]
}

const cache = new WeakMap<SourceFile, PyIndex>()

function indexOf(file: SourceFile): PyIndex {
  const hit = cache.get(file)
  if (hit) return hit
  const bare = mask(file.lines, { python: true }).bare
  const S = bare.join('\n')
  const starts = [0]
  for (let i = 0; i < S.length; i++) if (S[i] === '\n') starts.push(i + 1)
  // 괄호 짝 · 감싸는 괄호
  const match = new Int32Array(S.length).fill(-1)
  const parent = new Int32Array(S.length).fill(-1)
  const stack: number[] = []
  for (let i = 0; i < S.length; i++) {
    const c = S[i]
    if (CLOSE.includes(c)) { const o = stack.pop(); if (o !== undefined) { match[o] = i; match[i] = o } }
    parent[i] = stack.length ? stack[stack.length - 1] : -1
    if (OPEN.includes(c)) stack.push(i)
  }
  const ix: PyIndex = { file, S, starts, match, parent, scopes: [] }
  ix.scopes = findScopes(ix, bare)
  cache.set(file, ix)
  return ix
}

const indentOf = (line: string) => /^\s*/.exec(line)![0].length

/** def · class 머리줄을 찾고, 들여쓰기가 끝나는 곳까지를 그 범위로 본다 */
function findScopes(ix: PyIndex, bare: string[]): Scope[] {
  const out: Scope[] = []
  for (let i = 0; i < bare.length; i++) {
    const m = /^(\s*)(?:async\s+)?(def|class)\s+(\w+)/.exec(bare[i])
    if (!m) continue
    const indent = m[1].length
    const nameAt = ix.starts[i] + m[0].length - m[3].length
    let begin = nameAt + m[3].length
    let paramsOpen = -1
    let headerEnd = i
    // 머리줄이 여러 줄일 수 있다: def f(\n a,\n b):
    const open = ix.S.indexOf('(', begin)
    if (m[2] === 'def' && open >= 0 && ix.S.slice(begin, open).trim() === '') {
      paramsOpen = open
      begin = open
      const close = ix.match[open]
      if (close > 0) headerEnd = lineOf(ix, close)
    }
    // 본문: 머리줄 다음 줄부터 들여쓰기가 더 깊은 줄들 (빈 줄은 건너뜀)
    let last = headerEnd
    for (let j = headerEnd + 1; j < bare.length; j++) {
      if (!bare[j].trim()) continue
      if (indentOf(bare[j]) <= indent) break
      last = j
    }
    const end = (ix.starts[last + 1] ?? ix.S.length + 1) - 1
    out.push({ kind: m[2] as 'def' | 'class', name: m[3], begin, end, paramsOpen })
  }
  return out
}

function lineOf(ix: PyIndex, o: number): number {
  let lo = 0
  let hi = ix.starts.length - 1
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ix.starts[m] <= o) lo = m; else hi = m - 1 }
  return lo
}
const locOf = (ix: PyIndex, o: number, len: number): Loc => { const l = lineOf(ix, o); return { line: l + 1, col: o - ix.starts[l] + 1, len } }
const lineCode = (file: SourceFile, line: number) => (file.lines[line - 1] ?? '').trim().slice(0, 140)
const prevNonWs = (S: string, o: number) => { let k = o - 1; while (k >= 0 && (S[k] === ' ' || S[k] === '\t')) k--; return k }
const nextNonWs = (S: string, o: number) => { let k = o; while (k < S.length && (S[k] === ' ' || S[k] === '\t')) k++; return k }
const lineStartOf = (ix: PyIndex, o: number) => ix.starts[lineOf(ix, o)]
const lineEndOf = (ix: PyIndex, o: number) => { const l = lineOf(ix, o); return (ix.starts[l + 1] ?? ix.S.length + 1) - 1 }

/** 위치 o를 감싸는 가장 안쪽 def · class (없으면 null = 모듈) */
function scopeAt(ix: PyIndex, o: number): Scope | null {
  let best: Scope | null = null
  for (const s of ix.scopes) {
    if (o < s.begin || o > s.end) continue
    if (!best || s.end - s.begin < best.end - best.begin) best = s
  }
  return best
}

/** 바깥 범위 */
function parentScope(ix: PyIndex, s: Scope): Scope | null {
  let best: Scope | null = null
  for (const x of ix.scopes) {
    if (x === s || x.begin > s.begin || x.end < s.end) continue
    if (!best || x.end - x.begin < best.end - best.begin) best = x
  }
  return best
}

function occurrences(S: string, name: string): number[] {
  const re = new RegExp(`(?<!\\w)${name}(?!\\w)`, 'g')
  const out: number[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(S))) out.push(m.index)
  return out
}

/** obj.name 처럼 점 뒤의 이름인가 */
const isAttr = (ix: PyIndex, o: number) => ix.S[prevNonWs(ix.S, o)] === '.'

/** f(name=값) 의 name: 함수에 넘기는 "이름표"일 뿐 변수가 아니다 (def 의 매개변수 기본값 자리는 제외) */
function isKeywordArg(ix: PyIndex, o: number, name: string): boolean {
  const S = ix.S
  const nk = nextNonWs(S, o + name.length)
  if (S[nk] !== '=' || S[nk + 1] === '=') return false
  const P = ix.parent[o]
  if (P < 0 || S[P] !== '(') return false
  return !ix.scopes.some((s) => s.paramsOpen === P)
}

/** 위치 o의 이름이 "값을 담는 자리"면 그 종류 (아니면 null) */
function bindingKind(ix: PyIndex, o: number, name: string): string | null {
  const S = ix.S
  if (isAttr(ix, o)) return null
  const ls = lineStartOf(ix, o)
  const pre = S.slice(ls, o)
  const post = S.slice(o + name.length, lineEndOf(ix, o))
  const P = ix.parent[o]

  if (/\bdef\s+$/.test(pre)) return '함수 선언'
  if (/\bclass\s+$/.test(pre)) return '클래스 선언'

  // import: from m import a, b as c / import a.b as c / from m import (\n a,\n b)
  const importOpen = P >= 0 && S[P] === '(' && /\bimport\s*$/.test(S.slice(Math.max(0, P - 12), P))
  if (/^\s*(?:from\s+\S+\s+)?import\b/.test(pre) || importOpen) {
    if (/\bfrom\s+[\w.]*$/.test(pre)) return null // 모듈 이름
    if (/^\s*as\b/.test(post)) return null // a as b 의 a (b가 실제 이름)
    if (/^\s*import\s+[\w.]*\.$/.test(pre)) return null // import a.b 의 b
    return 'import로 가져온 이름'
  }

  // 매개변수: def f(a, b: int = 1, *args, **kw)
  if (P >= 0 && ix.scopes.some((s) => s.paramsOpen === P)) {
    const pc = S[prevNonWs(S, o)]
    const nc = S[nextNonWs(S, o + name.length)]
    if ('(,*'.includes(pc) && (',):='.includes(nc) || nc === undefined) && S[nextNonWs(S, o + name.length) + 1] !== '=') return '함수 매개변수'
    return null
  }
  // lambda x, y: …
  if (/\blambda\b[\w\s,*=]*$/.test(pre) && /^[\w\s,*=]*:/.test(post)) return '람다 매개변수'

  // for x in … / for a, b in … (목록을 만드는 [x for x in xs] 도 같다)
  if (/\bfor\s+[\w\s,()*]*$/.test(pre) && /^[\w\s,()*]*\bin\b/.test(post)) return '반복 변수 (for)'
  // except Error as e
  if (/\bexcept\b.*\bas\s+$/.test(pre)) return '예외 변수 (catch / except)'
  // with open(p) as f
  if (/\bas\s+\(?[\w\s,]*$/.test(pre) && /\bwith\b/.test(S.slice(Math.max(0, ls - 200), o))) return 'with 변수 (with … as)'
  // x := 값 (바다코끼리 연산자)
  if (/^\s*:=/.test(post)) return '변수 선언 (:=)'

  // 여기부터는 문장 맨 앞의 "이름 = 값" 들 (괄호 안이면 담는 자리가 아니다)
  if (P >= 0 && !(S[P] === '(' && S.slice(lineStartOf(ix, P), P).trim() === '')) return null
  if (pre.trim() === '' || (P >= 0 && S.slice(P + 1, o).trim() === '')) {
    if (/^\s*(?::\s*[^=\n]+?)?\s*=(?!=)/.test(post)) return '변수 선언 (=)'
    if (/^\s*:\s*[\w[\], .|]+\s*$/.test(post)) return '변수 선언 (타입만)'
    if (/^\s*(?:[-+*/%&|^@]|\/\/|\*\*|>>|<<)=/.test(post)) return '값 바꾸기 (+= 등)'
  }
  // a, b = … (여러 개를 한 번에 담기 = 튜플 풀기)
  if (/^\s*\(?\s*(?:[\w.]+\s*,\s*)*$/.test(pre) && /^\s*(?:,\s*[\w.]+\s*)*\)?\s*=(?!=)/.test(post) && (/,\s*$/.test(pre) || /^\s*,/.test(post))) {
    return '구조 분해 변수 (튜플)'
  }
  return null
}

interface Binding { o: number; kind: string; scope: Scope | null }

const bindCache = new WeakMap<PyIndex, Map<string, Binding[]>>()
function bindingsOf(ix: PyIndex, name: string): Binding[] {
  let m = bindCache.get(ix)
  if (!m) { m = new Map(); bindCache.set(ix, m) }
  let bs = m.get(name)
  if (!bs) {
    bs = []
    for (const o of occurrences(ix.S, name)) {
      const kind = bindingKind(ix, o, name)
      if (kind) bs.push({ o, kind, scope: scopeAt(ix, o) })
    }
    m.set(name, bs)
  }
  return bs
}

/**
 * 위치 o의 이름이 어느 범위의 변수인가 (Python의 LEGB 규칙: 지역 → 감싸는 함수 → 모듈)
 * class 안의 이름은 그 class 본문에서만 보이고, 메서드 안에서는 self.이름 으로 써야 한다.
 */
function resolve(ix: PyIndex, o: number, name: string): { scope: Scope | null; binds: Binding[] } | null {
  const all = bindingsOf(ix, name)
  let s = scopeAt(ix, o)
  const first = s
  for (;;) {
    if (s === null) {
      const binds = all.filter((b) => b.scope === null)
      return binds.length ? { scope: null, binds } : null
    }
    if (s.kind === 'def' || s === first) {
      const binds = all.filter((b) => b.scope === s)
      if (binds.length) return { scope: s, binds }
    }
    s = parentScope(ix, s)
  }
}

/** 여러 번 담았으면 o 바로 앞에서 담은 곳 (없으면 처음 담은 곳). += 보다 = 를 먼저 본다 */
function pickDef(binds: Binding[], o: number): Binding {
  const plain = binds.filter((b) => !b.kind.startsWith('값 바꾸기'))
  const list = plain.length ? plain : binds
  const before = list.filter((b) => b.o <= o)
  return before.length ? before[before.length - 1] : list[0]
}

export type ProjectDefFn = (project: Project | null | undefined, file: SourceFile, name: string) => IdentInfo['ext']

/** 1-based (line, col) 위치의 이름이 어디서 정의되고 어디서 쓰이는지 (Python) */
export function pyIdentAt(file: SourceFile, line: number, col: number, project: Project | null | undefined, projectDef: ProjectDefFn): IdentInfo | null {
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

  // ⓪ import 문의 모듈 경로(from ..services.user_service import …)를 눌렀으면 그 파일로
  const pre = S.slice(ix.starts[line - 1], a)
  if (/^\s*from\s+\.*[\w.]*$/.test(pre) || /^\s*import\s+[\w.]*$/.test(pre) && isAttr(ix, a)) {
    const t = pyImportTarget(project, file, line, null)
    return { name, def: null, ext: t ? { ...t, kind: 'import한 모듈 파일' } : null, refs: [locOf(ix, a, name.length)],
      note: t ? undefined : '프로젝트 밖의 모듈(설치한 라이브러리 · 파이썬 표준 라이브러리)입니다.' }
  }

  // ① 점 뒤의 이름: self.repo · user_service.create
  if (isAttr(ix, a)) {
    const dot = prevNonWs(S, a)
    const owner = /(\w+)\s*$/.exec(S.slice(Math.max(0, dot - 40), dot))?.[1]
    const refs = occurrences(S, name).filter((x) => isAttr(ix, x)).map((x) => locOf(ix, x, name.length))
    if (owner === 'self' || owner === 'cls') {
      const self = selfMember(ix, a, name)
      if (self) return self
    }
    const ext = projectDef(project, file, name)
    return {
      name, refs,
      def: ext && ext.file === file.path ? { ...locOf(ix, ix.starts[ext.line - 1] ?? 0, 0), kind: ext.kind, code: ext.code } : null,
      ext: ext && ext.file !== file.path ? ext : null,
      note: ext ? undefined : '객체의 속성 · 메서드입니다. 어떤 객체인지는 실행해 봐야 알 수 있어 정의 위치를 정하지 못했습니다.',
    }
  }

  // ② 보통 이름: 이 파일 안에서 담은 곳을 찾는다
  if (isKeywordArg(ix, a, name)) {
    return { name, def: null, ext: null, refs: [locOf(ix, a, name.length)], note: `함수에 값을 넘길 때 붙이는 이름표(키워드 인자)입니다. 받는 함수의 매개변수 ${name}에 들어갑니다.` }
  }
  const r = resolve(ix, a, name)
  if (r) {
    const d = pickDef(r.binds, a)
    const refs = occurrences(S, name)
      .filter((x) => !isAttr(ix, x) && !isKeywordArg(ix, x, name) && resolve(ix, x, name)?.scope === r.scope)
      .map((x) => locOf(ix, x, name.length))
    const loc = locOf(ix, d.o, name.length)
    if (d.kind === 'import로 가져온 이름') {
      const t = pyImportTarget(project, file, loc.line, name)
      if (t) return { name, def: null, ext: { ...t, kind: 'import한 파일의 정의' }, refs }
    }
    return { name, def: { ...loc, kind: d.kind, code: lineCode(file, loc.line) }, ext: null, refs }
  }

  const refs = occurrences(S, name).filter((x) => !isAttr(ix, x) && !isKeywordArg(ix, x, name)).map((x) => locOf(ix, x, name.length))
  const ext = projectDef(project, file, name)
  if (ext) return { name, def: null, ext, refs }
  return { name, def: null, ext: null, refs, note: BUILTIN[name] ?? '이 프로젝트 안에서 정의를 찾지 못했습니다 (외부 라이브러리 · 전역 변수일 수 있습니다).' }
}

/** self.name: 같은 class 안의 self.name = … (또는 메서드 def name) */
function selfMember(ix: PyIndex, o: number, name: string): IdentInfo | null {
  // o를 감싸는 class
  let s = scopeAt(ix, o)
  while (s && s.kind !== 'class') s = parentScope(ix, s)
  if (!s) return null
  const cls = s
  const S = ix.S
  const inClass = occurrences(S, name).filter((x) => x >= cls.begin && x <= cls.end)
  const selfRefs = inClass.filter((x) => isAttr(ix, x) && /\b(self|cls)\s*\.\s*$/.test(S.slice(Math.max(0, x - 8), x)))
  const method = inClass.find((x) => /\bdef\s+$/.test(S.slice(lineStartOf(ix, x), x)))
  const assign = selfRefs.find((x) => /^\s*(?::\s*[^=\n]+?)?\s*=(?!=)/.test(S.slice(x + name.length, lineEndOf(ix, x))))
  const at = method ?? assign
  const refs = [...(method !== undefined ? [method] : []), ...selfRefs].sort((p, q) => p - q).map((x) => locOf(ix, x, name.length))
  if (at === undefined) return { name, def: null, ext: null, refs, note: `${cls.name} 안에서 self.${name} 에 값을 넣는 곳을 찾지 못했습니다 (부모 클래스에 있을 수 있습니다).` }
  const loc = locOf(ix, at, name.length)
  return { name, def: { ...loc, kind: method !== undefined ? '메서드 선언' : `객체 속성 (self.${name} = …)`, code: lineCode(ix.file, loc.line) }, ext: null, refs }
}

// ---------------------------------------------------------------------------
// import 문 → 실제 파일
//   from .services import user_service  /  from app.ai.ask import ask_ai  /  import app.db as db
// ---------------------------------------------------------------------------

function joinPath(dir: string, rel: string): string {
  const out = dir ? dir.split('/') : []
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') out.pop()
    else out.push(seg)
  }
  return out.join('/')
}

/** 모듈 이름 → 프로젝트의 .py 파일 (외부 패키지면 null). level: 앞의 점 개수 (상대 import) */
function moduleFile(project: Project, from: SourceFile, mod: string, level: number): SourceFile | null {
  const paths = new Map(project.files.map((f) => [f.path, f]))
  const rel = mod.replace(/\./g, '/')
  if (level > 0) {
    let dir = from.path.includes('/') ? from.path.slice(0, from.path.lastIndexOf('/')) : ''
    for (let k = 1; k < level; k++) dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : ''
    const base = rel ? joinPath(dir, rel) : dir
    return paths.get(base + '.py') ?? paths.get(base + '/__init__.py') ?? null
  }
  if (!rel) return null
  // 절대 import: 경로 끝이 a/b.py 또는 a/b/__init__.py 인 파일 (가장 짧은 경로)
  const hits = project.files.filter((f) => ('/' + f.path).endsWith('/' + rel + '.py') || ('/' + f.path).endsWith('/' + rel + '/__init__.py'))
  hits.sort((x, y) => x.path.length - y.path.length)
  return hits[0] ?? null
}

/** 파일 안에서 이름이 정의된 줄 (def · class · 이름 = ). 못 찾으면 1 */
function lineInModule(project: Project, target: SourceFile, name: string): number {
  const sym = project.symbols.find((s) => s.file === target.path && s.name === name && s.kind !== 'file')
  if (sym) {
    // 데코레이터(@router.post …)가 붙은 함수면 def 줄로
    for (let l = sym.start; l <= Math.min(sym.end, sym.start + 10); l++) if (new RegExp(`\\b(def|class)\\s+${name}\\b`).test(target.lines[l - 1] ?? '')) return l
    return sym.start
  }
  const re = new RegExp(`^(?:async\\s+)?(?:def|class)\\s+${name}\\b|^${name}\\s*(?::[^=]+)?=(?!=)`)
  const k = target.lines.findIndex((l) => re.test(l))
  return k >= 0 ? k + 1 : 1
}

/** import 문(여러 줄 괄호 포함)의 시작 줄과 내용 */
function importStatement(file: SourceFile, line: number): { text: string; start: number } | null {
  let s = line
  while (s > 1 && line - s < 30 && !/^\s*(from|import)\b/.test(file.lines[s - 1] ?? '')) s--
  if (!/^\s*(from|import)\b/.test(file.lines[s - 1] ?? '')) return null
  let text = ''
  let depth = 0
  for (let e = s; e <= file.lines.length && e - s < 30; e++) {
    const l = (file.lines[e - 1] ?? '').replace(/#.*$/, '')
    text += l + '\n'
    for (const c of l) { if (c === '(') depth++; else if (c === ')') depth-- }
    if (depth <= 0 && !l.trimEnd().endsWith('\\')) {
      if (e < line) return null // 누른 줄까지 닿지 않는 다른 문장
      return { text, start: s }
    }
  }
  return null
}

/**
 * line 줄이 import 문이면 가져오는 파일과 그 안의 줄.
 * name: 누른 이름. null이면 모듈 이름을 누른 경우 → 파일 첫 줄
 */
export function pyImportTarget(project: Project | null | undefined, file: SourceFile, line: number, name: string | null): { file: string; line: number; code: string } | null {
  if (!project) return null
  const st = importStatement(file, line)
  if (!st) return null
  const done = (t: SourceFile, l: number) => ({ file: t.path, line: l, code: lineCode(t, l) })
  const from = /^\s*from\s+(\.*)([\w.]*)\s+import\s+([\s\S]*)$/.exec(st.text)
  if (from) {
    const level = from[1].length
    const mod = from[2]
    // a as b 에서 b를 눌렀으면 원래 이름 a
    const orig = name ? new RegExp(`(\\w+)\\s+as\\s+${name}\\b`).exec(from[3])?.[1] ?? name : null
    if (orig) {
      // from . import ask  → ask.py 모듈 자체
      const sub = moduleFile(project, file, mod ? `${mod}.${orig}` : orig, level)
      if (sub) return done(sub, 1)
    }
    const t = moduleFile(project, file, mod, level)
    if (!t) return null
    return done(t, orig ? lineInModule(project, t, orig) : 1)
  }
  const imp = /^\s*import\s+([\s\S]*)$/.exec(st.text)
  if (!imp) return null
  // import a.b as c, d
  for (const part of imp[1].split(',')) {
    const m = /^\s*([\w.]+)(?:\s+as\s+(\w+))?/.exec(part)
    if (!m) continue
    if (name && name !== m[2] && name !== m[1].split('.')[0] && !m[1].split('.').includes(name)) continue
    const t = moduleFile(project, file, m[1], 0)
    if (t) return done(t, 1)
  }
  return null
}

/** Ctrl+마우스 올리기 밑줄용: from 뒤 · import 뒤의 모듈 이름 글자 범위 (1부터, end는 포함 안 함) */
export function pyImportLinkRange(text: string): { start: number; end: number } | null {
  const m = /^(\s*from\s+)(\.*[\w.]*)/.exec(text) ?? /^(\s*import\s+)([\w.]+)/.exec(text)
  if (!m || !m[2]) return null
  return { start: m[1].length + 1, end: m[1].length + m[2].length + 1 }
}

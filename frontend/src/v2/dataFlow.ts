// 데이터 따라가기: 변수 하나가 "어디서 왔고(from) · 어디로 가는지(to)"를 파일을 넘나들며 찾는다.
//
// 같은 데이터라도 파일을 넘어갈 때마다 이름이 바뀐다.
//   예) SignupPage의 form → createUser(form)의 form → 서버의 req.body → register(input)의 input
// 이 파일은 그 "이름이 바뀌는 지점"을 하나씩 찾아 단계(Hop)로 만든다.
//
// 데이터가 다른 곳으로 옮겨 가는 길은 몇 가지뿐이다.
//   import(다른 파일에서 가져옴) · 매개변수(호출한 쪽이 넘겨줌) · 반환값(함수가 돌려줌)
//   state(공유 상자) · 구조 분해(객체에서 꺼냄) · HTTP 요청/응답(화면 ↔ 서버)
//
// 코드를 실행하지 않고 글자만 보고 판단하므로(규칙 기반) 놓치는 경우가 있다.
import { mask } from './analyzer.ts'
import { identAt } from './identRefs.ts'
import { FN_KINDS } from './syntaxFlow.ts'
import type { CodeSymbol, Project, SourceFile } from './types.ts'

// ---------------------------------------------------------------------------
// 결과 모양
// ---------------------------------------------------------------------------

export type HopKind =
  | 'origin'      // 처음 만들어진 곳
  | 'import'      // 다른 파일에서 가져옴
  | 'param'       // 매개변수로 받음
  | 'arg'         // 함수를 부르면서 넘겨줌
  | 'return'      // 함수가 돌려줌
  | 'state'       // state 상자에 넣음 / 꺼냄
  | 'destructure' // 객체에서 꺼냄
  | 'assign'      // 다른 이름에 담음
  | 'http'        // 화면 → 서버 요청
  | 'response'    // 서버 → 화면 응답
  | 'external'    // 외부 라이브러리에 넘김 (DB 저장 등)
  | 'use'         // 읽기만 함

export interface Hop {
  kind: HopKind
  file: string
  line: number
  /** 이 단계에서 데이터의 이름 */
  name: string
  /** 그 줄의 코드 */
  code: string
  /** 무슨 일이 일어나는지 한 문장 */
  text: string
  /** 들여쓰기 깊이 (가지가 갈라질 때) */
  depth: number
}

export interface DataTrace {
  name: string
  here: Hop
  /** 처음 만들어진 곳 → … → 여기 바로 앞 (순서대로) */
  from: Hop[]
  /** 여기 → 다음 → … (실행 순서대로, 가지는 depth로 들여씀) */
  to: Hop[]
}

export const HOP_LABEL: Record<HopKind, { icon: string; label: string }> = {
  origin: { icon: '✨', label: '처음 만들어짐' },
  import: { icon: '📦', label: 'import' },
  param: { icon: '📥', label: '매개변수로 받음' },
  arg: { icon: '📤', label: '넘겨줌' },
  return: { icon: '↩️', label: '반환값' },
  state: { icon: '🗃', label: 'state' },
  destructure: { icon: '✂️', label: '구조 분해' },
  assign: { icon: '🏷', label: '이름 바꿔 담기' },
  http: { icon: '🌐', label: 'HTTP 요청 (화면 → 서버)' },
  response: { icon: '🌐', label: 'HTTP 응답 (서버 → 화면)' },
  external: { icon: '🧩', label: '외부 라이브러리' },
  use: { icon: '👀', label: '읽기' },
}

// 한 번에 너무 많이 찾지 않도록 한도
const MAX_HOPS = 40
const MAX_DEPTH = 8

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'request', 'fetch'])

// ---------------------------------------------------------------------------
// 파일 텍스트 도구: 주석 · 문자열 내용을 지운 텍스트(bare)로 괄호 구조를 본다 (위치는 원본과 같다)
// ---------------------------------------------------------------------------

interface Text {
  file: SourceFile
  /** 주석 · 문자열을 공백으로 지운 파일 전체 */
  S: string
  /** 각 줄이 S에서 시작하는 위치 */
  starts: number[]
}

const textCache = new WeakMap<SourceFile, Text>()

/** Python 파일인가 (const 없이 "이름 = 값"으로 담고, 메서드의 첫 매개변수가 self 다) */
const isPy = (file: SourceFile) => file.language === 'python'

function textOf(file: SourceFile): Text {
  const cached = textCache.get(file)
  if (cached) return cached
  const html = /\.(jsp|html?)$/i.test(file.path)
  const S = mask(file.lines, { backtick: true, html, python: isPy(file) }).bare.join('\n')
  const starts = [0]
  for (let i = 0; i < S.length; i++) {
    if (S[i] === '\n') starts.push(i + 1)
  }
  const t = { file, S, starts }
  textCache.set(file, t)
  return t
}

/** (줄, 칸) → S 안의 위치. 줄 · 칸은 1부터 */
const offsetOf = (t: Text, line: number, col: number) => (t.starts[line - 1] ?? 0) + col - 1

/** S 안의 위치 → (줄, 칸) */
function lineColOf(t: Text, offset: number): { line: number; col: number } {
  let line = 0
  while (line + 1 < t.starts.length && t.starts[line + 1] <= offset) line++
  return { line: line + 1, col: offset - t.starts[line] + 1 }
}

const codeAt = (file: SourceFile, line: number) => (file.lines[line - 1] ?? '').trim().slice(0, 160)

const OPENERS = '([{'
const CLOSERS = ')]}'

/** S[open]의 여는 괄호와 짝인 닫는 괄호 위치 (없으면 -1) */
function matchingClose(S: string, open: number): number {
  let depth = 0
  for (let i = open; i < S.length; i++) {
    if (OPENERS.includes(S[i])) depth++
    else if (CLOSERS.includes(S[i])) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** 괄호 안(open+1 ~ close-1)을 깊이 0의 쉼표로 나눈 구간들 */
function splitArgs(S: string, open: number, close: number): { start: number; end: number }[] {
  const parts: { start: number; end: number }[] = []
  let depth = 0
  let start = open + 1
  for (let i = open + 1; i < close; i++) {
    const c = S[i]
    if (OPENERS.includes(c)) depth++
    else if (CLOSERS.includes(c)) depth--
    else if (c === ',' && depth === 0) {
      parts.push({ start, end: i })
      start = i + 1
    }
  }
  if (S.slice(start, close).trim()) parts.push({ start, end: close })
  return parts
}

/** S의 구간을 원본 코드 글자로 (bare는 문자열이 지워져 있으므로 원본에서 가져온다) */
function originalSlice(t: Text, start: number, end: number): string {
  const a = lineColOf(t, start)
  const b = lineColOf(t, end)
  const lines = t.file.lines.slice(a.line - 1, b.line)
  if (!lines.length) return ''
  lines[lines.length - 1] = lines[lines.length - 1].slice(0, b.col - 1)
  lines[0] = lines[0].slice(a.col - 1)
  return lines.join(' ').replace(/\s+/g, ' ').trim()
}

/** 위치 바로 앞의 "이름.이름.이름" (예: userService.register, api.post) */
function nameChainBefore(S: string, end: number): { text: string; start: number } | null {
  let k = end - 1
  while (k >= 0 && /\s/.test(S[k])) k--
  // 제네릭 useState<User[]>( 의 <…> 는 건너뛴다
  if (S[k] === '>') {
    let depth = 0
    for (; k >= 0; k--) {
      if (S[k] === '>') depth++
      else if (S[k] === '<') { depth--; if (depth === 0) { k--; break } }
    }
    while (k >= 0 && /\s/.test(S[k])) k--
  }
  const m = /([\w$]+(?:\s*\??\.\s*[\w$]+)*)$/.exec(S.slice(Math.max(0, k - 120), k + 1))
  if (!m) return null
  return { text: m[1].replace(/\s+/g, '').replace(/\?\./g, '.'), start: k + 1 - m[1].length }
}

const lastPart = (chain: string) => chain.split('.').pop() ?? chain
const CONTROL_WORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'typeof', 'await'])

// ---------------------------------------------------------------------------
// 위치 pos의 값이 "어떤 함수 호출의 몇 번째 인자"인지
// ---------------------------------------------------------------------------

interface CallSpot {
  /** 불린 함수 이름 (예: createUser, api.post, setForm) */
  callee: string
  calleeOffset: number
  /** 몇 번째 인자인지 (0부터) */
  argIndex: number
  /** 그 인자의 원본 코드 (예: form, { ...input, password: hashed }) */
  argText: string
  /** JSX 속성으로 넘긴 경우 <Comp prop={값}> 의 prop 이름 */
  jsxProp?: string
  line: number
}

/** pos를 감싸는 가장 안쪽 함수 호출 · JSX 속성. 없으면 null */
function callAround(t: Text, pos: number): CallSpot | null {
  const S = t.S
  let depth = 0
  for (let k = pos - 1; k >= 0 && pos - k < 800; k--) {
    const c = S[k]
    if (CLOSERS.includes(c)) { depth++; continue }
    if (c === ';' && depth === 0) return null
    if (!OPENERS.includes(c)) continue
    if (depth > 0) { depth--; continue }

    // 감싸는 여는 괄호를 찾았다
    if (c === '(') {
      // (u) => ( … ) 처럼 화살표 함수 본문을 여는 괄호면, 그 안에서 쓰기만 한 것 (밖의 호출에 넘긴 게 아니다)
      if (S.slice(Math.max(0, k - 4), k).trim().endsWith('=>')) return null
      const chain = nameChainBefore(S, k)
      if (!chain || CONTROL_WORDS.has(chain.text)) {
        if (chain && chain.text !== 'await') return null // if ( … ) 등은 호출이 아니다
        continue // ( … ) 로 묶기만 한 괄호 → 더 바깥을 본다
      }
      const close = matchingClose(S, k)
      if (close < 0) return null
      const args = splitArgs(S, k, close)
      const argIndex = args.findIndex((a) => pos >= a.start && pos < a.end)
      if (argIndex < 0) return null
      return {
        callee: chain.text, calleeOffset: chain.start, argIndex,
        argText: originalSlice(t, args[argIndex].start, args[argIndex].end),
        line: lineColOf(t, pos).line,
      }
    }
    if (c === '{') {
      // JSX 속성 prop={ … } 인가?
      const before = S.slice(Math.max(0, k - 60), k)
      const prop = /([\w$]+)\s*=\s*$/.exec(before)
      if (prop) {
        const tag = /<([A-Za-z][\w$.]*)[^<>]*$/.exec(S.slice(Math.max(0, k - 400), k))
        if (!tag) return null
        const close = matchingClose(S, k)
        return {
          callee: tag[1], calleeOffset: k - 400 + tag.index + 1, argIndex: 0,
          argText: originalSlice(t, k + 1, close < 0 ? k + 1 : close), jsxProp: prop[1],
          line: lineColOf(t, pos).line,
        }
      }
      // 객체 리터럴 { ...form, email } 안이면 더 바깥(그 객체를 넘기는 호출)을 본다
      const prev = S.slice(Math.max(0, k - 3), k).trim()
      const isBlock = prev.endsWith(')') || prev.endsWith('=>') || /\b(else|try|do)$/.test(S.slice(Math.max(0, k - 6), k).trim())
      if (isBlock) return null
      // <td>{u.email}</td> 처럼 태그 사이의 { } 는 화면에 보여주기만 한다
      if (prev.endsWith('>')) return null
      continue
    }
    // [ … ] 배열 안 → 더 바깥
  }
  return null
}

// ---------------------------------------------------------------------------
// 프로젝트 정보: 함수 · 호출 관계
// ---------------------------------------------------------------------------

const fileOf = (p: Project, path: string) => p.files.find((f) => f.path === path) ?? null

/** 그 줄을 감싸는 가장 안쪽 함수 · 메서드 · 컴포넌트 */
function fnAt(p: Project, path: string, line: number): CodeSymbol | null {
  const fns = p.symbols.filter((s) => s.file === path && FN_KINDS.has(s.kind) && s.start <= line && s.end >= line)
  fns.sort((a, b) => (a.end - a.start) - (b.end - b.start))
  return fns[0] ?? null
}

const symbolById = (p: Project, id: string) => p.symbols.find((s) => s.id === id) ?? null

/** 이 파일 · 줄에서 일어나는 호출 관계 (분석기가 찾아 둔 것) */
const callsOnLine = (p: Project, path: string, line: number) =>
  p.calls.filter((c) => c.line === line && symbolById(p, c.from)?.file === path)

/** 호출 이름(예: userService.register)이 가리키는 프로젝트 함수 */
function resolveCallee(p: Project, path: string, line: number, callee: string): CodeSymbol | null {
  const short = lastPart(callee)
  // ① 분석기가 이 줄에서 찾아 둔 호출 중 이름이 맞는 것
  for (const c of callsOnLine(p, path, line)) {
    const s = symbolById(p, c.to)
    if (s && s.file && (s.name === short || s.id.endsWith('.' + short) || s.id.endsWith('#' + short))) return s
  }
  // ② 프로젝트 전체에서 같은 이름의 함수 (같은 파일 먼저)
  //    a.b.create 처럼 앞에 객체가 있으면, 그 객체 이름이 함수의 주인(userRepository 등)과 같을 때만
  //    (prisma.user.create 를 프로젝트의 userRepository.create 로 착각하지 않게)
  const parts = callee.split('.')
  const receiver = parts.length > 1 ? parts[parts.length - 2].toLowerCase() : null
  const same = p.symbols.filter((s) => {
    if (!s.file || !FN_KINDS.has(s.kind)) return false
    if (s.id.endsWith('.' + callee) || s.id.endsWith('#' + callee)) return true
    if (s.name !== short) return false
    if (!receiver) return true
    const owner = (s.id.split('#')[1] ?? '').split('.').slice(0, -1).pop()?.toLowerCase()
    return owner === receiver
  })
  return same.find((s) => s.file === path) ?? same[0] ?? null
}

/** 이 줄의 HTTP 요청이 도착하는 서버 주소(route) 심볼 */
function routeCalledOn(p: Project, path: string, line: number): CodeSymbol | null {
  for (const c of callsOnLine(p, path, line)) {
    const s = symbolById(p, c.to)
    if (s && (s.kind === 'route' || s.http) && /^(GET|POST|PUT|PATCH|DELETE|ANY)\b/.test(c.text)) return s
  }
  return null
}

/** route가 요청을 넘기는 서버 함수들 (미들웨어 → 처리 함수 순) */
function handlersOf(p: Project, route: CodeSymbol): CodeSymbol[] {
  // 주소를 가진 함수 자체가 처리 함수인 경우 (Spring @PostMapping 메서드 · FastAPI @router.post 함수)
  //  → 그 함수가 부르는 다른 함수들은 처리 함수가 아니라 "처리 중에 부르는 함수"다
  if (route.kind !== 'route' && route.file && FN_KINDS.has(route.kind)) return [route]
  const out: CodeSymbol[] = []
  for (const c of p.calls.filter((x) => x.from === route.id)) {
    const s = symbolById(p, c.to)
    if (s && s.file && FN_KINDS.has(s.kind)) out.push(s)
  }
  // route 자체가 처리 함수인 경우 (Spring @PostMapping 메서드 등)
  if (!out.length && route.file && FN_KINDS.has(route.kind)) out.push(route)
  return out
}

/** 함수의 매개변수 목록 (이름과 위치). 구조 분해 { a, b } 는 그 안의 이름들 */
interface Param {
  name: string
  line: number
  col: number
  inner: string[]
  /** 매개변수 하나의 원본 코드 (예: body: UserCreate · db: Session = Depends(get_db)) */
  decl: string
}

function paramsOf(p: Project, fn: CodeSymbol): Param[] {
  const file = fileOf(p, fn.file)
  if (!file) return []
  const t = textOf(file)
  const from = offsetOf(t, fn.start, 1)
  const head = t.S.slice(from, from + 600)
  // 함수 이름 뒤의 첫 '(' (이름을 못 찾으면 첫 '(')
  const nameAt = head.search(new RegExp(`(?<![\\w$])${fn.name.replace(/[$.]/g, '\\$&')}(?![\\w$])`))
  const open = head.indexOf('(', Math.max(0, nameAt))
  if (open < 0) return []
  const close = matchingClose(t.S, from + open)
  if (close < 0) return []
  const out: Param[] = []
  for (const a of splitArgs(t.S, from + open, close)) {
    const raw = t.S.slice(a.start, a.end)
    // Java: @RequestBody UserDto dto → 마지막 이름
    // Python: body: UserCreate = … · *args · **kw → 앞의 이름 (* 는 떼고)
    const java = file.language === 'java'
    const m = java ? /([\w$]+)\s*$/.exec(raw.replace(/=.*$/s, '')) : /^\s*(?:\.\.\.|\*{1,2})?\s*([\w$]+|\{[^}]*\}|\[[^\]]*\])/.exec(raw)
    if (!m) continue
    const token = m[1]
    // Python 메서드의 self · cls 는 부르는 쪽이 넘기는 값이 아니다 (obj.save(data) 의 data 가 첫 값)
    if (isPy(file) && !out.length && (token === 'self' || token === 'cls')) continue
    const at = lineColOf(t, a.start + raw.indexOf(token))
    const inner = token.startsWith('{') || token.startsWith('[') ? [...token.matchAll(/([\w$]+)\s*(?=[,}\]=:]|$)/g)].map((x) => x[1]) : []
    out.push({ name: token, line: at.line, col: at.col, inner, decl: originalSlice(t, a.start, a.end) })
  }
  return out
}

/** 함수 안의 return 문들: 돌려주는 식의 원본 코드와 위치 */
function returnsOf(p: Project, fn: CodeSymbol): { line: number; col: number; expr: string }[] {
  const file = fileOf(p, fn.file)
  if (!file) return []
  const t = textOf(file)
  const from = offsetOf(t, fn.start, 1)
  const to = offsetOf(t, fn.end + 1, 1)
  const body = t.S.slice(from, to)
  const out: { line: number; col: number; expr: string }[] = []
  for (const m of body.matchAll(/\breturn\b[ \t]*(?=[^\s;}])/g)) {
    const start = from + m.index! + m[0].length
    const end = statementEnd(t.S, start)
    out.push({ ...lineColOf(t, start), expr: originalSlice(t, start, end) })
  }
  // 화살표 함수의 바로 돌려주기: (x) => 식
  if (!out.length) {
    const arrow = /=>\s*(?!\{)/.exec(body)
    if (arrow) {
      const start = from + arrow.index + arrow[0].length
      out.push({ ...lineColOf(t, start), expr: originalSlice(t, start, statementEnd(t.S, start)) })
    }
  }
  return out
}

/** start에서 시작하는 식이 끝나는 곳: 깊이 0의 ; , 또는 감싸는 괄호가 닫히는 곳, 또는 이어지지 않는 줄바꿈 */
function statementEnd(S: string, start: number): number {
  let depth = 0
  for (let i = start; i < S.length; i++) {
    const c = S[i]
    if (OPENERS.includes(c)) depth++
    else if (CLOSERS.includes(c)) {
      if (depth === 0) return i
      depth--
    } else if (depth === 0 && (c === ';' || c === ',')) return i
    else if (depth === 0 && c === '\n') {
      const next = S.slice(i + 1, i + 40).trimStart()
      if (!/^(\.|\?|:|&&|\|\||\+|-|\*)/.test(next)) return i
    }
  }
  return S.length
}

/** "이름" 또는 "이름.속성.속성" 인 식이면 그 맨 앞 이름 (그 외에는 null) */
function baseName(expr: string): { base: string; path: string[] } | null {
  const e = expr.replace(/^await\s+/, '').replace(/^\.\.\./, '').replace(/\s+/g, '').replace(/\?\./g, '.').replace(/!$/, '')
  const m = /^([A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$]*)*)$/.exec(e)
  if (!m) return null
  return { base: m[1], path: m[2] ? m[2].slice(1).split('.') : [] }
}

/** 식이 "함수호출(…)"로 시작하면 그 함수 이름 (await · .then 앞까지) */
function calleeOfExpr(expr: string): string | null {
  const e = expr.replace(/^await\s+/, '')
  const m = /^([A-Za-z_$][\w$]*(?:\s*\??\.\s*[\w$]+)*)\s*(?:<[^()]*>)?\s*\(/.exec(e)
  return m ? m[1].replace(/\s+/g, '').replace(/\?\./g, '.') : null
}

/**
 * 구조 분해 패턴에서 이름이 꺼내는 자리 이름.
 *   const { project: p } = …  → p 는 "project" 자리
 *   const { users } = …       → users 는 "users" 자리
 *   const [a, b] = …          → 배열이면 undefined
 */
function keyOfPattern(textBefore: string, name: string): string | undefined {
  const open = Math.max(textBefore.lastIndexOf('{'), textBefore.lastIndexOf('['))
  if (open < 0 || textBefore[open] === '[') return undefined
  const renamed = new RegExp(`([\\w$]+)\\s*:\\s*${name.replace(/\$/g, '\\$')}$`).exec(textBefore.trimEnd())
  return renamed ? renamed[1] : name
}

/** 객체 리터럴 { a: x, b } 에서 key 자리에 넣은 값의 코드 ({ b } 처럼 줄여 쓴 것은 b) */
function valueOfKey(objectText: string, key: string): string | null {
  const inner = objectText.trim().replace(/^\{/, '').replace(/\}$/, '')
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const c of inner) {
    if (OPENERS.includes(c)) depth++
    if (CLOSERS.includes(c)) depth--
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; continue }
    cur += c
  }
  parts.push(cur)
  for (const raw of parts) {
    const part = raw.trim()
    if (part === key) return key
    // Python 사전은 키에 따옴표를 붙인다: {"project": p}
    const m = /^['"]?([\w$]+)['"]?\s*:\s*([\s\S]+)$/.exec(part)
    if (m && m[1] === key) return m[2].trim()
  }
  return null
}

/** 줄 안에서 이름이 처음 나오는 칸 (1부터, 없으면 -1) */
function colOfName(file: SourceFile, line: number, name: string, after = 0): number {
  const t = textOf(file)
  const lineText = t.S.slice(t.starts[line - 1], (t.starts[line] ?? t.S.length + 1) - 1)
  // 앞에 . 이 붙은 속성(obj.name)은 빼고, 펼치기(...name)는 포함한다
  const re = new RegExp(`(?<![\\w$])(?<![^.]\\.)${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  re.lastIndex = after
  const m = re.exec(lineText)
  return m ? m.index + 1 : -1
}

/**
 * 호출의 인자 목록에서 매개변수 하나에 들어가는 값.
 * Python은 이름을 붙여 넘길 수 있다: save(data=x) 이면 순서와 상관없이 data 자리에 x
 */
function pickArg(args: string[], index: number, paramName: string | undefined): string | undefined {
  if (paramName) {
    for (const a of args) {
      const m = /^(\w+)\s*=(?!=)\s*([\s\S]+)$/.exec(a.trim())
      if (m && m[1] === paramName) return m[2].trim()
    }
  }
  const positional = args.filter((a) => !/^\w+\s*=(?!=)/.test(a.trim()))
  return positional[index]
}

/** 인자 코드가 이름표를 붙여 넘긴 것(name=값)이면 [이름, 값] */
function keywordArg(argText: string): [string, string] | null {
  const m = /^(\w+)\s*=(?!=)\s*([\s\S]+)$/.exec(argText.trim())
  return m ? [m[1], m[2].trim()] : null
}

/**
 * 화면이 HTTP 요청 본문에 실어 보낸 값의 코드 (요청 줄에서 찾는다)
 *   fetch(url, { body: JSON.stringify(form) })  → form
 *   axios.post(url, form) · api.post(url, form) → form
 */
function requestBodyOn(file: SourceFile, line: number): string | null {
  const tx = textOf(file)
  const from = tx.starts[line - 1] ?? 0
  const area = tx.S.slice(from, from + 600)
  // JSON.stringify(x) · json(x) · toJson(x) 로 감싸 보냈으면 안의 x
  const unwrap = (expr: string) => /^(?:JSON\.stringify|\w*json\w*)\(([\s\S]*)\)$/i.exec(expr.trim())?.[1].trim() ?? expr.trim()
  // ① 옵션 객체의 body: 값 ({ … } 안의 것만. (body: LearnRequest) 같은 매개변수 타입 표시는 아니다)
  for (const key of area.matchAll(/\bbody\s*:\s*/g)) {
    if (enclosingOpener(tx.S, from + key.index) !== '{') continue
    const start = from + key.index + key[0].length
    return unwrap(originalSlice(tx, start, statementEnd(tx.S, start)))
  }
  // ② { ...json(body), signal } 처럼 펼쳐 넣은 json(…)
  const spread = /\.\.\.\s*(\w*json\w*\([^()]*\))/i.exec(area)
  if (spread) return unwrap(spread[1])
  // ③ axios.post(url, data) · req(url, json(data)): 두 번째 값 (method · headers 만 담은 옵션 객체는 본문이 아니다)
  const call = /[\w$]\s*(?:<[^()]*>)?\s*\(/.exec(area)
  if (!call) return null
  const open = from + call.index + call[0].length - 1
  const close = matchingClose(tx.S, open)
  if (close < 0) return null
  const args = splitArgs(tx.S, open, close).map((a) => originalSlice(tx, a.start, a.end))
  if (args.length < 2) return null
  if (/^\{[\s\S]*\b(method|headers|signal|credentials|params)\s*:/.test(args[1].trim())) return null
  return unwrap(args[1])
}

/** S[pos]를 감싸는 가장 안쪽 여는 괄호 글자 (없으면 '') */
function enclosingOpener(S: string, pos: number): string {
  let depth = 0
  for (let k = pos - 1; k >= 0 && pos - k < 2000; k--) {
    if (CLOSERS.includes(S[k])) depth++
    else if (OPENERS.includes(S[k])) {
      if (depth === 0) return S[k]
      depth--
    }
  }
  return ''
}

/** 서버 주소의 변수 자리 이름들: /users/{user_id} · /users/:id · /users/<int:id> */
function pathParamsOf(route: CodeSymbol): string[] {
  const path = route.http?.path ?? ''
  return [...path.matchAll(/\{(\w+)(?::[^}]*)?\}|:(\w+)|<(?:\w+:)?(\w+)>/g)].map((m) => m[1] ?? m[2] ?? m[3])
}

/**
 * FastAPI 처리 함수에서 요청 본문을 받는 매개변수: 주소 자리 · Depends(…) · Request 등을 뺀 "모델 타입" 매개변수
 *   def create_user(body: UserCreate, db: Session = Depends(get_db))  → body
 */
function pyBodyParam(params: Param[], route: CodeSymbol): Param | undefined {
  const inPath = new Set(pathParamsOf(route))
  return params.find((x) => {
    if (inPath.has(x.name)) return false
    const decl = /^\s*\w+\s*:\s*([\w.[\]| ]+)(\s*=\s*([\w.]+))?/.exec(x.decl)
    if (!decl) return false
    const type = decl[1].trim()
    if (/^(int|str|float|bool|Request|Response|BackgroundTasks|Session|UploadFile|WebSocket)\b/.test(type)) return false
    if (decl[3] && /^(Depends|Header|Query|Path|Cookie|File|Form)$/.test(decl[3])) return false
    return /^[A-Z]|^(dict|list)\b/.test(type)
  })
}

// ---------------------------------------------------------------------------
// 따라가기
// ---------------------------------------------------------------------------

/** 따라갈 대상: 파일 · 위치의 이름 (+ 속성 경로. req.body면 base=req, path=[body]) */
interface Target { file: SourceFile; line: number; col: number; base: string; path: string[] }

const fullName = (t: Target) => [t.base, ...t.path].join('.')

class Tracer {
  hops = 0
  seen = new Set<string>()

  private p: Project

  constructor(p: Project) {
    this.p = p
  }

  private hop(kind: HopKind, file: SourceFile, line: number, name: string, text: string, depth: number): Hop {
    this.hops++
    return { kind, file: file.path, line, name, code: codeAt(file, line), text, depth }
  }

  private full() { return this.hops >= MAX_HOPS }

  // ======================= 어디서 왔나 (거꾸로) =======================

  /** 처음 만들어진 곳 → … → t의 정의 순서의 단계들 */
  from(t: Target, depth = 0): Hop[] {
    if (this.full() || depth > MAX_DEPTH) return []
    const key = `from:${t.file.path}:${t.line}:${fullName(t)}`
    if (this.seen.has(key)) return []
    this.seen.add(key)

    const info = identAt(t.file, t.line, t.col, this.p)
    if (!info) return []
    const name = fullName(t)

    // 다른 파일에서 import로 가져온 이름
    if (info.ext) {
      const ext = fileOf(this.p, info.ext.file)
      if (!ext) return []
      return [this.hop('import', ext, info.ext.line, info.name, `${ext.name}에서 정의한 ${info.name}을(를) import로 가져와 씁니다.`, 0)]
    }
    if (!info.def) {
      return [this.hop('origin', t.file, t.line, name, info.note ?? '정의를 찾지 못했습니다.', 0)]
    }

    const def = info.def
    const defLine = def.line
    const lineCode = t.file.lines[defLine - 1] ?? ''

    if (def.kind.includes('매개변수')) return this.fromParam(t, defLine, depth)
    if (def.kind.includes('catch')) {
      return [this.hop('origin', t.file, defLine, name, 'try 안에서 에러가 나면 catch(except)가 그 에러 객체를 이 이름으로 받습니다.', 0)]
    }
    if (def.kind.includes('반복 변수') && isPy(t.file)) return this.fromLoop(t, defLine, depth)
    if (def.kind.includes('구조 분해') || def.kind.includes('변수 선언')) {
      // const [form, setForm] = useState(…) → state
      if (/\buseState\b|\buseReducer\b/.test(lineCode)) return this.fromState(t, defLine, depth)
      return this.fromInit(t, defLine, def.col, def.kind.includes('구조 분해'), depth)
    }
    return [this.hop('origin', t.file, defLine, name, `여기서 ${def.kind}으로 만들어집니다.`, 0)]
  }

  /** Python: for item in items: → items의 항목을 하나씩 꺼낸다 */
  private fromLoop(t: Target, defLine: number, depth: number): Hop[] {
    const tx = textOf(t.file)
    const lineText = tx.S.slice(tx.starts[defLine - 1], (tx.starts[defLine] ?? tx.S.length + 1) - 1)
    const m = new RegExp(`\\bfor\\s+[\\w\\s,()]*\\b${t.base}\\b[\\w\\s,()]*\\bin\\b`).exec(lineText)
    const name = fullName(t)
    if (!m) return [this.hop('origin', t.file, defLine, name, '반복문(for)이 하나씩 꺼내 주는 값입니다.', 0)]
    const start = tx.starts[defLine - 1] + m.index + m[0].length
    // 목록 식의 끝: 줄 끝의 ':' (for 문) 또는 ']' · ')' (목록 만들기 [x for x in xs])
    let end = statementEnd(tx.S, start)
    const colon = tx.S.slice(start, end).search(/:\s*$/)
    if (colon >= 0) end = start + colon
    const list = originalSlice(tx, start, end).replace(/\bif\b[\s\S]*$/, '').trim()
    const here = this.hop('param', t.file, defLine, t.base, `for 반복이 ${list}의 항목을 하나씩 ${t.base}(으)로 꺼내 줍니다.`, 0)
    return [...this.fromExpr(t.file, defLine, list, depth), here]
  }

  /** 매개변수: 이 함수를 부르는 쪽이 넘겨준 값 */
  private fromParam(t: Target, defLine: number, depth: number): Hop[] {
    const fn = fnAt(this.p, t.file.path, defLine)
    const name = fullName(t)
    if (!fn) {
      return [this.hop('param', t.file, defLine, name, '이 자리에서 만든 함수의 매개변수입니다. 그 함수를 부르는 쪽이 값을 넘겨줍니다.', 0)]
    }
    const params = paramsOf(this.p, fn)
    const index = params.findIndex((x) => x.name === t.base || x.inner.includes(t.base))
    const param = params[index]
    const how = param?.inner.length
      ? (fn.kind === 'component' ? `${fn.name} 컴포넌트가 props에서 ${t.base}을(를) 꺼내 받습니다.` : `${fn.name}이(가) 넘겨받은 객체에서 ${t.base}을(를) 꺼내 받습니다.`)
      : `${fn.name}이(가) 불릴 때 ${index + 1}번째 값을 ${t.base}(이)라는 이름으로 받습니다.`
    const here = this.hop('param', t.file, defLine, name, how, 0)

    // FastAPI: db: Session = Depends(get_db) → 프레임워크가 get_db()를 불러 넣어 준다
    const dep = param && isPy(t.file) ? /=\s*Depends\(\s*([\w.]*)/.exec(param.decl) : null
    if (dep) {
      return [{ ...here, kind: 'external', text: `FastAPI가 요청마다 ${dep[1] ? dep[1] + '( )를 불러 그 결과를' : '값을'} ${t.base}에 넣어 줍니다 (Depends: 의존성 주입).` }]
    }

    const callers = this.p.calls.filter((c) => c.to === fn.id)
    if (!callers.length) return [{ ...here, text: here.text + ' (이 함수를 부르는 곳을 찾지 못했습니다)' }]
    const call = callers[0]
    const caller = symbolById(this.p, call.from)
    const callerFile = caller?.file ? fileOf(this.p, caller.file) : null
    if (!caller || !callerFile) return [here]

    // ① 서버 주소(route)가 요청을 넘김: (req, res) → 화면이 보낸 요청
    if (caller.kind === 'route' || /^(handler|middleware):/.test(call.text)) {
      // Flask · FastAPI: 주소의 <item_id> · {item_id} 자리가 매개변수로 들어온다
      if (pathParamsOf(caller).includes(t.base)) {
        const routeFile = fileOf(this.p, caller.file)
        const label = caller.http ? `${caller.http.method} ${caller.http.path}` : caller.name
        const http = routeFile ? [this.hop('http', routeFile, caller.start, t.base, `${label} 주소로 요청이 오면, 주소의 {${t.base}} 자리 값을 꺼내 넘겨줍니다.`, 0)] : []
        return [...http, { ...here, text: `서버의 ${fn.name}이(가) 주소의 {${t.base}} 자리 값을 ${t.base}(으)로 받습니다.` }]
      }
      const what = t.path[0] === 'body' ? `, 그 안의 본문이 ${t.base}.body 입니다` : ''
      const serverHop = { ...here, text: `서버의 ${fn.name}이(가) 요청 정보를 ${t.base}(으)로 받습니다${what}.` }
      return [...this.fromRequest(caller, t, depth), serverHop]
    }
    // ①' 화면의 HTTP 요청이 이 함수(서버 주소를 가진 처리 함수)로 바로 온다: FastAPI · Spring · Nest
    if (/^(GET|POST|PUT|PATCH|DELETE)\b/.test(call.text) && fn.http) {
      const inPath = pathParamsOf(fn).includes(t.base)
      const text = inPath ? `서버의 ${fn.name}이(가) 주소의 {${t.base}} 자리 값을 ${t.base}(으)로 받습니다.`
        : `서버의 ${fn.name}이(가) 요청 본문(body)을 ${t.base}(으)로 받습니다.`
      return [...this.fromHttpParam(fn, call, callerFile, t, depth), { ...here, text }]
    }
    // ② 화면 이벤트: onSubmit={handleSubmit} → 브라우저가 이벤트 정보를 넘김
    const event = /\b(on[A-Z]\w*)\s*=\s*\{/.exec(call.text)
    if (event) {
      return [this.hop('origin', callerFile, call.line, name, `화면에서 ${event[1]} 이벤트가 일어나면 브라우저가 이벤트 정보를 넘겨줍니다.`, 0), here]
    }
    // ③ JSX: <UserTable users={users} /> → props
    if (call.text.trim().startsWith('<')) {
      const prop = param?.inner.includes(t.base) ? t.base : t.path[0] ?? t.base
      const spot = this.jsxPropValue(callerFile, call.line, fn.name, prop)
      if (!spot) return [here]
      const argHop = this.hop('arg', callerFile, spot.line, spot.expr, `<${fn.name} ${prop}={${spot.expr}} /> 로 props를 넘겨줍니다.`, 0)
      return [...this.fromExpr(callerFile, spot.line, spot.expr, depth), argHop, here]
    }
    // ④ 보통 함수 호출: createUser(form)
    const args = this.argsOfCallOn(callerFile, call.line, fn.name)
    const arg = args ? pickArg(args, index, param?.name) : undefined
    if (!arg) return [here]
    const argHop = this.hop('arg', callerFile, call.line, arg, `${fn.name}(${args!.join(', ')}) 로 부르면서 넘겨줍니다.`, 0)
    return [...this.fromExpr(callerFile, call.line, arg, depth), argHop, here]
  }

  /**
   * 서버 주소를 가진 처리 함수의 매개변수 (FastAPI 등): 주소의 {자리}에 담겨 오거나, 요청 본문(body)으로 온다
   *   화면: req('/users', { body: JSON.stringify(form) })  →  서버: def create_user(body: UserCreate)
   */
  private fromHttpParam(fn: CodeSymbol, call: { line: number }, reqFile: SourceFile, t: Target, depth: number): Hop[] {
    const label = fn.http ? `${fn.http.method} ${fn.http.path}` : fn.name
    if (pathParamsOf(fn).includes(t.base)) {
      return [this.hop('http', reqFile, call.line, t.base, `화면이 ${label} 요청을 보낼 때 주소의 {${t.base}} 자리에 값을 넣어 보냅니다.`, 0)]
    }
    const body = requestBodyOn(reqFile, call.line)
    const httpHop = this.hop('http', reqFile, call.line, body ?? label, body
      ? `화면이 서버로 ${label} 요청을 보내면서 ${body}을(를) 본문(body)에 실어 보냅니다. 서버는 이것을 ${t.base}(으)로 받습니다.`
      : `화면이 서버로 ${label} 요청을 보냅니다.`, 0)
    if (!body) return [httpHop]
    return [...this.fromExpr(reqFile, call.line, body, depth), httpHop]
  }

  /** 서버 처리 함수의 req(.body): 화면에서 보낸 HTTP 요청 */
  private fromRequest(route: CodeSymbol, t: Target, depth: number): Hop[] {
    const label = route.http ? `${route.http.method} ${route.http.path}` : route.name
    const requests = this.p.calls.filter((c) => c.to === route.id && /^(GET|POST|PUT|PATCH|DELETE)\b/.test(c.text))
    const req = requests[0]
    const reqFn = req ? symbolById(this.p, req.from) : null
    const reqFile = reqFn?.file ? fileOf(this.p, reqFn.file) : null
    if (!req || !reqFile) {
      const routeFile = fileOf(this.p, route.file)
      return routeFile ? [this.hop('http', routeFile, route.start, fullName(t), `${label} 주소로 요청이 오면 서버가 요청 정보를 넘겨줍니다.`, 0)] : []
    }
    // 본문(body)을 따라가는 중이면, 화면이 요청에 실어 보낸 값까지 거슬러 간다
    const wantsBody = t.path[0] === 'body' || /RequestBody/.test(t.file.lines[t.line - 1] ?? '')
    const body = wantsBody ? requestBodyOn(reqFile, req.line) : null
    const httpHop = this.hop('http', reqFile, req.line, body ?? label, body
      ? `화면이 서버로 ${label} 요청을 보내면서 ${body}을(를) 본문(body)에 실어 보냅니다. 서버에서는 이것이 req.body가 됩니다.`
      : `화면이 서버로 ${label} 요청을 보냅니다.`, 0)
    if (!body) return [httpHop]
    return [...this.fromExpr(reqFile, req.line, body, depth), httpHop]
  }

  /** const [form, setForm] = useState(처음값) */
  private fromState(t: Target, defLine: number, depth: number): Hop[] {
    const lineCode = t.file.lines[defLine - 1] ?? ''
    const setter = /\[\s*[\w$]+\s*,\s*([\w$]+)\s*\]/.exec(lineCode)?.[1]
    const name = fullName(t)
    const out: Hop[] = [this.hop('state', t.file, defLine, t.base, `useState로 만든 state(화면이 기억하는 상자)입니다. 처음 값은 useState( ) 안의 값입니다.`, 0)]
    if (!setter) return out
    // setForm(…) · .then(setUsers) 로 값이 바뀌는 곳들
    const tx = textOf(t.file)
    for (let line = 1; line <= t.file.lines.length && out.length < 6; line++) {
      const col = colOfName(t.file, line, setter)
      if (col < 0 || line === defLine) continue
      const pos = offsetOf(tx, line, col)
      const after = tx.S.slice(pos + setter.length, pos + setter.length + 3).trim()
      if (after.startsWith('(')) {
        // setForm(새 값)
        const close = matchingClose(tx.S, tx.S.indexOf('(', pos))
        const value = originalSlice(tx, tx.S.indexOf('(', pos) + 1, close)
        out.push(this.hop('state', t.file, line, name, `${setter}(${value}) 로 state에 새 값을 넣습니다.`, 1))
      } else {
        // .then(setUsers): 앞의 함수가 돌려준 값이 그대로 들어간다
        const beforeStart = Math.max(0, pos - 300)
        const before = tx.S.slice(beforeStart, pos)
        const thenCall = /([A-Za-z_$][\w$.]*)\s*\([^()]*\)\s*\.then\s*\(\s*$/.exec(before)
        if (thenCall) {
          const callLine = lineColOf(tx, beforeStart + thenCall.index).line
          out.push(this.hop('state', t.file, line, name, `${thenCall[1]}()가 돌려준 값이 .then(${setter})으로 state에 들어갑니다.`, 1))
          const fn = resolveCallee(this.p, t.file.path, callLine, thenCall[1]) ?? resolveCallee(this.p, t.file.path, line, thenCall[1])
          if (fn) out.unshift(...this.fromReturn(fn, depth + 1))
        } else {
          out.push(this.hop('state', t.file, line, name, `${setter}을(를) 다른 곳에 넘겨 state를 바꾸게 합니다.`, 1))
        }
      }
    }
    return out
  }

  /** const x = 식 / const { a } = 식: 오른쪽 식에서 왔다 */
  private fromInit(t: Target, defLine: number, defCol: number, destructured: boolean, depth: number): Hop[] {
    const tx = textOf(t.file)
    const at = offsetOf(tx, defLine, defCol)
    // 이름 뒤의 첫 '=' (=> · == 는 제외)
    const rest = tx.S.slice(at, at + 400)
    const eq = /=(?![=>])/.exec(rest)
    const name = fullName(t)
    if (!eq) return [this.hop('origin', t.file, defLine, name, '여기서 선언합니다 (처음 값 없음).', 0)]
    const start = at + eq.index + 1
    const expr = originalSlice(tx, start, statementEnd(tx.S, start))
    const kind: HopKind = destructured ? 'destructure' : 'assign'
    const what = destructured ? `${expr}에서 ${t.base}을(를) 꺼냅니다 (구조 분해).` : `${expr}의 값을 ${t.base}에 담습니다.`
    const here = this.hop(kind, t.file, defLine, t.base, what, 0)
    // const { project: p } = … 이면 오른쪽 객체의 "project" 자리를 따라간다
    const key = destructured ? keyOfPattern(tx.S.slice(at - 200, at + t.base.length), t.base) : undefined
    return [...this.fromExpr(t.file, defLine, expr, depth, key), here]
  }

  /**
   * 식 하나가 어디서 왔나: 이름이면 그 이름을, 함수 호출이면 그 함수의 반환값을 따라간다.
   * key: 이 식이 객체이고 그중 한 자리만 궁금할 때 그 자리 이름 (구조 분해로 꺼낸 경우)
   */
  private fromExpr(file: SourceFile, line: number, expr: string, depth: number, key?: string): Hop[] {
    // { project, feature } 에서 project 자리만: 그 자리에 넣은 값을 따라간다
    if (key && expr.trim().startsWith('{')) {
      const value = valueOfKey(expr, key)
      if (value) {
        const hop = this.hop('assign', file, line, value, `객체의 ${key} 자리에 ${value}을(를) 넣습니다.`, 0)
        return [...this.fromExpr(file, line, value, depth), hop]
      }
    }
    const simple = baseName(expr)
    if (simple) {
      const col = colOfName(file, line, simple.base)
      if (col < 0) return []
      return this.from({ file, line, col, base: simple.base, path: simple.path }, depth + 1)
    }
    const callee = calleeOfExpr(expr)
    if (callee) {
      // HTTP 요청의 응답: await api.get('/users')
      const route = HTTP_METHODS.has(lastPart(callee).toLowerCase()) ? routeCalledOn(this.p, file.path, line) : null
      if (route) return this.fromResponse(file, line, route, depth)
      const fn = resolveCallee(this.p, file.path, line, callee)
      if (fn) return this.fromReturn(fn, depth + 1, key)
      // 공유 store에서 꺼내기: useV2((s) => s.project) · useSelector((state) => state.user)
      const picked = /^use[A-Z]\w*$/.test(callee) ? /\(\s*\(?\s*([\w$]+)\s*\)?\s*=>\s*\1\.([\w$.]+)/.exec(expr) : null
      if (picked) {
        return [this.hop('state', file, line, picked[2], `여러 화면이 함께 쓰는 공유 store(${callee})에서 ${picked[2]}을(를) 꺼냅니다. 다른 화면이 store에 넣은 값입니다.`, 0)]
      }
      if (/^use[A-Z]/.test(callee)) {
        return [this.hop('external', file, line, expr, `React 훅 ${callee}( )가 만들어 돌려준 값입니다.`, 0)]
      }
      return [this.hop('external', file, line, expr, `${callee}( ) (프로젝트 밖의 라이브러리 · 내장 함수)가 만들어 돌려준 값입니다.`, 0)]
    }
    // { ...input, password: hashed }: 다른 객체를 펼쳐 넣어 새 객체를 만든다 → 펼친 객체를 따라간다
    const spread = /^\{\s*\.\.\.([\w$.]+)/.exec(expr)
    if (spread) {
      const made = this.hop('assign', file, line, expr, `${spread[1]}의 내용을 펼쳐 넣고(...) 일부를 바꾸거나 더해서 새 객체를 만듭니다.`, 0)
      return [...this.fromExpr(file, line, spread[1], depth), made]
    }
    return [this.hop('origin', file, line, expr, `여기서 값을 직접 만듭니다: ${expr.slice(0, 80)}`, 0)]
  }

  /** 함수의 반환값: return 식을 거슬러 간다 */
  private fromReturn(fn: CodeSymbol, depth: number, key?: string): Hop[] {
    const file = fileOf(this.p, fn.file)
    const ret = returnsOf(this.p, fn)[0]
    if (!file || !ret) return []
    const here = this.hop('return', file, ret.line, ret.expr, `${fn.name}이(가) return ${ret.expr} 로 값을 돌려줍니다.`, 0)
    return [...this.fromExpr(file, ret.line, ret.expr, depth, key), here]
  }

  /** 화면이 받은 HTTP 응답: 서버 처리 함수의 res.json(값) 에서 왔다 */
  private fromResponse(file: SourceFile, line: number, route: CodeSymbol, depth: number): Hop[] {
    const label = route.http ? `${route.http.method} ${route.http.path}` : route.name
    const reqHop = this.hop('response', file, line, 'res', `서버에 ${label} 요청을 보내고, 서버가 돌려준 응답을 받습니다.`, 0)
    const handler = handlersOf(this.p, route).pop()
    const hFile = handler ? fileOf(this.p, handler.file) : null
    if (!handler || !hFile) return [reqHop]
    // res.json(users) · res.send(x) · (Spring) return x
    const tx = textOf(hFile)
    for (let l = handler.start; l <= handler.end; l++) {
      const m = /\.(json|send)\s*\(/.exec(tx.S.slice(tx.starts[l - 1], tx.starts[l] ?? tx.S.length))
      if (!m) continue
      const open = tx.starts[l - 1] + m.index + m[0].length - 1
      const value = originalSlice(tx, open + 1, matchingClose(tx.S, open))
      const sent = this.hop('response', hFile, l, value, `서버의 ${handler.name}이(가) res.${m[1]}(${value}) 로 응답을 보냅니다.`, 0)
      return [...this.fromExpr(hFile, l, value, depth + 1), sent, reqHop]
    }
    const ret = returnsOf(this.p, handler)[0]
    if (ret) {
      const sent = this.hop('response', hFile, ret.line, ret.expr, `서버의 ${handler.name}이(가) ${ret.expr}을(를) 응답으로 돌려줍니다.`, 0)
      // Flask: return jsonify(user) → 안의 user 를 따라간다
      const inner = /^(?:jsonify|JSONResponse)\(\s*(?:content\s*=\s*)?([\s\S]*)\)$/.exec(ret.expr)?.[1] ?? ret.expr
      return [...this.fromExpr(hFile, ret.line, inner, depth + 1), sent, reqHop]
    }
    return [reqHop]
  }

  // ======================= 어디로 가나 (앞으로) =======================

  /** t가 쓰이는 곳을 차례로 보며, 다른 이름 · 다른 파일로 넘어가는 곳을 따라간다 */
  to(t: Target, depth = 0, showReads = false): Hop[] {
    if (this.full() || depth > MAX_DEPTH) return []
    const key = `to:${t.file.path}:${t.line}:${fullName(t)}`
    if (this.seen.has(key)) return []
    this.seen.add(key)

    const out: Hop[] = []
    const reads: number[] = []
    for (const pos of this.usesOf(t)) {
      if (this.full()) break
      const moved = this.followUse(t, pos, depth)
      // 한 줄에 두 번 쓰여 같은 단계가 또 나오면 (next(u for u in … if u.email …)) 한 번만
      const fresh = moved.filter((h) => !out.some((o) => o.kind === h.kind && o.file === h.file && o.line === h.line && o.text === h.text))
      if (moved.length) out.push(...fresh)
      else reads.push(lineColOf(textOf(t.file), pos).line)
    }
    if (showReads && reads.length) {
      const lines = [...new Set(reads)]
      out.unshift(this.hop('use', t.file, lines[0], fullName(t),
        `그 밖에 ${lines.slice(0, 6).map((l) => 'L' + l).join(', ')}${lines.length > 6 ? ' …' : ''}에서 값을 읽기만 합니다 (조건 검사 · 화면 표시 등).`, depth))
    }
    return out
  }

  /** t가 쓰인 위치들 (S 안의 위치). 정의 자리는 뺀다. path가 있으면 base.path 로 쓰인 곳만 */
  private usesOf(t: Target): number[] {
    const info = identAt(t.file, t.line, t.col, this.p)
    if (!info) return []
    const tx = textOf(t.file)
    const out: number[] = []
    for (const r of info.refs) {
      if (info.def && r.line === info.def.line && r.col === info.def.col) continue
      const pos = offsetOf(tx, r.line, r.col)
      // HTML · JSX 태그 이름 <form> </form> 은 변수가 아니다
      const before = tx.S.slice(Math.max(0, pos - 2), pos)
      if (before.endsWith('<') || before.endsWith('</')) continue
      // JSX 속성 이름 users={…} 의 users 는 변수가 아니다 (값 쪽만 변수)
      const after = tx.S.slice(pos + t.base.length, pos + t.base.length + 20)
      if (/^\s*=\s*\{/.test(after) && !t.path.length) continue
      if (t.path.length) {
        const after = tx.S.slice(pos + t.base.length, pos + t.base.length + 60).replace(/\s+/g, '')
        if (!after.startsWith('.' + t.path.join('.'))) continue
      }
      out.push(pos)
    }
    return out.sort((a, b) => a - b)
  }

  /** 쓰인 자리 하나: 함수에 넘겨지나 · state에 들어가나 · 서버로 가나 · 돌려주나 · 다른 이름에 담기나 */
  private followUse(t: Target, pos: number, depth: number): Hop[] {
    const tx = textOf(t.file)
    const line = lineColOf(tx, pos).line
    const name = fullName(t)

    // users.map((u) => …): 배열의 항목을 하나씩 u라는 이름으로 받는다
    const tail = tx.S.slice(pos + name.length, pos + name.length + 80)
    const each = /^\s*\??\.\s*(map|forEach|filter|find|some|every|flatMap|reduce)\s*\(\s*(?:async\s*)?\(?\s*([\w$]+)/.exec(tail)
    if (each) {
      const item = each[1] === 'reduce' ? null : each[2]
      if (item) {
        const itemPos = pos + name.length + each.index + each[0].length - item.length
        const at = lineColOf(tx, itemPos)
        const hop = this.hop('param', t.file, at.line, item, `${name}.${each[1]}( ) 가 배열의 항목을 하나씩 ${item}(이)라는 이름으로 넘겨줍니다.`, depth)
        return [hop, ...this.to({ file: t.file, line: at.line, col: at.col, base: item, path: [] }, depth + 1, true)]
      }
    }

    // Python: for u in users: · [u.email for u in users] → 항목을 하나씩 u로 꺼낸다
    const lineBefore = tx.S.slice(tx.starts[line - 1], pos)
    const pyFor = isPy(t.file) ? /\bfor\s+(\w+)(?:\s*,\s*\w+)*\s+in\s+$/.exec(lineBefore) : null
    if (pyFor) {
      const item = pyFor[1]
      const col = colOfName(t.file, line, item, lineBefore.length - pyFor[0].length)
      // for t in req.history: → 도는 목록은 req 가 아니라 req.history
      const list = name + (/^(?:\.\w+)*/.exec(tx.S.slice(pos + name.length, pos + name.length + 60))?.[0] ?? '')
      const hop = this.hop('param', t.file, line, item, `for 반복이 ${list}의 항목을 하나씩 ${item}(으)로 꺼내 줍니다.`, depth)
      return [hop, ...this.to({ file: t.file, line, col, base: item, path: [] }, depth + 1, true)]
    }

    const spot = callAround(tx, pos)
    if (spot) return this.toCall(t, spot, depth)

    // return x → 이 함수를 부른 쪽이 받는다
    const before = lineBefore
    // return <button>{form.name}</button> 은 화면에 보여주기만 한다 (값을 돌려주는 게 아니다)
    if (/\breturn\s*\(?\s*</.test(before)) return []
    if (/\breturn\b[^;]*$/.test(before)) return this.toReturn(t, line, depth)

    // Python: y = x · a, b = x · self.repo = x (const 없이 담는다)
    if (isPy(t.file)) {
      const pyAssign = /^\s*([\w.]+(?:\s*,\s*[\w.]+)*)\s*(?::[^=]+)?=\s*(?:await\s+)?$/.exec(before)
      if (pyAssign) {
        const target = pyAssign[1].replace(/\s+/g, '')
        const partial = /^\s*\./.test(tx.S.slice(pos + name.length, pos + name.length + 3))
        if (target.startsWith('self.')) {
          // 객체에 기억해 두기: 같은 클래스의 다른 메서드가 self.○○ 로 꺼내 쓴다
          return [this.hop('assign', t.file, line, target, `${name}을(를) ${target}에 담아 둡니다. 같은 클래스의 다른 메서드가 ${target}(으)로 꺼내 씁니다.`, depth)]
        }
        const first = target.split(',')[0]
        const kind: HopKind = target.includes(',') ? 'destructure' : 'assign'
        const text = kind === 'destructure' ? `${name}을(를) 풀어서 ${target}에 나눠 담습니다.`
          : partial ? `${name}의 일부를 써서 ${first}을(를) 만듭니다.`
          : `${name}을(를) ${first}(이)라는 이름에 담습니다.`
        const col = colOfName(t.file, line, first)
        return [this.hop(kind, t.file, line, first, text, depth), ...this.to({ file: t.file, line, col, base: first, path: [] }, depth + 1)]
      }
    }

    // const y = x → 다른 이름에 담는다
    const assign = /(?:const|let|var)\s+([\w$]+|\{[^}]*\}|\[[^\]]*\])\s*(?::[^=]+)?=\s*(?:await\s+)?$/.exec(before)
    if (assign) {
      const target = assign[1]
      const first = /[\w$]+/.exec(target)?.[0]
      if (!first) return []
      const kind: HopKind = target.startsWith('{') || target.startsWith('[') ? 'destructure' : 'assign'
      // const stacks = p.stacks.join(…) 처럼 일부만 쓰면 "일부를 써서 만든다"
      const partial = /^\s*\??\./.test(tx.S.slice(pos + name.length, pos + name.length + 3))
      const text = kind === 'destructure' ? `${name}에서 ${target}을(를) 꺼냅니다.`
        : partial ? `${name}의 일부를 써서 ${first}을(를) 만듭니다.`
        : `${name}을(를) ${first}(이)라는 이름에 담습니다.`
      const hop = this.hop(kind, t.file, line, first, text, depth)
      const col = colOfName(t.file, line, first)
      return [hop, ...this.to({ file: t.file, line, col, base: first, path: [] }, depth + 1)]
    }
    return []
  }

  /** 함수 호출의 인자로 쓰인 경우 */
  private toCall(t: Target, spot: CallSpot, depth: number): Hop[] {
    const name = fullName(t)
    const short = lastPart(spot.callee)

    // ① setForm(…): state 상자에 넣는다
    if (/^set[A-Z]/.test(short) && !spot.callee.includes('.')) {
      const stateLine = t.file.lines.findIndex((l) => new RegExp(`\\[\\s*([\\w$]+)\\s*,\\s*${short}\\s*\\]\\s*=\\s*(?:React\\.)?use(State|Reducer)`).test(l))
      const stateName = stateLine >= 0 ? /\[\s*([\w$]+)/.exec(t.file.lines[stateLine])![1] : null
      // setForm({ ...form, email }) 처럼 자기 자신을 고쳐 다시 넣는 것은 "어디서 왔나"에 이미 나온다
      if (stateName === t.base) return []
      return [this.hop('state', t.file, spot.line, stateName ?? short, `${short}(${spot.argText}) 로 state${stateName ? ` ${stateName}` : ''}에 넣습니다. state가 바뀌면 화면이 다시 그려집니다.`, depth)]
    }

    // ② HTTP 요청: 이 줄에서 서버로 요청이 나간다 (분석기가 찾아 둔 화면 → 서버 연결)
    //    api.post('/users', form) · fetch(url, { body: JSON.stringify(form) }) · req<T>('/users', { body: … })
    const fn = resolveCallee(this.p, t.file.path, spot.line, spot.callee)
    const route = routeCalledOn(this.p, t.file.path, spot.line)
    if (route && !spot.jsxProp) {
      // HTTP 함수의 첫 값은 주소, 그 밖(두 번째 값 · body: … · JSON.stringify(…))은 본문
      const isUrl = spot.argIndex === 0 && (HTTP_METHODS.has(short.toLowerCase()) || fn !== null)
      return this.toServer(t, spot, route, depth, !isUrl)
    }

    // ③ JSX 속성: <UserTable users={users} /> → 컴포넌트의 props
    if (spot.jsxProp) {
      if (!fn || !/^[A-Z]/.test(short)) return [] // <input value={…}> 같은 HTML 태그는 화면 표시
      const param = paramsOf(this.p, fn)[0]
      const fnFile = fileOf(this.p, fn.file)
      if (!param || !fnFile) return []
      const argHop = this.hop('arg', t.file, spot.line, name, `<${short} ${spot.jsxProp}={${spot.argText}} /> 로 props를 넘깁니다.`, depth)
      const propName = param.inner.includes(spot.jsxProp) ? spot.jsxProp : param.name
      const col = colOfName(fnFile, param.line, propName)
      const paramHop = this.hop('param', fnFile, param.line, propName, `${short} 컴포넌트가 props의 ${spot.jsxProp}(으)로 받습니다.`, depth)
      return [argHop, paramHop, ...this.to({ file: fnFile, line: param.line, col, base: propName, path: [] }, depth + 1)]
    }

    // ④ 프로젝트 함수: createUser(form) → 그 함수의 매개변수
    if (fn) {
      // Python: save(data=x) 처럼 이름표를 붙여 넘기면 그 이름의 매개변수로 간다
      const kw = keywordArg(spot.argText)
      const params = paramsOf(this.p, fn)
      const param = kw ? params.find((x) => x.name === kw[0]) : params[spot.argIndex]
      const fnFile = fileOf(this.p, fn.file)
      if (!param || !fnFile) return []
      const arg = (kw ? kw[1] : spot.argText).replace(/\s+/g, '')
      const part = arg === name ? ''
        : arg.startsWith(name + '.') || arg.startsWith(name + '?.') ? ` (${spot.argText} 처럼 일부만 골라서)`
        : ` (${spot.argText} 안에 담아서)`
      const argHop = this.hop('arg', t.file, spot.line, name, `${spot.callee}(…) 의 ${spot.argIndex + 1}번째 값으로 넘깁니다${part}.`, depth)
      if (param.inner.length) {
        return [argHop, this.hop('param', fnFile, param.line, param.name, `${fn.name}이(가) ${param.name} 로 꺼내 받습니다.`, depth)]
      }
      const paramHop = this.hop('param', fnFile, param.line, param.name, `${fn.name}이(가) 매개변수 ${param.name}(으)로 받습니다.`, depth)
      return [argHop, paramHop, ...this.to({ file: fnFile, line: param.line, col: param.col, base: param.name, path: [] }, depth + 1)]
    }

    // ⑤ React 훅: useMemo(…, [a, b]) · useEffect(…, [a]) 의 두 번째 값은 "이 값이 바뀌면 다시 계산하라"는 목록일 뿐
    if (/^(?:React\.)?use(Memo|Effect|Callback|LayoutEffect)$/.test(spot.callee)) return []
    //    useRef(x): ref 상자(.current)에 담아 두고 나중에 꺼내 쓴다
    if (/^(?:React\.)?useRef$/.test(spot.callee)) {
      return [this.hop('state', t.file, spot.line, name, `useRef(${spot.argText}) 로 ref 상자에 담습니다. 나중에 ○○.current 로 꺼내 씁니다.`, depth)]
    }

    // ⑥ 프로젝트 밖의 함수: prisma.user.create(…) · bcrypt.hash(…) · console.log(…)
    if (spot.callee === 'console.log' || spot.callee.startsWith('console.')) return []
    if (/^(print|logger\.\w+|logging\.\w+|log\.\w+)$/.test(spot.callee)) return [] // Python 출력 · 로그
    const db = /prisma|repository|mapper|jdbc|query|save|insert|update|create|session\.|\bdb\.|execute|commit|\badd$/i.test(spot.callee)
    return [this.hop('external', t.file, spot.line, name, `${spot.callee}( )에 넘깁니다${db ? ' (데이터베이스에 저장 · 조회)' : ' (프로젝트 밖의 라이브러리 · 내장 함수)'}.`, depth)]
  }

  /** HTTP 요청 본문 → 서버 처리 함수의 req.body */
  private toServer(t: Target, spot: CallSpot, route: CodeSymbol, depth: number, isBody: boolean): Hop[] {
    const label = route.http ? `${route.http.method} ${route.http.path}` : route.name
    const name = fullName(t)
    const out: Hop[] = [this.hop('http', t.file, spot.line, name, isBody
      ? `서버로 ${label} 요청을 보내면서 ${name}을(를) 본문(body)에 실어 보냅니다.`
      : `서버로 ${label} 요청을 보냅니다 (주소에 담아서).`, depth)]
    if (!isBody) return out
    for (const h of handlersOf(this.p, route)) {
      const hFile = fileOf(this.p, h.file)
      const params = paramsOf(this.p, h)
      if (!hFile) continue
      if (isPy(hFile)) {
        out.push(...this.toPyServer(h, hFile, params, route, depth))
        continue
      }
      if (!params.length) continue
      // Spring: @RequestBody 붙은 매개변수 / Express: 첫 매개변수(req)의 .body
      const bodyParam = params.find((x) => /@RequestBody\b/.test(hFile.lines[x.line - 1] ?? ''))
      if (bodyParam) {
        out.push(this.hop('param', hFile, bodyParam.line, bodyParam.name, `서버의 ${h.name}이(가) @RequestBody ${bodyParam.name}(으)로 받습니다.`, depth))
        out.push(...this.to({ file: hFile, line: bodyParam.line, col: bodyParam.col, base: bodyParam.name, path: [] }, depth + 1))
        continue
      }
      const req = params[0]
      out.push(this.hop('param', hFile, req.line, `${req.name}.body`, `서버의 ${h.name}이(가) ${req.name}.body 로 받습니다.`, depth))
      out.push(...this.to({ file: hFile, line: req.line, col: req.col, base: req.name, path: ['body'] }, depth + 1))
    }
    return out
  }

  /**
   * Python 서버가 요청 본문을 받는 곳
   *   FastAPI: def create_user(body: UserCreate)   → 매개변수 body
   *   Flask  : data = request.get_json() · request.json → 그 변수
   */
  private toPyServer(h: CodeSymbol, hFile: SourceFile, params: Param[], route: CodeSymbol, depth: number): Hop[] {
    const bodyParam = pyBodyParam(params, route)
    if (bodyParam) {
      const type = /^\s*\w+\s*:\s*([\w.]+)/.exec(bodyParam.decl)?.[1]
      return [
        this.hop('param', hFile, bodyParam.line, bodyParam.name, `서버의 ${h.name}이(가) 본문을 ${bodyParam.name}(으)로 받습니다${type ? ` (FastAPI가 ${type} 모양으로 검사 · 변환해서 넣어 줌)` : ''}.`, depth),
        ...this.to({ file: hFile, line: bodyParam.line, col: bodyParam.col, base: bodyParam.name, path: [] }, depth + 1),
      ]
    }
    for (let l = h.start; l <= h.end; l++) {
      const m = /^\s*(\w+)\s*=\s*request\.(get_json\(\s*\)|json|form)/.exec(hFile.lines[l - 1] ?? '')
      if (!m) continue
      const col = colOfName(hFile, l, m[1])
      return [
        this.hop('param', hFile, l, m[1], `서버의 ${h.name}이(가) request.${m[2].replace(/\(\s*\)$/, '()')} 로 본문을 꺼내 ${m[1]}에 담습니다 (Flask).`, depth),
        ...this.to({ file: hFile, line: l, col, base: m[1], path: [] }, depth + 1),
      ]
    }
    return [this.hop('param', hFile, h.start, h.name, `서버의 ${h.name}이(가) 요청을 받습니다 (본문을 받는 매개변수를 찾지 못했습니다).`, depth)]
  }

  /** return x: 이 함수를 부른 쪽의 변수에 담긴다 */
  private toReturn(t: Target, line: number, depth: number): Hop[] {
    const fn = fnAt(this.p, t.file.path, line)
    const name = fullName(t)
    if (!fn) return []
    const key = `ret:${fn.id}:${name}`
    if (this.seen.has(key)) return [] // 서로 부르는 함수(재귀)에서 맴돌지 않게
    this.seen.add(key)
    // return p 는 그대로 돌려주기, return {"id": p.id, …} 는 p로 새 값을 만들어 돌려주기
    const returned = /\breturn\s+([\s\S]*)$/.exec((t.file.lines[line - 1] ?? '').trim())?.[1].replace(/[;\s]+$/, '')
    const whole = !returned || returned.replace(/^await\s+/, '') === name
    const out: Hop[] = [this.hop('return', t.file, line, name, whole
      ? `${fn.name}이(가) ${name}을(를) 돌려줍니다 (return).`
      : `${fn.name}이(가) ${name}을(를) 써서 만든 값을 돌려줍니다 (return).`, depth)]
    for (const call of this.p.calls.filter((c) => c.to === fn.id).slice(0, 3)) {
      const caller = symbolById(this.p, call.from)
      const cFile = caller?.file ? fileOf(this.p, caller.file) : null
      if (!caller || !cFile) continue
      const code = cFile.lines[call.line - 1] ?? ''
      // 서버 처리 함수가 돌려준 값 → HTTP 응답으로 화면에 간다 (FastAPI · Spring 은 return 값이 곧 응답)
      if (/^(GET|POST|PUT|PATCH|DELETE)\b/.test(call.text)) {
        out.push(this.hop('response', cFile, call.line, name, `서버가 돌려준 ${name}이(가) HTTP 응답(JSON)으로 바뀌어 화면의 ${caller.name}에 도착합니다.`, depth + 1))
        continue
      }
      // const user = await svc.create(…)  /  (Python) user = svc.create(…)
      const assign = new RegExp(`(?:(?:const|let|var)\\s+|^\\s*)([\\w$]+)\\s*(?::[^=]+)?=\\s*(?:await\\s+)?[\\w$.]*${fn.name.replace(/\$/g, '\\$')}\\s*(?:<[^()]*>)?\\(`).exec(code)
      if (assign) {
        const col = colOfName(cFile, call.line, assign[1])
        out.push(this.hop('assign', cFile, call.line, assign[1], `${caller.name}에서 돌려받은 값을 ${assign[1]}에 담습니다.`, depth + 1))
        out.push(...this.to({ file: cFile, line: call.line, col, base: assign[1], path: [] }, depth + 2))
      } else if (/^return\b/.test(code.trim())) {
        // return svc.create(…) : 받은 값을 그대로 다시 돌려준다 → 그 함수를 부른 쪽으로 한 번 더 따라간다
        const again = this.full() || depth + 1 > MAX_DEPTH ? [] : this.toReturn({ ...t, file: cFile }, call.line, depth + 1)
        out.push(...(again.length ? again : [this.hop('return', cFile, call.line, name, `${caller.name}이(가) 받은 값을 다시 그대로 돌려줍니다.`, depth + 1)]))
      } else {
        out.push(this.hop('use', cFile, call.line, name, `${caller.name}이(가) 돌려받은 값을 씁니다.`, depth + 1))
      }
    }
    return out
  }

  // ---------------- 호출 줄에서 인자 읽기 ----------------

  /** 줄(또는 그 아래 몇 줄)에서 callee( … ) 의 인자들 (원본 코드). callee가 null이면 그 줄의 첫 호출 */
  private argsOfCallOn(file: SourceFile, line: number, callee: string | null): string[] | null {
    const tx = textOf(file)
    const from = tx.starts[line - 1]
    const area = tx.S.slice(from, from + 600)
    const re = callee ? new RegExp(`(?<![\\w$])${callee.replace(/\$/g, '\\$')}\\s*(?:<[^()]*>)?\\s*\\(`) : /[\w$]\s*\(/
    const m = re.exec(area)
    if (!m) return null
    const open = from + m.index + m[0].length - 1
    const close = matchingClose(tx.S, open)
    if (close < 0) return null
    return splitArgs(tx.S, open, close).map((a) => originalSlice(tx, a.start, a.end))
  }

  /** <Comp … prop={값}> 의 값과 그 줄 */
  private jsxPropValue(file: SourceFile, line: number, comp: string, prop: string): { line: number; expr: string } | null {
    const tx = textOf(file)
    const from = tx.starts[line - 1]
    const area = tx.S.slice(from, from + 800)
    const tag = new RegExp(`<${comp}\\b`).exec(area)
    if (!tag) return null
    const attr = new RegExp(`\\b${prop}\\s*=\\s*\\{`).exec(area.slice(tag.index))
    if (!attr) return null
    const open = from + tag.index + attr.index + attr[0].length - 1
    const close = matchingClose(tx.S, open)
    return { line: lineColOf(tx, open).line, expr: originalSlice(tx, open + 1, close) }
  }
}

// ---------------------------------------------------------------------------
// 바깥에서 쓰는 함수
// ---------------------------------------------------------------------------

/** 코드의 (줄, 칸)에 있는 변수를 따라간다. 변수가 아니면 null */
export function traceData(p: Project, file: SourceFile, line: number, col: number): DataTrace | null {
  const info = identAt(file, line, col, p)
  if (!info) return null

  // 누른 곳의 "이름.속성" (req.body의 body를 눌렀으면 req.body 전체)
  const tx = textOf(file)
  const pos = offsetOf(tx, line, col)
  let a = pos
  while (a > 0 && /[\w$.]/.test(tx.S[a - 1])) a--
  let b = pos
  while (b < tx.S.length && /[\w$]/.test(tx.S[b])) b++
  const chain = tx.S.slice(a, b).replace(/^\.+/, '')
  const parts = chain.split('.').filter(Boolean)
  const base = parts[0] ?? info.name
  const startCol = lineColOf(tx, a + (tx.S.slice(a, b).length - tx.S.slice(a, b).replace(/^\.+/, '').length)).col
  const target: Target = { file, line, col: startCol, base, path: parts.slice(1) }

  const tracer = new Tracer(p)
  const from = tracer.from(target)
  tracer.hops = 0 // "어디로 가나"도 한도를 따로 쓴다
  const to = tracer.to(target, 0, true)
  const here: Hop = { kind: 'use', file: file.path, line, name: [base, ...target.path].join('.'), code: codeAt(file, line), text: '지금 보고 있는 곳', depth: 0 }
  return { name: here.name, here, from, to }
}

// 함수 흐름도의 Python 판: Python 코드를 흐름도 구문 목록(PyStmt)으로 읽는다.
// 상자 · 화살표를 그리는 부분(syntaxFlow.ts의 Builder)은 다른 언어와 같이 쓴다.
//
// Python은 { } 대신 들여쓰기로 블록을 나눈다.
//   if 조건:            ← 머리줄(끝이 ':')
//       본문            ← 머리줄보다 더 들여 쓴 줄들
//   elif / else / except / finally 는 머리줄과 같은 들여쓰기에 온다.
// 문자열 · 주석은 mask()로 지운 뒤 구조만 본다 (코드를 실행하지 않는다).
import { mask } from './analyzer.ts'
import type { SourceFile } from './types.ts'

/** syntaxFlow.ts 의 Stmt 와 같은 모양 (순환 import를 피하려고 여기서 다시 적는다) */
export type PyStmt =
  | { t: 'simple'; text: string; s: number; e: number }
  | { t: 'if'; cond: string; s: number; e: number; then: PyStmt[]; els: PyStmt[] | null }
  | { t: 'loop'; kind: 'for' | 'foreach' | 'while'; head: string; s: number; e: number; body: PyStmt[] }
  | { t: 'try'; s: number; e: number; body: PyStmt[]; catches: { param: string; s: number; e: number; body: PyStmt[] }[]; fin: { s: number; e: number; body: PyStmt[] } | null }
  | { t: 'switch'; expr: string; s: number; e: number; cases: { label: string; arrow: boolean; s: number; body: PyStmt[] }[] }
  | { t: 'jump'; kind: 'return' | 'throw' | 'break' | 'continue'; text: string; s: number; e: number; implicit?: boolean }
  | { t: 'def'; text: string; what: string; s: number; e: number; locs?: { line: number; col: number; end: number; name: string; params: string }[] }

/**
 * 논리적인 한 줄: 괄호가 닫히지 않았거나 \ 로 끝나거나 여러 줄 문자열이 이어지면 다음 줄까지 한 문장이다.
 *   s · e: 1부터 세는 줄 번호, bare: 문자열 · 주석을 지운 글자, code: 주석만 지운 글자
 */
interface LLine { s: number; e: number; indent: number; bare: string; code: string }

const maskCache = new WeakMap<string[], { code: string[]; bare: string[] }>()
function masked(file: SourceFile) {
  let m = maskCache.get(file.lines)
  if (!m) { m = mask(file.lines, { python: true }); maskCache.set(file.lines, m) }
  return m
}

/** from ~ to 줄(1부터, 끝 포함)을 논리적인 줄로 묶는다. 빈 줄 · 주석만 있는 줄은 뺀다 */
function logicalLines(file: SourceFile, from: number, to: number): LLine[] {
  const { code, bare } = masked(file)
  const out: LLine[] = []
  let cur: LLine | null = null
  let depth = 0
  let triple = false // 여러 줄 문자열 안
  for (let i = from - 1; i < Math.min(to, bare.length); i++) {
    const b = bare[i]
    if (!cur) {
      if (!b.trim()) continue
      cur = { s: i + 1, e: i + 1, indent: /^\s*/.exec(b)![0].length, bare: b.trim(), code: code[i].trim() }
    } else {
      cur.e = i + 1
      cur.bare += '\n' + b.trim()
      cur.code += '\n' + code[i].trim()
    }
    for (const c of b) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth = Math.max(0, depth - 1) }
    triple = ((b.match(/'''|"""/g)?.length ?? 0) % 2 === 1) !== triple
    if (depth > 0 || triple || b.trimEnd().endsWith('\\')) continue
    out.push(cur)
    cur = null
  }
  if (cur) out.push(cur)
  return out
}

/** 머리줄의 ':' 위치 (괄호 밖의 첫 ':'. := 는 제외). 없으면 -1 */
function headerColon(bare: string): number {
  let depth = 0
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i]
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    else if (c === ':' && depth === 0 && bare[i + 1] !== '=') return i
  }
  return -1
}

/** 한 줄의 ; 로 나눈 문장들 (괄호 밖의 ; 만) */
function splitSemis(l: LLine): LLine[] {
  const parts: LLine[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i <= l.bare.length; i++) {
    const c = l.bare[i]
    if (c && '([{'.includes(c)) depth++
    else if (c && ')]}'.includes(c)) depth--
    if (i === l.bare.length || (c === ';' && depth === 0)) {
      const b = l.bare.slice(start, i).trim()
      if (b) parts.push({ ...l, bare: b, code: l.code.slice(start, i).trim() })
      start = i + 1
    }
  }
  return parts
}

const COMPOUND = /^(if|elif|else|for|async\s+for|while|try|except|finally|with|async\s+with|def|async\s+def|class|match|case)\b/
const isDocstring = (bare: string) => /^[rbfuRBFU]*("""|'''|"|')[\s]*\1$/.test(bare)
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim()

class PyParser {
  private L: LLine[]
  constructor(L: LLine[]) { this.L = L }

  /** L[i..end) 를 한 블록으로 읽는다 */
  block(i: number, end: number): PyStmt[] {
    const out: PyStmt[] = []
    if (i >= end) return out
    const base = this.L[i].indent
    let decoStart = 0 // @데코레이터가 붙은 def · class 는 데코레이터 줄부터
    let k = i
    while (k < end) {
      const l = this.L[k]
      if (l.indent > base) { k++; continue } // 앞 문장의 본문 (이미 읽음)
      const j = this.childEnd(k, end)
      const b = l.bare
      if (b.startsWith('@')) { if (!decoStart) decoStart = l.s; k = j; continue }
      const r = this.statement(k, j, end, decoStart)
      decoStart = 0
      out.push(...r.list)
      k = r.next
    }
    return out
  }

  /** k 줄 다음부터 k보다 더 들여 쓴 줄들이 끝나는 곳 */
  private childEnd(k: number, end: number): number {
    let j = k + 1
    while (j < end && this.L[j].indent > this.L[k].indent) j++
    return j
  }

  /** 머리줄 k 의 본문: 같은 줄의 ':' 뒤(if x: return y) 또는 다음 줄들 */
  private body(k: number, j: number): PyStmt[] {
    const l = this.L[k]
    const c = headerColon(l.bare)
    const rest = c >= 0 ? l.bare.slice(c + 1).trim() : ''
    if (rest) {
      const inline: LLine = { ...l, indent: l.indent + 1, bare: rest, code: l.code.slice(c + 1).trim() }
      return this.simpleOrJump(inline)
    }
    return this.block(k + 1, j)
  }

  private head(k: number): { bare: string; code: string } {
    const l = this.L[k]
    const c = headerColon(l.bare)
    return { bare: oneLine(c >= 0 ? l.bare.slice(0, c) : l.bare), code: oneLine(c >= 0 ? l.code.slice(0, c) : l.code) }
  }

  /** 같은 들여쓰기로 이어지는 짝 머리줄(elif · else · except · finally)인가 */
  private sibling(k: number, end: number, base: number, re: RegExp): boolean {
    return k < end && this.L[k].indent === base && re.test(this.L[k].bare)
  }

  private statement(k: number, j: number, end: number, decoStart: number): { list: PyStmt[]; next: number } {
    const l = this.L[k]
    const b = l.bare
    const base = l.indent
    const kw = COMPOUND.exec(b)?.[1]?.replace(/\s+/g, ' ')
    if (!kw || headerColon(b) < 0) return { list: this.simpleOrJump(l), next: j }

    switch (kw) {
      case 'if': return this.ifChain(k, j, end)
      case 'for': case 'async for': case 'while': {
        const h = this.head(k).code
        const body = this.body(k, j)
        let next = j
        const list: PyStmt[] = [{ t: 'loop', kind: kw === 'while' ? 'while' : 'foreach', head: h, s: l.s, e: this.L[j - 1].e, body }]
        // for … else: 반복이 break 없이 끝나면 실행 (반복 뒤에 이어서 그린다)
        if (this.sibling(next, end, base, /^else\b/)) {
          const ej = this.childEnd(next, end)
          list.push(...this.body(next, ej))
          next = ej
        }
        return { list, next }
      }
      case 'try': {
        const body = this.body(k, j)
        const catches: { param: string; s: number; e: number; body: PyStmt[] }[] = []
        let fin: { s: number; e: number; body: PyStmt[] } | null = null
        let next = j
        while (this.sibling(next, end, base, /^except\b/)) {
          const ej = this.childEnd(next, end)
          const param = this.head(next).code.replace(/^except\*?\s*/, '')
          catches.push({ param, s: this.L[next].s, e: this.L[ej - 1].e, body: this.body(next, ej) })
          next = ej
        }
        // try … else: 예외가 없을 때만 실행 → try 본문 끝에 이어 붙인다
        if (this.sibling(next, end, base, /^else\b/)) {
          const ej = this.childEnd(next, end)
          body.push(...this.body(next, ej))
          next = ej
        }
        if (this.sibling(next, end, base, /^finally\b/)) {
          const ej = this.childEnd(next, end)
          fin = { s: this.L[next].s, e: this.L[ej - 1].e, body: this.body(next, ej) }
          next = ej
        }
        return { list: [{ t: 'try', s: l.s, e: this.L[next - 1].e, body, catches, fin }], next }
      }
      case 'with': case 'async with': {
        // with open(p) as f: → "열고(준비) 본문 실행 후 자동으로 닫기". 머리줄을 한 단계로, 본문은 이어서
        const h = this.head(k).code
        return { list: [{ t: 'simple', text: h, s: l.s, e: l.e }, ...this.body(k, j)], next: j }
      }
      case 'def': case 'async def': case 'class': {
        const m = /^(?:async\s+)?(def|class)\s+(\w+)\s*(\(([\s\S]*?)\))?/.exec(b)
        const name = m?.[2] ?? '?'
        const params = oneLine(m?.[4] ?? '').replace(/\b(self|cls)\s*,?\s*/, '')
        const e = this.L[j - 1].e
        const isFn = m?.[1] === 'def'
        const def: PyStmt = { t: 'def', what: isFn ? '함수' : '클래스', text: isFn ? `${name}(${params})` : `class ${name}`, s: decoStart || l.s, e }
        // 분석기 심볼과 같은 시작 줄(데코레이터 줄)을 써야 같은 함수로 묶인다
        if (isFn) def.locs = [{ line: decoStart || l.s, col: l.indent + 1, end: e, name, params }]
        return { list: [def], next: j }
      }
      case 'match': {
        const expr = this.head(k).code.replace(/^match\s+/, '')
        const cases: { label: string; arrow: boolean; s: number; body: PyStmt[] }[] = []
        // case 줄들은 match 보다 한 단계 더 들여 써 있다
        let c = k + 1
        while (c < j) {
          const cj = this.childEnd(c, j)
          if (/^case\b/.test(this.L[c].bare)) cases.push({ label: this.head(c).code, arrow: true, s: this.L[c].s, body: this.body(c, cj) })
          c = cj
        }
        return { list: [{ t: 'switch', expr, s: l.s, e: this.L[j - 1].e, cases }], next: j }
      }
      default: // 짝 없이 나온 elif · else · except … (잘못 들여 쓴 코드): 본문만
        return { list: this.body(k, j), next: j }
    }
  }

  /** if … elif … else: elif 는 "거짓이면 다음 if" 로 이어 붙인다 */
  private ifChain(k: number, j: number, end: number): { list: PyStmt[]; next: number } {
    const base = this.L[k].indent
    const parts: { cond: string; s: number; body: PyStmt[] }[] = [{ cond: this.head(k).code.replace(/^if\s+/, ''), s: this.L[k].s, body: this.body(k, j) }]
    let els: PyStmt[] | null = null
    let next = j
    while (this.sibling(next, end, base, /^elif\b/)) {
      const ej = this.childEnd(next, end)
      parts.push({ cond: this.head(next).code.replace(/^elif\s+/, ''), s: this.L[next].s, body: this.body(next, ej) })
      next = ej
    }
    if (this.sibling(next, end, base, /^else\b/)) {
      const ej = this.childEnd(next, end)
      els = this.body(next, ej)
      next = ej
    }
    const e = this.L[next - 1].e
    let chain: PyStmt[] | null = els
    for (let p = parts.length - 1; p >= 0; p--) chain = [{ t: 'if', cond: parts[p].cond, s: parts[p].s, e, then: parts[p].body, els: chain }]
    return { list: chain!, next }
  }

  /** 보통 문장 · return · raise · break · continue */
  private simpleOrJump(l: LLine): PyStmt[] {
    const out: PyStmt[] = []
    for (const part of splitSemis(l)) {
      const b = part.bare
      const text = oneLine(part.code)
      if (isDocstring(b) || /^pass$/.test(b) || b === '...') continue // 설명 문자열 · 빈 자리 표시는 흐름이 아니다
      const jump = /^(return|raise|break|continue)\b/.exec(b)?.[1]
      if (jump) {
        const kind = jump === 'raise' ? 'throw' : jump as 'return' | 'break' | 'continue'
        out.push({ t: 'jump', kind, text, s: part.s, e: part.e })
        continue
      }
      out.push({ t: 'simple', text, s: part.s, e: part.e })
    }
    return out
  }
}

/** Python 함수 · 파일 최상위 코드 · 안쪽 함수의 본문을 구문 목록으로 */
export function parsePythonSymbol(file: SourceFile, fn: { id: string; name: string; start: number; end: number }, opts: { top: boolean; localLine: number | null }): { stmts: PyStmt[]; hasBody: boolean; params: string } {
  if (opts.top) {
    const L = logicalLines(file, 1, file.lines.length)
    return { stmts: new PyParser(L).block(0, L.length), hasBody: true, params: '' }
  }
  const L = logicalLines(file, Math.max(1, fn.start), Math.min(file.lines.length, Math.max(fn.end, fn.start)))
  // def 머리줄 찾기 (데코레이터 줄 다음). 안쪽 함수면 그 줄의 def
  const name = fn.name.replace(/\s.*$/, '')
  // (안쪽 함수의 줄이 데코레이터 줄이면 그 아래의 def 까지 내려간다)
  const at = opts.localLine != null ? L.findIndex((l) => l.s === opts.localLine) : -1
  const k = opts.localLine != null
    ? (at < 0 ? -1 : L.findIndex((l, i) => i >= at && /^(?:async\s+)?def\b/.test(l.bare)))
    : L.findIndex((l) => new RegExp(`^(?:async\\s+)?def\\s+${name}\\b`).test(l.bare))
  if (k < 0) return { stmts: [], hasBody: false, params: '' }
  const params = oneLine(/\(([\s\S]*?)\)\s*(?:->[^:]*)?:/.exec(L[k].code)?.[1] ?? '').replace(/\b(self|cls)\s*,?\s*/, '')
  let j = k + 1
  while (j < L.length && L[j].indent > L[k].indent) j++
  // def f(): return x 처럼 한 줄이면 ':' 뒤가 본문
  const c = headerColon(L[k].bare)
  const inline = c >= 0 ? L[k].bare.slice(c + 1).trim() : ''
  const stmts = inline
    ? new PyParser([{ ...L[k], indent: L[k].indent + 1, bare: inline, code: L[k].code.slice(c + 1).trim() }]).block(0, 1)
    : new PyParser(L).block(k + 1, j)
  return { stmts, hasBody: true, params }
}

/** 파일에 함수 · 클래스 밖에서 바로 실행되는 코드가 있는가 (import · 설명 문자열 · 데코레이터 제외) */
export function pythonHasTopCode(file: SourceFile): boolean {
  return logicalLines(file, 1, file.lines.length).some((l) => l.indent === 0 && !/^(import|from|def|async\s+def|class|@)\b|^@/.test(l.bare) && !isDocstring(l.bare))
}

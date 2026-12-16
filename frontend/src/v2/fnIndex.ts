// 파일의 함수 목록(안쪽 함수 포함)과 "흐름도 단계 하나가 호출하는 함수" 찾기.
// 문법 학습(함수 흐름도 · 실행 순서 따라가기)과 업무 학습(업무 흐름도 → 함수 흐름으로 들어가기)이 함께 쓴다.
import { FN_KINDS, isLocalSymbol, isTopSymbol, localBase, localFunctions, topLevelSymbol, type SNode } from './syntaxFlow.ts'
import type { CodeSymbol, Project, SourceFile } from './types.ts'

export interface FileFns {
  /** 분석기 심볼(+ 파일 최상위 코드) */
  fns: CodeSymbol[]
  /** 안쪽 함수로 대신한 것을 뺀 분석기 심볼 */
  visible: CodeSymbol[]
  /** 함수 안에서 정의한 함수 */
  locals: CodeSymbol[]
  /** 중복을 거르기 전 안쪽 함수 전부 (흐름도의 호출 연결용) */
  rawLocals: CodeSymbol[]
  /** 같은 함수를 가리키는 여러 id → 화면에서 쓰는 id */
  canon: (id: string) => string
  /** 안쪽 함수 → 바깥 함수 id */
  parentOf: Map<string, string>
  byId: Map<string, CodeSymbol>
}

const ffCache = new WeakMap<CodeSymbol[], WeakMap<SourceFile, FileFns>>()

/**
 * 파일의 함수 목록.
 * - 바깥 함수 안의 함수: 정확한 위치(줄:칸)를 아는 안쪽 함수로 보여준다. 분석기가 같은 함수를 심볼로 잡았으면 그 id를 안쪽 함수로 돌린다
 * - 파일 최상위 함수(const f = () => {…}): 분석기 심볼이 있으면 그대로 쓴다
 */
export function fileFunctions(p: Project, file: SourceFile): FileFns {
  let byFile = ffCache.get(p.symbols)
  if (!byFile) { byFile = new WeakMap(); ffCache.set(p.symbols, byFile) }
  const hit = byFile.get(file)
  if (hit) return hit

  const list = p.symbols.filter((s) => s.file === file.path && FN_KINDS.has(s.kind)).sort((a, b) => a.start - b.start)
  const top = topLevelSymbol(file, list)
  const fns = top ? [top, ...list] : list
  const alias = new Map<string, string>()
  const hidden = new Set<string>()
  const raw: CodeSymbol[] = []
  const locals: CodeSymbol[] = []
  const parentOf = new Map<string, string>()
  const canon = (id: string) => alias.get(id) ?? id
  const topId = top?.id
  for (const f of [...fns].sort((a, b) => (b.end - b.start) - (a.end - a.start))) { // 바깥 함수부터
    if (hidden.has(f.id)) continue
    for (const l of localFunctions(file, f)) {
      raw.push(l)
      const owner = canon(l.owner!)
      const dup = locals.find((x) => x.name === l.name && x.start === l.start)
      if (dup) { alias.set(l.id, dup.id); continue }
      const sym = fns.find((x) => x !== f && !isTopSymbol(x) && x.name === l.name && x.start === l.start)
      if (sym && owner === topId) { alias.set(l.id, sym.id); continue }
      if (sym) { alias.set(sym.id, l.id); hidden.add(sym.id) }
      locals.push({ ...l, owner })
      parentOf.set(l.id, owner)
    }
  }
  const visible = fns.filter((f) => !hidden.has(f.id))
  const out: FileFns = { fns, visible, locals, rawLocals: raw, canon, parentOf, byId: new Map([...visible, ...locals].map((x) => [x.id, x])) }
  byFile.set(file, out)
  return out
}

/** line을 감싸는 가장 안쪽 함수 (파일 최상위 코드 · 한 줄짜리 안쪽 함수 제외) */
export function innermostFn(ff: FileFns, line: number): CodeSymbol | null {
  return [...ff.visible.filter((s) => !isTopSymbol(s)), ...ff.locals.filter((l) => l.end > l.start)]
    .filter((s) => line >= s.start && line <= s.end)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] ?? null
}

/** 흐름도로 그릴 수 있는 코드 파일의 함수인가 (XML 매퍼 · SQL 등 제외) */
export const flowable = (s: CodeSymbol) => !!s.file && /\.(java|kt|[cm]?[jt]sx?|html?|jspf?|vue|svelte|ejs|py)$/i.test(s.file)

/** 호출처럼 보여도 함수 호출이 아닌 키워드 */
const CALL_SKIP = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'new', 'super', 'await', 'sizeof', 'synchronized', 'do', 'else', 'try'])

const nameCache = new WeakMap<CodeSymbol[], { byName: Map<string, CodeSymbol[]>; byId: Map<string, CodeSymbol> }>()
function symIndex(p: Project) {
  let x = nameCache.get(p.symbols)
  if (!x) {
    const byName = new Map<string, CodeSymbol[]>()
    for (const s of p.symbols) {
      if (!s.file || !FN_KINDS.has(s.kind)) continue
      const a = byName.get(s.name) ?? []
      a.push(s)
      byName.set(s.name, a)
    }
    x = { byName, byId: new Map(p.symbols.map((s) => [s.id, s])) }
    nameCache.set(p.symbols, x)
  }
  return x
}

/**
 * 파일 file의 줄 [start, end] · 문장 text 안에서 호출하는 프로젝트 함수.
 * 분석기의 호출 관계 + 문장 속 `이름(` 호출(같은 파일 → 프로젝트에 하나뿐인 이름 순). self는 뺀다.
 */
export function callsIn(p: Project, file: SourceFile, range: { start: number; end: number }, text: string, self?: string): CodeSymbol[] {
  const { byName, byId } = symIndex(p)
  const seen = new Set<string>()
  const out: CodeSymbol[] = []
  const add = (c?: CodeSymbol) => { if (c && flowable(c) && c.id !== self && !seen.has(c.id)) { seen.add(c.id); out.push(c) } }
  for (const c of p.calls) {
    if (c.line < range.start || c.line > range.end || byId.get(c.from)?.file !== file.path) continue
    const to = byId.get(c.to)
    if (to?.file && to.kind !== 'table') add(to)
  }
  for (const m of text.matchAll(/(^|[^\w$.]|\bthis\s*\.\s*)([A-Za-z_$][\w$]*)\s*\(/g)) {
    const name = m[2]
    if (CALL_SKIP.has(name) || /\bnew\s+$/.test(text.slice(0, m.index + m[1].length))) continue
    const cands = byName.get(name) ?? []
    add(cands.find((c) => c.file === file.path) ?? (cands.length === 1 ? cands[0] : undefined))
  }
  return out
}

export interface CallTarget { sym: CodeSymbol; local: boolean }

/** 함수 흐름도의 단계 n이 정의 · 호출하는 함수: 안쪽 함수 먼저, 그다음 이 파일 · 다른 파일의 함수 */
export function stepTargets(p: Project, file: SourceFile, fn: CodeSymbol | null, n: SNode | null, ff: FileFns): CallTarget[] {
  const out: CallTarget[] = []
  if (!n || n.kind === 'start' || n.kind === 'end') return out
  const seen = new Set<string>(fn ? [fn.id] : [])
  for (const l of n.locals ?? []) {
    const s = ff.byId.get(ff.canon(l.id))
    if (s && !seen.has(s.id)) { seen.add(s.id); out.push({ sym: s, local: true }) }
  }
  const localNames = new Set(out.map((x) => localBase(x.sym.name)))
  for (const c of callsIn(p, file, n, n.stmts.map((x) => x.text).join('\n'), fn?.id)) {
    const s = c.file === file.path ? ff.byId.get(ff.canon(c.id)) ?? c : c
    if (seen.has(s.id) || localNames.has(c.name)) continue
    seen.add(s.id)
    out.push({ sym: s, local: isLocalSymbol(s) })
  }
  return out
}

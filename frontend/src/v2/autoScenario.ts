// 실행 타임라인용 시나리오: 학습용으로 작성된 시나리오가 없으면(업로드한 프로젝트) 코드 구조로 자동 생성한다.
// Call Flow 시퀀스(호출 · 반환 순서)를 따라 한 단계씩 진행하고, 그 사이에 업무 흐름도의 조건 · 거절 단계를 끼워 넣는다.
// 실제로 실행하지 않으므로 조건의 결과(TRUE/FALSE)와 변수 값은 알 수 없다 → 화면에 "모의 실행"으로 표시한다.
import { buildSequence } from './sequence.ts'
import type { BizNode, CodeSymbol, ExecScenario, ExecStep, Feature, Project } from './types.ts'

const MAX_STEPS = 150
const cache = new WeakMap<Project, Map<string, ExecScenario[]>>()

/** 이 업무 기능의 실행 시나리오 (작성된 것 우선, 없으면 자동 생성) */
export function scenariosOf(p: Project, f: Feature): ExecScenario[] {
  const authored = p.scenarios[f.id]
  if (authored?.length) return authored
  let byFeature = cache.get(p)
  if (!byFeature) { byFeature = new Map(); cache.set(p, byFeature) }
  let list = byFeature.get(f.id)
  if (!list) {
    const auto = buildAutoScenario(p, f)
    list = auto ? [auto] : []
    byFeature.set(f.id, list)
  }
  return list
}

function buildAutoScenario(p: Project, f: Feature): ExecScenario | null {
  if (!f.entry) return null
  const seq = buildSequence(p, f, { hideDomain: true })
  if (!seq.messages.length) return null
  const byId = new Map(p.symbols.map((s) => [s.id, s]))
  const parts = new Map(seq.participants.map((x) => [x.key, x]))
  const flow = p.flows[f.id] ?? p.autoFlows?.[f.id]

  const label = (s: CodeSymbol | undefined): string => {
    if (!s) return '?'
    if (s.kind === 'sql') return `SQL ${s.name}`
    const owner = s.owner ? byId.get(s.owner) : undefined
    return owner && owner.kind !== 'file' ? `${owner.name}.${s.name}()` : `${s.name}()`
  }
  const nodeAt = (file: string, line: number) =>
    flow?.nodes.find((n) => n.type !== 'START' && n.type !== 'END' && n.ranges.some((r) => r.file === file && line >= r.start && line <= r.end))?.id

  // 업무 흐름도의 조건 · 거절 단계 (호출 사이에 끼워 넣는다)
  const ruleNodes: { node: BizNode; file: string; line: number }[] = (flow?.nodes ?? [])
    .filter((n) => n.type === 'CONDITION' || n.type === 'ERROR')
    .flatMap((n) => (n.ranges[0]?.file ? [{ node: n, file: n.ranges[0].file, line: n.ranges[0].start }] : []))
  const emitted = new Set<string>()

  const steps: ExecStep[] = []
  // 호출 스택: 심볼 id와 표시 이름을 함께 쌓는다
  const ids: string[] = []
  const names: string[] = []
  const add = (s: Omit<ExecStep, 'stack' | 'vars'>) => {
    if (!s.file || steps.length >= MAX_STEPS) return
    steps.push({ ...s, stack: [...names], vars: { '현재 실행': names[names.length - 1] ?? '-', '호출 깊이': String(names.length) } })
  }
  /** sym 안에서 uptoLine 이전에 있는 조건 · 거절 단계를 먼저 보여준다 */
  const flushRules = (sym: CodeSymbol | undefined, uptoLine: number) => {
    if (!sym?.file) return
    for (const r of ruleNodes) {
      if (emitted.has(r.node.id) || r.file !== sym.file || r.line < sym.start || r.line > sym.end || r.line > uptoLine) continue
      emitted.add(r.node.id)
      add({
        file: r.file, line: r.line, nodeId: r.node.id, symbolId: sym.id,
        note: r.node.type === 'CONDITION' ? `조건 판단: ${r.node.label} (실제 값에 따라 분기)` : `${r.node.label} — 조건이 맞으면 여기서 처리가 끝난다`,
      })
    }
  }
  const push = (s: CodeSymbol) => { ids.push(s.id); names.push(label(s)) }
  const pop = () => {
    if (ids.length <= 1) return
    flushRules(byId.get(ids[ids.length - 1]), Number.MAX_SAFE_INTEGER)
    ids.pop()
    names.pop()
  }
  /** id가 스택 맨 위가 될 때까지 끝난 호출을 내린다 (같은 객체 안 호출은 반환 메시지가 없으므로) */
  const popTo = (id: string | undefined) => {
    if (!id || !ids.includes(id)) return
    while (ids.length > 1 && ids[ids.length - 1] !== id) pop()
  }

  // 시작점
  const first = seq.messages[0]
  const root = first.callerId ? byId.get(first.callerId) : undefined
  if (root) {
    push(root)
    add({ file: root.file, line: root.start, symbolId: root.id, nodeId: nodeAt(root.file, root.start), note: `실행 시작: ${label(root)}` })
  } else {
    ids.push('client')
    names.push('Client (브라우저)')
  }

  for (const m of seq.messages) {
    const from = parts.get(m.from)
    const to = parts.get(m.to)
    const caller = m.callerId ? byId.get(m.callerId) : undefined
    const callee = m.symbolId ? byId.get(m.symbolId) : undefined
    if (m.kind === 'call' || m.kind === 'self') {
      popTo(caller?.id)
      flushRules(caller, m.range.start)
      add({
        file: m.range.file || caller?.file || '', line: m.range.start, symbolId: m.symbolId, nodeId: nodeAt(m.range.file, m.range.start),
        note: m.kind === 'self' ? `${m.label} (같은 객체 안의 호출)` : `${from?.title ?? ''} → ${to?.title ?? ''}: ${m.label}`,
      })
      if (callee) {
        push(callee)
        if (callee.file && callee.kind !== 'sql') add({ file: callee.file, line: callee.start, symbolId: callee.id, nodeId: nodeAt(callee.file, callee.start), note: `${label(callee)} 실행 시작` })
      }
    } else {
      popTo(callee?.id)
      flushRules(callee, Number.MAX_SAFE_INTEGER)
      add({ file: m.range.file || caller?.file || '', line: m.range.end, symbolId: m.symbolId, nodeId: nodeAt(m.range.file, m.range.end), note: `← ${to?.title ?? ''}로 반환: ${m.label}` })
      if (callee && ids[ids.length - 1] === callee.id) { ids.pop(); names.pop() }
    }
  }
  while (ids.length > 1) pop()
  flushRules(root ?? byId.get(f.entry), Number.MAX_SAFE_INTEGER)
  if (!steps.length) return null

  return {
    id: 'auto',
    name: '자동 · 호출 순서',
    description: '코드의 호출 관계와 업무 흐름도로 자동 생성한 실행 순서입니다. 실제로 실행하지 않으므로 조건 결과와 변수 값은 표시하지 않고, 조건 · 거절 단계는 해당 위치에 함께 보여줍니다.',
    steps,
    auto: true,
  }
}

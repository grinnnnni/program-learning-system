// 개념 연결 → "이 개념을 시각화에서 보기": 그 시각화에 이 개념이 쓰인 코드와 이어지는 요소가 있는가
import { scenariosOf } from './autoScenario.ts'
import type { ViewId } from './concepts.ts'
import { buildSequence } from './sequence.ts'
import type { CodeRange, Feature, Project } from './types.ts'
import { overlaps, symRange } from './views/shared.ts'

const hit = (occ: CodeRange[], r: CodeRange | null | undefined) => !!r && occ.some((o) => overlaps(o, r))
const lineHit = (occ: CodeRange[], file: string, line: number) => occ.some((o) => o.file === file && line >= o.start && line <= o.end)

/** view에 occ(개념이 쓰인 곳)와 겹치는 요소가 하나라도 있으면 true */
export function conceptInView(p: Project, f: Feature, view: ViewId, occ: CodeRange[]): boolean {
  if (!occ.length) return false
  switch (view) {
    case 'business': {
      const flow = p.flows[f.id] ?? p.autoFlows[f.id]
      return !!flow?.nodes.some((n) => n.ranges.some((r) => hit(occ, r)))
    }
    case 'sequence':
      return buildSequence(p, f, { hideDomain: false }).messages.some((m) => m.kind !== 'return' && hit(occ, m.range))
    case 'timeline':
      return scenariosOf(p, f).some((sc) => sc.steps.some((s) => (s.file && lineHit(occ, s.file, s.line)) || (s.symbolId && hit(occ, symRange(p, s.symbolId)))))
    case 'arch':
      return f.chain.some((id) => hit(occ, symRange(p, id)))
    case 'di': {
      if (!p.beans.length) return false
      if (p.beans.some((b) => hit(occ, b.registeredAt ? (symRange(p, b.id) ?? b.registeredAt) : null))) return true
      return p.deps.some((d) => d.type === 'INJECTS' && lineHit(occ, d.file, d.line))
    }
    case 'project':
      return occ.some((o) => p.files.some((x) => x.path === o.file))
  }
}

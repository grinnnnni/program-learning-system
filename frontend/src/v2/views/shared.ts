import type { Selection } from '../store.ts'
import type { CodeRange, Feature, Project } from '../types.ts'

export type PickTarget = { ranges: CodeRange[]; nodeId?: string | null; symbolId?: string | null; conceptId?: string | null; label?: string | null; focus?: CodeRange; /** 문법 학습 탭에서 이 코드를 보여준다 (업무 계층 단계 클릭) */ toSyntax?: boolean }

export interface ViewProps {
  project: Project
  feature: Feature
  mode: 'full' | 'panel'
  onPick: (t: PickTarget) => void
}

export const overlaps = (a: CodeRange, b: CodeRange) => a.file === b.file && a.start <= b.end && b.start <= a.end

export function selOverlaps(sel: Selection, r: CodeRange): boolean {
  return sel.ranges.some((s) => overlaps(s, r))
}

export const symRange = (p: Project, id: string): CodeRange | null => {
  const s = p.symbols.find((x) => x.id === id)
  return s && s.file ? { file: s.file, start: s.start, end: s.end } : null
}

export const fileName = (path: string) => path.split('/').pop() ?? path

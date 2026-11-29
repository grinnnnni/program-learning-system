// 화면 간 공유 상태 (Zustand)
// 원칙: 세 관점(업무/실행/구조)의 그림은 따로 그리고, "선택 상태"(코드 위치·심볼·노드)만 공유해 관점 사이를 전환한다.
import { create } from 'zustand'
import type { ViewId } from './concepts.ts'
import { innermostSymbol } from './explain.ts'
import type { CodeRange, Project } from './types.ts'

export interface Selection {
  ranges: CodeRange[]
  line: { file: string; line: number } | null
  nodeId: string | null
  symbolId: string | null
  conceptId: string | null
  label: string | null
}
const EMPTY: Selection = { ranges: [], line: null, nodeId: null, symbolId: null, conceptId: null, label: null }

interface Loc { file: string; line: number }

interface State {
  project: Project | null
  featureId: string | null
  view: ViewId
  openFile: string | null
  sel: Selection
  reveal: { line: number; key: number } | null
  history: Loc[]
  histIdx: number
  scenarioId: string | null
  step: number | null
  /** Project Explorer 보이기 (문법 학습 · 업무 학습 공통, 브라우저에 저장) */
  explorerOpen: boolean

  setProject: (p: Project) => void
  setFeature: (id: string) => void
  setView: (v: ViewId) => void
  /** 파일 열기 (Cross-File Navigation 이력에 기록) */
  open: (file: string, line?: number) => void
  /** 시각화 요소 선택 → 연결된 코드 범위 강조 */
  pick: (t: { ranges: CodeRange[]; nodeId?: string | null; symbolId?: string | null; conceptId?: string | null; label?: string | null; focus?: CodeRange }) => void
  /** 코드 라인 선택 → 연결된 시각화 요소 강조 */
  pickLine: (file: string, line: number) => void
  clearSel: () => void
  setStep: (scenarioId: string | null, step: number | null) => void
  back: () => void
  toggleExplorer: () => void
  forward: () => void
}

let revealKey = 0

export const useV2 = create<State>((set, get) => ({
  toggleExplorer: () => {
    const next = !get().explorerOpen
    localStorage.setItem('codeflow.explorer', next ? 'shown' : 'hidden')
    set({ explorerOpen: next })
  },
  project: null,
  featureId: null,
  view: 'arch',
  openFile: null,
  sel: EMPTY,
  reveal: null,
  history: [],
  histIdx: -1,
  scenarioId: null,
  step: null,
  explorerOpen: localStorage.getItem('codeflow.explorer') !== 'hidden',

  setProject: (p) => set({
    project: p, featureId: p.features[0]?.id ?? null, openFile: null, sel: EMPTY,
    history: [], histIdx: -1, scenarioId: null, step: null, view: 'arch',
  }),
  setFeature: (id) => set({ featureId: id, sel: EMPTY, scenarioId: null, step: null }),
  setView: (v) => set({ view: v }),

  open: (file, line = 1) => {
    const { history, histIdx, openFile } = get()
    const cur = history[histIdx]
    const nextHist = cur && cur.file === file && cur.line === line ? history : [...history.slice(0, histIdx + 1), { file, line }]
    set({
      openFile: file,
      reveal: { line, key: ++revealKey },
      history: nextHist.slice(-50),
      histIdx: Math.min(nextHist.length, 50) - 1,
    })
    void openFile
  },

  pick: (t) => {
    const focus = t.focus ?? t.ranges.find((r) => r.file === get().openFile) ?? t.ranges[0]
    set({
      sel: { ranges: t.ranges, line: null, nodeId: t.nodeId ?? null, symbolId: t.symbolId ?? null, conceptId: t.conceptId ?? null, label: t.label ?? null },
    })
    if (focus && focus.file) get().open(focus.file, focus.start)
  },

  pickLine: (file, line) => {
    const p = get().project
    const sym = p ? innermostSymbol(p, file, line) : undefined
    set({
      sel: { ranges: [{ file, start: line, end: line }], line: { file, line }, nodeId: null, symbolId: sym?.id ?? null, conceptId: null, label: null },
    })
    const { history, histIdx } = get()
    const cur = history[histIdx]
    if (!cur || cur.file !== file || Math.abs(cur.line - line) > 0) {
      const nh = [...history.slice(0, histIdx + 1), { file, line }].slice(-50)
      set({ history: nh, histIdx: nh.length - 1 })
    }
  },

  clearSel: () => set({ sel: EMPTY }),
  setStep: (scenarioId, step) => set({ scenarioId, step }),

  back: () => {
    const { history, histIdx } = get()
    if (histIdx <= 0) return
    const loc = history[histIdx - 1]
    set({ histIdx: histIdx - 1, openFile: loc.file, reveal: { line: loc.line, key: ++revealKey } })
  },
  forward: () => {
    const { history, histIdx } = get()
    if (histIdx >= history.length - 1) return
    const loc = history[histIdx + 1]
    set({ histIdx: histIdx + 1, openFile: loc.file, reveal: { line: loc.line, key: ++revealKey } })
  },
}))

export const VIEW_GROUPS: { id: 'p1' | 'p2' | 'p3'; title: string; short: string; question: string; views: { id: ViewId; label: string; full: string }[] }[] = [
  { id: 'p1', title: '① 업무 흐름', short: '① 업무', question: '사용자의 요청이 어떤 업무 규칙을 거치는가?', views: [{ id: 'business', label: '업무 흐름도', full: '업무 흐름도' }] },
  { id: 'p2', title: '② 실행 흐름', short: '② 실행', question: '실제 코드가 어떤 순서로 호출되는가?', views: [{ id: 'sequence', label: 'Call Flow', full: 'Call Flow (호출 시퀀스)' }, { id: 'timeline', label: '타임라인', full: '실행 타임라인 (모의 실행)' }] },
  { id: 'p3', title: '③ 구조적 관계', short: '③ 구조', question: '클래스와 객체가 어떤 관계로 연결되어 있는가?', views: [{ id: 'arch', label: '아키텍처', full: '아키텍처 (MVC 계층)' }, { id: 'di', label: '의존 관계', full: '의존 관계 (IoC / DI)' }, { id: 'project', label: '전체 구조도', full: '프로젝트 전체 구조도' }] },
]
export const groupOf = (v: ViewId) => VIEW_GROUPS.find((g) => g.views.some((x) => x.id === v))!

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

/** 학습 화면 종류: 문법 학습과 업무 학습은 코드 위치(열린 파일 · 선택 · 이동 이력)를 따로 기억한다 */
export type StudyMode = 'syntax' | 'biz'
/** 화면마다 따로 기억하는 코드 위치 */
interface NavSlot { openFile: string | null; sel: Selection; reveal: { line: number; key: number } | null; history: HistLoc[]; histIdx: number; jumpedAt: string | null }
const EMPTY_NAV: NavSlot = { openFile: null, sel: EMPTY, reveal: null, history: [], histIdx: -1, jumpedAt: null }

interface State {
  project: Project | null
  featureId: string | null
  view: ViewId
  /** 메인화면(업무 구조)이 따로 기억하는 분석도 · 업무 기능: 다른 화면에 다녀와도 떠나기 전 화면으로 돌아온다 */
  ovView: ViewId
  ovFeatureId: string | null
  setOvView: (v: ViewId) => void
  openFile: string | null
  sel: Selection
  reveal: { line: number; key: number } | null
  history: HistLoc[]
  histIdx: number
  scenarioId: string | null
  step: number | null
  /** Project Explorer 보이기 (문법 학습 · 업무 학습 공통, 브라우저에 저장) */
  explorerOpen: boolean
  /** 지금 코드 위치를 쓰고 있는 학습 화면과, 다른 화면의 저장된 위치 */
  navOwner: StudyMode | null
  navSlots: Partial<Record<StudyMode, NavSlot>>
  /** 다음 화면 전환 때 지금 위치를 그대로 가져갈지 (「이 코드를 업무에서 보기」 같은 명시적 이동) */
  navCarry: boolean
  /** 학습 화면에 들어올 때: 떠나는 화면의 위치를 저장하고, 들어오는 화면의 위치를 되살린다 */
  enterMode: (mode: StudyMode) => void
  /** 지금 보는 코드 위치를 가지고 다른 학습 화면으로 간다 (navigate 직전에 부른다) */
  carryNav: () => void

  setProject: (p: Project) => void
  setFeature: (id: string) => void
  setView: (v: ViewId) => void
  /** 파일 열기 (Cross-File Navigation 이력에 기록) */
  open: (file: string, line?: number) => void
  /** 시각화 요소 선택 → 연결된 코드 범위 강조 */
  pick: (t: { ranges: CodeRange[]; nodeId?: string | null; symbolId?: string | null; conceptId?: string | null; label?: string | null; focus?: CodeRange }) => void
  /** 코드 라인 선택 → 연결된 시각화 요소 강조 */
  pickLine: (file: string, line: number) => void
  /** 정의 · 파일로 이동(파일 열기 · Ctrl+클릭 · 말풍선 링크)해서 고른 줄 "파일:줄". 다른 줄을 고르면 맞지 않게 된다 */
  jumpedAt: string | null
  jumpTo: (file: string, line: number) => void
  clearSel: () => void
  setStep: (scenarioId: string | null, step: number | null) => void
  back: () => void
  histGo: (dir: -1 | 1) => void
  toggleExplorer: () => void
  forward: () => void
}

let revealKey = 0

/** 이동 이력 한 칸: 위치 + 그때의 선택(블록 강조 등). 선택은 그 칸을 떠날 때 저장한다 */
export interface HistLoc extends Loc { sel?: Selection }

/** 지금 선택이 이 파일 것이면 그대로 저장 (다른 파일 선택이면 저장하지 않음) */
const selFor = (sel: Selection, file: string): Selection | undefined =>
  sel.line?.file === file || (!sel.line && sel.ranges.some((r) => r.file === file)) ? sel : undefined

/** 한 줄을 고른 선택 상태 */
function lineSel(p: Project | null, file: string, line: number): Selection {
  const sym = p ? innermostSymbol(p, file, line) : undefined
  return { ranges: [{ file, start: line, end: line }], line: { file, line }, nodeId: null, symbolId: sym?.id ?? null, conceptId: null, label: null }
}

export const useV2 = create<State>((set, get) => ({
  toggleExplorer: () => {
    const next = !get().explorerOpen
    localStorage.setItem('codeflow.explorer', next ? 'shown' : 'hidden')
    set({ explorerOpen: next })
  },
  project: null,
  featureId: null,
  jumpedAt: null,
  jumpTo: (file, line) => { get().open(file, line); get().pickLine(file, line); set({ jumpedAt: file + ':' + line }) },
  view: 'arch',
  ovView: 'arch',
  ovFeatureId: null,
  setOvView: (v) => set({ ovView: v }),
  openFile: null,
  sel: EMPTY,
  reveal: null,
  history: [],
  histIdx: -1,
  scenarioId: null,
  step: null,
  explorerOpen: localStorage.getItem('codeflow.explorer') !== 'hidden',
  navOwner: null,
  navSlots: {},
  navCarry: false,
  carryNav: () => set({ navCarry: true }),
  enterMode: (mode) => {
    const st = get()
    if (st.navOwner === mode) { if (st.navCarry) set({ navCarry: false }); return }
    const cur: NavSlot = { openFile: st.openFile, sel: st.sel, reveal: st.reveal, history: st.history, histIdx: st.histIdx, jumpedAt: st.jumpedAt }
    const slots = st.navOwner ? { ...st.navSlots, [st.navOwner]: cur } : st.navSlots
    // 처음 들어온 화면은 지금 상태를 그대로 쓴다
    const next = st.navCarry || !st.navOwner ? cur : (slots[mode] ?? EMPTY_NAV)
    set({ ...next, reveal: next.openFile ? { line: next.reveal?.line ?? next.sel.line?.line ?? 1, key: ++revealKey } : null, navSlots: slots, navOwner: mode, navCarry: false })
  },

  setProject: (p) => set({
    project: p, featureId: p.features[0]?.id ?? null, openFile: null, sel: EMPTY,
    history: [], histIdx: -1, scenarioId: null, step: null, view: 'arch', ovView: 'arch', ovFeatureId: null,
    jumpedAt: null, reveal: null, navOwner: null, navSlots: {}, navCarry: false,
  }),
  setFeature: (id) => set({ featureId: id, sel: EMPTY, scenarioId: null, step: null }),
  setView: (v) => set({ view: v }),

  // 이동 이력(◀ ▶): 파일 열기 · 정의로 이동 · 시각화에서 고르기처럼 「이동」할 때만 쌓는다.
  // 줄을 누르면 지금 위치(현재 이력 칸)의 줄만 바꾼다 → ◀ 를 누르면 이동하기 직전에 보던 줄로 돌아간다.
  open: (file, line = 1) => {
    const { history, histIdx, openFile, sel } = get()
    const h = history.slice(0, histIdx + 1)
    if (openFile) {
      const last = h[h.length - 1]
      const here: HistLoc = { file: openFile, line: sel.line?.file === openFile ? sel.line.line : last?.file === openFile ? last.line : 1, sel: selFor(sel, openFile) }
      if (last && last.file === openFile) h[h.length - 1] = here
      else h.push(here)
    }
    const last = h[h.length - 1]
    if (!last || last.file !== file || last.line !== line) h.push({ file, line })
    const nh = h.slice(-50)
    set({ openFile: file, reveal: { line, key: ++revealKey }, history: nh, histIdx: nh.length - 1 })
  },

  pick: (t) => {
    const focus = t.focus ?? t.ranges.find((r) => r.file === get().openFile) ?? t.ranges[0]
    // 지금 위치를 이력에 남긴 뒤 선택을 바꾼다
    if (focus && focus.file) get().open(focus.file, focus.start)
    set({
      sel: { ranges: t.ranges, line: null, nodeId: t.nodeId ?? null, symbolId: t.symbolId ?? null, conceptId: t.conceptId ?? null, label: t.label ?? null },
    })
  },

  pickLine: (file, line) => {
    set({ sel: lineSel(get().project, file, line) })
    const { history, histIdx } = get()
    const cur = history[histIdx]
    if (cur && cur.file === file) {
      if (cur.line !== line) { const nh = history.slice(); nh[histIdx] = { file, line }; set({ history: nh }) }
    } else {
      const nh = [...history.slice(0, histIdx + 1), { file, line }].slice(-50)
      set({ history: nh, histIdx: nh.length - 1 })
    }
  },

  clearSel: () => set({ sel: EMPTY }),
  setStep: (scenarioId, step) => set({ scenarioId, step }),

  back: () => get().histGo(-1),
  forward: () => get().histGo(1),
  // 떠나는 칸에 지금 선택을 저장하고, 가는 칸의 선택(블록 강조 포함)을 되살린다
  histGo: (dir) => {
    const { history, histIdx, project, sel, openFile } = get()
    const to = histIdx + dir
    if (to < 0 || to >= history.length) return
    const nh = history.slice()
    const cur = nh[histIdx]
    if (cur && openFile === cur.file) nh[histIdx] = { ...cur, sel: selFor(sel, cur.file) ?? cur.sel }
    const loc = nh[to]
    set({ history: nh, histIdx: to, openFile: loc.file, reveal: { line: loc.line, key: ++revealKey }, sel: loc.sel ?? lineSel(project, loc.file, loc.line) })
  },
}))

export const VIEW_GROUPS: { id: 'p1' | 'p2' | 'p3'; title: string; short: string; question: string; views: { id: ViewId; label: string; full: string }[] }[] = [
  { id: 'p1', title: '① 업무 흐름', short: '① 업무', question: '사용자의 요청이 어떤 업무 규칙을 거치는가?', views: [{ id: 'business', label: '업무 흐름도', full: '업무 흐름도' }] },
  { id: 'p2', title: '② 실행 흐름', short: '② 실행', question: '실제 코드가 어떤 순서로 호출되는가?', views: [{ id: 'sequence', label: 'Call Flow', full: 'Call Flow (호출 시퀀스)' }, { id: 'timeline', label: '타임라인', full: '실행 타임라인 (모의 실행)' }] },
  { id: 'p3', title: '③ 구조적 관계', short: '③ 구조', question: '클래스와 객체가 어떤 관계로 연결되어 있는가?', views: [{ id: 'arch', label: '아키텍처', full: '아키텍처 (MVC 계층)' }, { id: 'di', label: '의존 관계', full: '의존 관계 (IoC / DI)' }, { id: 'project', label: '전체 구조도', full: '프로젝트 전체 구조도' }] },
]
export const groupOf = (v: ViewId) => VIEW_GROUPS.find((g) => g.views.some((x) => x.id === v))!

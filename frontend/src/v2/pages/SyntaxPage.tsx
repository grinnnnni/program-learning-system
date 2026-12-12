// 문법 학습 화면: 업무 학습과 같은 프로젝트 트리에서 함수 하나를 골라
// ① 코드 ↔ ② 함수 흐름도(제어 구조) ↔ ③ 문법 설명 ↔ ④ 실행 순서 따라가기(모의)를 서로 연결한다.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import CodeEditor, { type Highlight } from '../../common/CodeEditor.tsx'
import FlowCanvas from '../../common/FlowCanvas.tsx'
import MaxPanel from '../../common/MaxPanel.tsx'
import NumIcon from '../../common/NumIcon.tsx'
import Chevron from '../../common/Chevron.tsx'
import Arrow, { ArrowInto } from '../../common/Arrow.tsx'
import HomeIcon from '../../common/HomeIcon.tsx'
import { useHoverTip } from '../../common/HoverTip.tsx'
import Split from '../../common/Split.tsx'
import Topbar from '../../common/Topbar.tsx'
import Explorer, { ExplorerRail, MobileExplorer } from '../components/Explorer.tsx'
import { useMobile } from '../../common/useMobile.ts'
import LayerBar, { type LayerStep } from '../components/LayerBar.tsx'
import { useV2 } from '../store.ts'
import ModeGate from '../components/ModeGate.tsx'
import { KIND_DOC, syntaxUsage, type SyntaxDoc } from '../syntaxCatalog.ts'
import { libUsage } from '../libCatalog.ts'
import { evalOrder, meaningOf } from '../stmtMeaning.ts'
import { callsIn as callsInRange, fileFunctions, stepTargets, type CallTarget, type FileFns } from '../fnIndex.ts'
import { buildSyntaxFlow, fnTitle, FN_KINDS, isCssFile, isLocalSymbol, isTopSymbol, localBase, type SNode, type SStmt, type SyntaxFlow } from '../syntaxFlow.ts'
import IdentBar, { useIdent } from '../components/IdentBar.tsx'
import type { FlowTipLine } from '../../common/FlowCanvas.tsx'
import { fileName } from '../views/shared.ts'
import { LAYER_INFO, type CodeSymbol } from '../types.ts'
import { useProjectFeature } from './useProject.ts'
import { braceBlocks, selectBlock } from '../codeBlocks.ts'

const EMPTY_FF: FileFns = { fns: [], visible: [], locals: [], rawLocals: [], canon: (id) => id, parentOf: new Map(), byId: new Map() }

const KIND_LABEL: Record<string, string> ={ method: '메서드', constructor: '생성자', function: '함수', component: '컴포넌트', hook: '훅', jsfunction: '함수' }

/** 문법 학습: 업무 학습과 따로 코드 위치를 기억한다 */
export default function SyntaxPage() {
  return <ModeGate mode="syntax"><SyntaxScreen /></ModeGate>
}

function SyntaxScreen() {
  const { project: p, feature } = useProjectFeature()
  const st = useV2()
  const { sel, openFile, reveal, explorerOpen, history, histIdx } = st
  const navigate = useNavigate()
  const layerTip = useHoverTip('업무 학습으로 이동', 'right')
  const homeTip = useHoverTip('메인화면으로 이동', 'right')
  const mobile = useMobile()
  const showExp = explorerOpen && !mobile
  const [fnPick, setFnPick] = useState<{ file: string; id: string } | null>(null)
  const [nodePick, setNodePick] = useState<{ key: string; id: string } | null>(null)
  const [sim, setSim] = useState<{ key: string; path: string[] } | null>(null)
  const [simStack, setSimStack] = useState<SimFrame[]>([])
  const [trail, setTrail] = useState<{ file: string; id: string; start: number; end: number; name: string }[]>([])

  const fnFiles = useMemo(() => new Set(p ? p.symbols.filter((s) => FN_KINDS.has(s.kind) && s.file).map((s) => s.file) : []), [p])
  const defaultFile = useMemo(() => {
    if (!p) return null
    const inChain = feature?.chain.map((id) => p.symbols.find((s) => s.id === id)).find((s) => s && FN_KINDS.has(s.kind) && s.file)
    return inChain?.file ?? p.files.find((f) => fnFiles.has(f.path))?.path ?? p.files[0]?.path ?? null
  }, [p, feature, fnFiles])

  const filePath = openFile ?? defaultFile
  const file = p?.files.find((f) => f.path === filePath) ?? null
  // 함수 · 메서드 목록(파일 최상위 코드 · 안쪽 함수 포함)
  const ff = useMemo(() => (p && file ? fileFunctions(p, file) : null), [p, file])
  const { visible: visibleFns, locals, rawLocals, canon, parentOf, byId: byFnId } = ff ?? EMPTY_FF
  // 함수 목록: 바깥 함수 바로 아래에 안쪽 함수를 들여 쓴다
  const fnOptions = useMemo(() => {
    const out: { sym: CodeSymbol; depth: number }[] = []
    const walk = (sym: CodeSymbol, depth: number) => {
      out.push({ sym, depth })
      locals.filter((l) => parentOf.get(l.id) === sym.id).forEach((l) => walk(l, depth + 1))
    }
    visibleFns.forEach((f) => walk(f, 0))
    return out
  }, [visibleFns, locals, parentOf])
  const ident = useIdent(p, file)
  // 줄을 누르면 그 줄을 감싸는 { } 블록 전체를 한 묶음으로 고른다
  const blocks = useMemo(() => (file ? braceBlocks(file.content) : []), [file])
  const selLine = sel.line && sel.line.file === filePath ? sel.line.line : null

  const fn: CodeSymbol | null = useMemo(() => {
    if (fnPick && fnPick.file === filePath) {
      const f = byFnId.get(canon(fnPick.id))
      if (f) return f
    }
    // 줄을 고르면 그 줄을 감싸는 가장 안쪽 함수 (한 줄짜리 안쪽 함수는 바깥 함수 흐름에서 본다)
    const pickable = [...visibleFns, ...locals.filter((l) => l.end > l.start)]
    if (selLine) {
      const inner = pickable.filter((s) => selLine >= s.start && selLine <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
      if (inner) return inner
    }
    const near = sel.ranges.find((r) => r.file === filePath)
    if (near) {
      const inner = pickable.filter((s) => near.start >= s.start && near.start <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
      if (inner) return inner
    }
    // 기본: 지금 업무에 포함된 함수 → 생성자가 아닌 첫 함수 → 첫 함수
    const real = visibleFns.filter((s) => !isTopSymbol(s))
    return real.find((s) => feature?.chain.includes(s.id)) ?? real.find((s) => s.kind !== 'constructor') ?? visibleFns[0] ?? null
  }, [fnPick, filePath, visibleFns, locals, byFnId, canon, selLine, sel.ranges, feature])

  const fnKey = `${filePath}#${fn?.id ?? ''}`
  const flow: SyntaxFlow | null = useMemo(() => (file && fn ? buildSyntaxFlow(file, fn, rawLocals) : null), [file, fn, rawLocals])
  const byId = useMemo(() => new Map(flow?.nodes.map((n) => [n.id, n]) ?? []), [flow])

  /** 단계 안에서 호출하는 함수: 분석기의 호출 관계 + 문장 속 이름( 호출 */
  const callsIn = (n: SNode) => (p && file ? callsInRange(p, file, n, n.stmts.map((x) => x.text).join('\n'), fn?.id) : [])

  // 클릭해서 선택한 상자에만 말풍선을 붙인다 (마우스를 올렸을 때 보임): ① 문장의 의미 ② 그 안의 업무(프로젝트 함수) 호출
  const tipNodes = useMemo(() => flow?.nodes.map((n) => {
    if (!nodePick || nodePick.key !== fnKey || n.id !== nodePick.id) return n
    const lines: FlowTipLine[] = n.note ? [{ tag: n.type === 'LOOP' ? '반복' : '설명', text: n.note }] : []
    const cond =['if', 'for', 'foreach', 'while', 'do', 'switch'].includes(n.kind)
    n.stmts.slice(0, 3).forEach((st) => {
      if (cond) lines.push({ tag: n.kind === 'switch' ? '분기 값' : '조건', text: `${st.text.replace(/\s+/g, ' ').slice(0, 60)} — ${n.kind === 'switch' ? '이 값과 같은 case로 이동한다' : '결과가 true인지 false인지에 따라 다음 단계가 갈린다'}` })
      else { const m = meaningOf(st.text); if (m) lines.push({ tag: m.tag, text: m.text }) }
    })
    if (n.stmts.length > 3) lines.push({ kind: 'note', text: `외 ${n.stmts.length - 3}문장` })
    callsIn(n).filter((c) => !n.locals?.some((l) => localBase(l.name) === c.name)).forEach((c) => lines.push({ kind: 'call', tag: '함수 호출', text: `${c.name}() → ${fileName(c.file)} · 위의 「→ ${c.name}() 흐름 보기」로 들어갈 수 있습니다` }))
    n.locals?.forEach((l) => lines.push({ kind: 'call', tag: '안쪽 함수', text: `${fnTitle(l.name)} — 위의 「${fnTitle(l.name)} 본문 흐름 보기」로 들어갈 수 있습니다` }))
    if (lines.length && n.stmts.length) lines.push({ kind: 'note', text: '실행 순서는 아래 ④에서 단계별로 볼 수 있습니다' })
    return lines.length ? { ...n, tip: { lines } } : n
  }) ?? [], [flow, nodePick, fnKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const node = nodePick && nodePick.key === fnKey ? byId.get(nodePick.id) ?? null : null
  const path = sim && sim.key === fnKey ? sim.path : null
  const execNode = path ? byId.get(path[path.length - 1]) ?? null : null

  const activeIds = useMemo(() => {
    if (node) return new Set([node.id])
    if (!flow || !selLine) return new Set<string>()
    const hit = flow.nodes
      .filter((n) => n.kind !== 'end' && selLine >= n.start && selLine <= n.end && (n.kind !== 'start' || selLine === n.start))
      .sort((a, b) => (a.end - a.start) - (b.end - b.start))
    return new Set(hit.slice(0, 1).map((n) => n.id))
  }, [node, flow, selLine])

  const highlights: Highlight[] = useMemo(() => {
    if (!file) return []
    const hs: Highlight[] = node
      ? [{ start: node.start, end: node.end, kind: 'range' }]
      : sel.ranges.filter((r) => r.file === file.path).map((r) => ({ start: r.start, end: r.end, kind: 'range' as const }))
    if (execNode) hs.push({ start: execNode.start, end: execNode.end, kind: 'exec' })
    return hs
  }, [file, node, sel.ranges, execNode])

  // 언어 문법 + 이 파일이 쓰는 외부 라이브러리 · API (import로 찾음)
  const usage = useMemo(() => (file ? [...syntaxUsage(file), ...libUsage(file, p ?? null)] : []), [file, p])
  const docsAt = (line: number) => usage.filter((u) => u.lines.includes(line)).map((u) => u.doc)
  // 선택한 코드 줄 · 흐름도 단계에 쓰인 문법 → ③ 목록에서 강조하고 펼친다
  const activeDocs = useMemo(() => {
    if (!file) return [] as string[]
    const ids = new Set<string>()
    if (node) {
      const k = KIND_DOC[node.kind]
      if (k) ids.add(k)
      for (let l = node.start; l <= Math.min(node.end, node.start + 2); l++) docsAt(l).forEach((d) => ids.add(d.id))
    } else if (selLine) docsAt(selLine).forEach((d) => ids.add(d.id))
    return [...ids].filter((id) => usage.some((u) => u.doc.id === id))
  }, [file, node, selLine, usage]) // eslint-disable-line react-hooks/exhaustive-deps
  const bizFeatures = useMemo(() => (p && fn ? p.features.filter((f) => f.chain.includes(fn.id)) : []), [p, fn])

  if (!p) return null

  // ---- 이벤트 ----
  const openPath = (path: string) => { setFnPick(null); setSimStack([]); st.open(path) }
  const onLineClick = (line: number, opts: { ctrl: boolean; column: number }) => {
    if (!file) return
    // Ctrl+클릭은 이동하기 전에 누른 줄(블록)을 먼저 골라 둔다 → ◀ 로 돌아오면 그 블록 강조가 되살아난다
    if (opts.ctrl) selectAt(line)
    if (ident.onClick(line, opts.column, opts.ctrl)) return
    selectAt(line)
  }
  /** 줄 선택 + 블록 강조 */
  const selectAt = (line: number) => {
    if (!file) return
    setFnPick(null)
    setNodePick(null)
    st.pickLine(file.path, line)
    // 블록 단위 선택 (codeBlocks.selectBlock): if · for 등은 블록 전체, 메서드 본문의 일반 문장은 그 줄만
    const fns = [...visibleFns, ...locals].map((s) => ({ start: s.start, end: s.end, top: isTopSymbol(s) }))
    const b = selectBlock(blocks, file.lines, line, fns)
    if (b) {
      const cur = useV2.getState().sel
      useV2.setState({ sel: { ...cur, ranges: [{ file: file.path, start: b.start, end: b.end }], label: `L${b.start}-${b.end} 블록` } })
    }
  }
  const onNodeClick = (id: string) => {
    const n = byId.get(id)
    if (!n || !file || !fn) return
    setFnPick({ file: file.path, id: fn.id })
    setNodePick({ key: fnKey, id })
    st.pick({ ranges: [{ file: file.path, start: n.start, end: n.end }], symbolId: fn.id, label: n.label })
  }
  // 흐름도의 빈 곳: 선택을 풀어 강조 없이 흐름 전체를 본다 (보던 함수는 그대로)
  const onPaneClick = () => {
    if (!file || !fn) return
    setFnPick({ file: file.path, id: fn.id })
    setNodePick(null)
    st.clearSel()
  }
  const chooseFn = (id: string) => {
    const f = byFnId.get(canon(id))
    if (!f || !file) return
    setSimStack([])
    setFnPick({ file: file.path, id: f.id })
    setNodePick(null)
    setSim(null)
    st.pick({ ranges: [{ file: file.path, start: f.start, end: f.end }], symbolId: f.id, label: f.name })
    useV2.setState({ reveal: { line: f.start, key: Date.now() } })
  }
  const ownerFn = fn && parentOf.has(fn.id) ? byFnId.get(parentOf.get(fn.id)!) ?? null : null
  // ③ 실행 순서 풀이 대상: 선택한 단계, 없으면 선택한 줄이 들어 있는 단계
  const orderNode = node ?? (selLine && flow
    ? flow.nodes.filter((n) => n.stmts.length && selLine >= n.start && selLine <= n.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] ?? null
    : null)
  // 선택한 단계(또는 줄)가 정의 · 호출하는 함수: 안쪽 함수 먼저, 그다음 이 파일 · 다른 파일의 함수
  const targetsOf = (n: SNode | null): CallTarget[] => (p && file && ff ? stepTargets(p, file, fn, n, ff) : [])
  const jumpTargets = targetsOf(orderNode)
  // ④ 따라가기 중 호출한 함수로 들어가기 · 돌아오기 (호출 스택)
  const enterCall = (s: CodeSymbol) => {
    if (!file || !fn || !path) return
    const at = byId.get(path[path.length - 1])
    setSimStack((t) => [...t, { file: file.path, id: fn.id, start: fn.start, end: fn.end, name: fnLabel(fn), key: fnKey, path, callLine: at?.start ?? fn.start }])
    setFnPick({ file: s.file, id: s.id })
    setNodePick(null)
    setSim({ key: `${s.file}#${s.id}`, path: ['n0'] })
    st.pick({ ranges: [{ file: s.file, start: s.start, end: s.end }], symbolId: s.id, label: s.name })
  }
  const leaveCall = () => {
    const f = simStack[simStack.length - 1]
    if (!f) return
    setSimStack((t) => t.slice(0, -1))
    setFnPick({ file: f.file, id: f.id })
    setNodePick(null)
    setSim({ key: f.key, path: f.path })
    st.pick({ ranges: [{ file: f.file, start: f.start, end: f.end }], symbolId: f.id, label: f.name })
    useV2.setState({ reveal: { line: f.callLine, key: Date.now() } })
  }
  // 함수 사이를 오간 기록: 「← 이전 함수로」
  const fnLabel = (s: CodeSymbol) => (isTopSymbol(s) ? s.name : fnTitle(s.name))
  const goFn = (s: CodeSymbol) => {
    setSimStack([])
    if (file && fn) setTrail((t) => [...t.slice(-19), { file: file.path, id: fn.id, start: fn.start, end: fn.end, name: fnLabel(fn) }])
    setFnPick({ file: s.file, id: s.id })
    setNodePick(null)
    setSim(null)
    st.pick({ ranges: [{ file: s.file, start: s.start, end: s.end }], symbolId: s.id, label: s.name })
  }
  const goBack = () => {
    const last = trail[trail.length - 1]
    if (!last) return
    setTrail((t) => t.slice(0, -1))
    setFnPick({ file: last.file, id: last.id })
    setNodePick(null)
    setSim(null)
    st.pick({ ranges: [{ file: last.file, start: last.start, end: last.end }], symbolId: last.id, label: last.name })
  }
  const goCallee = goFn
  // 이동 이력 ◀ ▶: 이동하기 전 화면으로 돌아가기 · 다시 앞으로
  const histGo = (dir: -1 | 1) => {
    setFnPick(null)
    setNodePick(null)
    setSimStack([])
    if (dir < 0) st.back()
    else st.forward()
  }
  const goLine = (line: number) => {
    if (!file) return
    setFnPick(null)
    setNodePick(null)
    st.open(file.path, line)
    st.pickLine(file.path, line)
  }
  const setPath = (next: string[] | null) => {
    if (!next) setSimStack([])
    setSim(next ? { key: fnKey, path: next } : null)
    const cur = next ? byId.get(next[next.length - 1]) : null
    if (cur) useV2.setState({ reveal: { line: cur.start, key: Date.now() } })
  }
  const onLayer = (l: LayerStep) => {
    setFnPick(null)
    setNodePick(null)
    st.pick({ ranges: l.ranges, symbolId: l.first, label: `${LAYER_INFO[l.layer].title} 계층` })
  }
  const toBiz = (featureId: string) => {
    if (!file || !fn) return
    st.setFeature(featureId)
    st.pick({ ranges: [{ file: file.path, start: fn.start, end: fn.end }], symbolId: fn.id, label: fn.name })
    st.carryNav() // 이 함수를 업무 학습에서 이어서 본다
    navigate('/v2/workspace')
  }

  return (
    <div className="app syntax-page">
      <Topbar tab="syntax" right={<>
        <Link className="btn small back-link" to="/v2/overview" aria-label="메인화면으로 이동" {...homeTip.handlers}><HomeIcon />메인화면</Link>
        {homeTip.tip}
        {mobile && <MobileExplorer files={p.files} active={filePath} highlight={fnFiles} hint="● 표시: 함수 · 메서드가 있는 파일" onOpen={openPath} />}
      </>}>
        {file && <span className="crumb-file">{file.name}</span>}
        {ownerFn && <><span>›</span><span>{isTopSymbol(ownerFn) ? ownerFn.name : fnTitle(ownerFn.name)}</span></>}
        {fn && <><span>›</span><b>{isTopSymbol(fn) ? fn.name : fnTitle(fn.name)}</b></>}
      </Topbar>

      {feature && (
        <LayerBar project={p} feature={feature} current={file?.layer} hint="누르면 이 단계의 코드와 함수 흐름으로 이동합니다" onPick={onLayer}>
          {p.features.length > 1 && (
            <select className="feature-select" value={feature.id} onChange={(e) => st.setFeature(e.target.value)} title="업무 기능">
              {p.features.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          )}
        </LayerBar>
      )}

      <div className="ws-row syn-row">
      {!explorerOpen && !mobile && <ExplorerRail />}
      <Split id="syn-body" className="syn-body" initial={showExp ? [230, 1000] : [1]} min={showExp ? [150, 560] : [560]}>
        {showExp && <Explorer files={p.files} active={filePath} highlight={fnFiles} hint="● 표시: 함수 · 메서드가 있는 파일" onOpen={openPath} />}

        <main className="syn-main">
          <Split id="syn-main" dir="column" className="syn-rows" initial={[62, 38]} min={[200, 150]}>
            <Split id="syn-top" className="syn-split" initial={[1.05, 1]} min={280}>
              <MaxPanel title="① 소스코드" className="panel col">
                <div className="panel-head"><NumIcon n={1} />소스코드 <span className="hint">라인을 누르면 흐름도 단계와 문법 설명 · 변수 이름을 누르면 정의와 사용 위치 (Ctrl+클릭: 정의로 이동)</span></div>
                <div className="navbar">
                  <button className="btn small ghost hist-btn" disabled={histIdx <= 0} onClick={() => histGo(-1)}
                    title={histIdx > 0 ? `뒤로: ${fileName(history[histIdx - 1].file)}:${history[histIdx - 1].line}` : '뒤로 (이동 이력 없음)'} aria-label="이전 위치로">◀</button>
                  <button className="btn small ghost hist-btn" disabled={histIdx >= history.length - 1} onClick={() => histGo(1)}
                    title={histIdx < history.length - 1 ? `앞으로: ${fileName(history[histIdx + 1].file)}:${history[histIdx + 1].line}` : '앞으로 (이동 이력 없음)'} aria-label="다음 위치로">▶</button>
                  <span className="path">{file?.path ?? '파일을 선택하세요'}</span>
                  {file && <button className="badge layer-go" {...layerTip.handlers} style={{ background: LAYER_INFO[file.layer].bg, color: LAYER_INFO[file.layer].color }} onClick={() => { if (bizFeatures[0]) toBiz((bizFeatures.find((x) => x.id === feature?.id) ?? bizFeatures[0]).id); else { st.carryNav(); navigate('/v2/workspace') } }} aria-label="업무 학습으로 이동">{LAYER_INFO[file.layer].title} <Arrow /></button>}
              {file && layerTip.tip}
                  {execNode && <span className="simulated">따라가기 {path!.length}단계</span>}
                </div>
                {ident.info && <IdentBar info={ident.info} onGo={ident.goDef} onClose={ident.clear} />}
                <div className="grow">
                  {file ? <CodeEditor path={`v2/${file.path}`} value={file.content} language={file.language} highlights={highlights} reveal={reveal} onLineClick={onLineClick} marks={ident.marks} onGoDef={ident.goDef} linkAt={ident.linkAt} />
                    : <div className="empty">왼쪽 탐색기에서 파일을 선택하세요.</div>}
                </div>
              </MaxPanel>

              <MaxPanel title="② 함수 흐름도" className="panel col fn-flow">
                <div className="panel-head"><NumIcon n={2} />함수 흐름도 <span className="hint">단계를 누르면 해당 코드가 강조됩니다</span></div>
                <div className="syn-fnbar">
                  {fnOptions.length > 0 ? (
                    <select value={fn?.id ?? ''} onChange={(e) => chooseFn(e.target.value)} title="이 파일의 함수 · 메서드">
                      {fnOptions.map(({ sym: s, depth }) => <option key={s.id} value={s.id}>{isTopSymbol(s) ? (file && isCssFile(file) ? `▤ ${s.name}` : `▤ ${s.name} (함수 밖에서 바로 실행)`) : isLocalSymbol(s) ? `${'\u00a0\u00a0'.repeat(depth)}↳ 안쪽 함수 · ${fnTitle(s.name)} — L${s.start}` : `${KIND_LABEL[s.kind] ?? s.kind} · ${s.name}() — L${s.start}`}</option>)}
                    </select>
                  ) : <span className="small muted">이 파일에는 함수 · 메서드가 없습니다</span>}
                  {trail.length > 0 && <button className="btn small" onClick={goBack} title="함수 흐름 보기로 들어오기 전의 함수로 돌아갑니다"><Arrow dir="left" />{trail[trail.length - 1].name}로</button>}
                  {ownerFn && <button className="btn small" onClick={() => goFn(ownerFn)} title="이 함수를 정의한 바깥 함수의 흐름도로 돌아갑니다"><Arrow dir="up" />{fnLabel(ownerFn)}로</button>}
                  {jumpTargets.slice(0, 4).map(({ sym: s, local }) => (
                    <button key={s.id} className="btn small primary" onClick={() => goFn(s)} title={local ? '선택한 단계가 정의하거나 호출하는 안쪽 함수의 본문 흐름도를 봅니다' : `선택한 단계에서 호출하는 함수의 흐름도를 봅니다 (${s.file}:${s.start})`}>
                      {local ? <><ArrowInto />{fnTitle(s.name)} 본문 흐름 보기</> : <><Arrow />{s.name}() 흐름 보기{s.file !== file?.path ? ` · ${fileName(s.file)}` : ''}</>}
                    </button>
                  ))}
                  {jumpTargets.length > 4 && <span className="small muted">외 {jumpTargets.length - 4}개 (③ 실행 순서 풀이에서)</span>}
                  <span style={{ flex: 1 }} />
                  
                </div>
                <div className="syn-fnbar">
                  {bizFeatures.slice(0, 2).map((f) => (
                    <button key={f.id} className="btn small" onClick={() => toBiz(f.id)} title="이 함수가 포함된 업무를 업무 학습 화면에서 봅니다">업무 「{f.name}」에서 보기 →</button>
                  ))}
                </div>
                <div className="grow">
                  {flow ? (
                    <FlowCanvas flowKey={fnKey} nodes={tipNodes} edges={flow.edges} activeIds={activeIds} execId={execNode?.id ?? null} onNodeClick={onNodeClick} onPaneClick={onPaneClick} />
                  ) : (
                    <div className="empty">함수가 있는 파일(탐색기의 ● 표시)을 열면 그 함수의 실행 구조(조건 · 반복 · 예외 · 반환)를 순서도로 보여줍니다.<br />이 파일은 코드 라인을 눌러 문법 설명을 볼 수 있습니다.</div>
                  )}
                </div>
              </MaxPanel>
            </Split>

            <Split id="syn-bottom" className="syn-bottom" initial={[1.2, 1]} min={280}>
              <MaxPanel title="③ 문법 및 코드 설명" className="panel col">
                <div className="panel-head">
                  <NumIcon n={3} />문법 설명 <span className="hint">이 파일의 문법 {usage.length ? `${usage.length}가지` : ''} · 선택한 코드에 쓰인 문법이 강조됩니다</span>
                </div>
                <div className="explain grow" style={{ overflow: 'auto' }}>
                  {orderNode && <OrderDetail node={orderNode} line={node ? null : selLine} calls={callsIn(orderNode)} onCallee={goCallee} />}
                  <Catalog key={filePath ?? ''} usage={usage} active={activeDocs} onLine={goLine} current={selLine} />
                </div>
              </MaxPanel>

              <MaxPanel title="④ 실행 순서 따라가기" className="panel col">
                <div className="panel-head"><NumIcon n={4} />실행 순서 따라가기 <span className="simulated">모의 실행</span></div>
                {flow ? <Walker flow={flow} byId={byId} path={path} onPath={setPath} onNode={onNodeClick} callees={targetsOf} onEnter={enterCall} stack={simStack.map((f) => f.name)} fnName={fn ? fnLabel(fn) : ''} onLeave={leaveCall} />
                  : <div className="empty">함수를 고르면 실행 순서를 단계별로 따라갈 수 있습니다.</div>}
              </MaxPanel>
            </Split>
          </Split>
        </main>
      </Split>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
function DocBlock({ doc, compact }: { doc: SyntaxDoc; compact?: boolean }) {
  const isLib = !!doc.lib
  return (
    <div className="syn-doc">
      <dl>
        {isLib && <><dt>출처</dt><dd>{doc.lib}{doc.imported?.length ? <span className="small muted"> · 가져온 이름: {doc.imported.join(', ')}</span> : null}</dd></>}
        <dt>{isLib ? '무엇인가' : '문법'}</dt><dd>{doc.desc}</dd>
        <dt>업무에서</dt><dd>{doc.role}</dd>
        {isLib && !!doc.used?.length && (
          <><dt>쓰인 메서드</dt><dd className="lib-used">{doc.used.map((m) => <span key={m.name}><code>{m.name}</code>{m.desc ? ` — ${m.desc}` : ''}</span>)}</dd></>
        )}
        {!compact && doc.caution && <><dt>실무 주의</dt><dd>{doc.caution}</dd></>}
        {!compact && doc.example && <><dt>예시</dt><dd><pre className="syn-code">{doc.example}</pre></dd></>}
        {isLib && doc.docs && <><dt>공식 문서</dt><dd><a href={doc.docs} target="_blank" rel="noreferrer">{doc.docs.replace(/^https?:\/\//, '').slice(0, 60)} ↗</a></dd></>}
      </dl>
    </div>
  )
}

function OrderDetail({ node, line, calls, onCallee }: { node: SNode; line: number | null; calls: CodeSymbol[]; onCallee: (c: CodeSymbol) => void }) {
  const names = new Set(calls.map((c) => c.name))
  const cond = ['if', 'for', 'foreach', 'while', 'do', 'switch'].includes(node.kind)
  // 줄을 선택했으면 그 줄의 문장만, 단계를 선택했으면 단계 안 문장 전부 (최대 4개)
  const stmts: SStmt[] = (line ? node.stmts.filter((x) => line >= x.s && line <= x.e) : node.stmts).slice(0, 4)
  if (!stmts.length) return null
  return (
    <div className="order-box">
      <div className="order-title">실행 순서 풀이 <span className="small muted">안쪽(인자)의 호출이 먼저 실행되고, 그 결과로 바깥 동작이 실행됩니다</span></div>
      {stmts.map((st, k) => {
        const steps = evalOrder(st.text, names)
        if (cond) steps.push({ text: node.kind === 'switch' ? '→ 계산한 값과 같은 case로 이동한다' : '→ 결과가 true면 TRUE 쪽, false면 FALSE 쪽으로 진행한다' })
        return (
          <div key={k} className="order-stmt">
            <code className="order-code">L{st.s} {st.text.replace(/\s+/g, ' ').slice(0, 110)}</code>
            <ol>
              {steps.map((x, i) => {
                const target = x.callee ? calls.find((c) => c.name === x.callee) : undefined
                return (
                  <li key={i} className={`${x.callee ? 'call' : ''} ${x.callback ? 'later' : ''} ${x.text.startsWith('→') ? 'result' : ''}`}>
                    <span>{x.text}</span>
                    {target && <button className="chip" onClick={() => onCallee(target)} title={`${target.file}:${target.start}`}>{fileName(target.file)} 열기 →</button>}
                  </li>
                )
              })}
            </ol>
          </div>
        )
      })}
    </div>
  )
}

function Catalog({ usage, active, onLine, current }: { usage: { doc: SyntaxDoc; lines: number[] }[]; active: string[]; onLine: (l: number) => void; current: number | null }) {
  // 처음엔 선택한 코드에 쓰인 문법만 펼친다. 이후 사용자가 누른 대로 열고 닫는다 (선택한 코드가 바뀌면 다시 처음 상태로)
  const sig = active.join('|')
  const [tog, setTog] = useState<{ sig: string; map: Record<string, boolean> }>({ sig: '', map: {} })
  const toggled = tog.sig === sig ? tog.map : {}
  const isOpen = (id: string) => toggled[id] ?? active.includes(id)
  const toggle = (id: string) => setTog({ sig, map: { ...toggled, [id]: !isOpen(id) } })
  // 코드 · 흐름도에서 선택이 바뀌었을 때만 강조된 항목으로 스크롤한다 (목록 안에서 누른 것은 스크롤하지 않음)
  const firstRef = useRef<HTMLDivElement | null>(null)
  const fromList = useRef(false)
  useEffect(() => {
    if (fromList.current) { fromList.current = false; return }
    if (sig) firstRef.current?.scrollIntoView({ block: 'nearest' })
  }, [sig])
  if (!usage.length) return <div className="empty">이 파일에서 설명할 문법 항목을 찾지 못했습니다. (지원: Java · JavaScript/TypeScript · HTML · JSP · XML · SQL · YAML · properties · JSON)</div>
  const groups = [...new Set(usage.map((u) => u.doc.group))]
  return (
    <div className="syn-cat">
      {groups.map((g) => (
        <div key={g}>
          <h4>{g}</h4>
          {usage.filter((u) => u.doc.group === g).map((u) => (
            <div key={u.doc.id} ref={u.doc.id === active[0] ? firstRef : undefined}
              className={`sc-item ${isOpen(u.doc.id) ? 'open' : ''} ${active.includes(u.doc.id) ? 'hit' : ''}`}>
              <button className="sc-name" onClick={() => toggle(u.doc.id)}>
                <span><Chevron open={isOpen(u.doc.id)} /> {u.doc.name}{active.includes(u.doc.id) && <span className="badge warn" style={{ marginLeft: 6 }}>선택한 코드</span>}</span>
                <span className="small muted">{u.lines.length}곳</span>
              </button>
              <div className="chips">
                {u.lines.slice(0, 24).map((l) => <button key={l} className={`chip ${current === l ? 'on' : ''}`} onClick={() => { fromList.current = true; onLine(l) }}>L{l}</button>)}
                {u.lines.length > 24 && <span className="small muted">외 {u.lines.length - 24}곳</span>}
              </div>
              {isOpen(u.doc.id) && <DocBlock doc={u.doc} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

interface SimFrame { file: string; id: string; start: number; end: number; name: string; key: string; path: string[]; callLine: number }

function Walker({ flow, byId, path, onPath, onNode, callees, onEnter, stack, fnName, onLeave }: {
  flow: SyntaxFlow; byId: Map<string, SNode>; path: string[] | null; onPath: (p: string[] | null) => void; onNode: (id: string) => void
  /** 단계가 호출하는 함수 */ callees: (n: SNode) => CallTarget[]; onEnter: (s: CodeSymbol) => void
  /** 들어오기 전 함수들(바깥부터) */ stack: string[]; fnName: string; onLeave: () => void
}) {
  const start = flow.nodes.find((n) => n.kind === 'start')
  if (!path) {
    return (
      <div className="sim walker">
        <div className="muted small">
          값을 계산하지 않고 <b>실행 순서</b>만 따라갑니다. 조건(◇)과 반복에서는 TRUE / FALSE를 직접 골라 어떤 경로로 실행되는지 확인하세요.
          코드의 현재 줄(초록)과 흐름도의 현재 단계가 함께 움직입니다.
        </div>
        <div><button className="btn small primary" onClick={() => start && onPath([start.id])}>▶ 따라가기 시작</button></div>
      </div>
    )
  }
  const cur = byId.get(path[path.length - 1])!
  const outs = flow.edges.filter((e) => e.source === cur.id)
  const loops = path.filter((id) => id === cur.id).length
  const isLoop = cur.type === 'LOOP'
  // 정의만 하는 상자의 안쪽 함수는 호출이 아니므로 들어가지 않는다
  const calls = cur.kind === 'define' ? [] : callees(cur)
  const caller = stack[stack.length - 1]
  return (
    <div className="sim walker">
      {stack.length > 0 && (
        <div className="walk-stack small">
          호출 스택: {stack.map((n, i) => <span key={i}>{n} › </span>)}<b>{fnName}</b>
          <span className="muted"> — 호출한 함수 안으로 들어와 따라가는 중</span>
        </div>
      )}
      <div className="note">
        <b>{path.length}단계 · L{cur.start}</b> — <span className="badge gray">{cur.type}</span> {cur.label}
        {isLoop && loops > 1 && <span className="small muted"> · {loops}번째 확인</span>}
      </div>
      <div className="walk-choices">
        {outs.length === 0 && <span className="badge ok">{cur.kind === 'end' ? '함수 실행 끝' : '이 단계에서 끝납니다'}</span>}
        {outs.length === 0 && caller && <button className="btn small primary" onClick={onLeave} title="이 함수를 호출한 단계로 돌아가 이어서 따라갑니다">↩ {caller}로 돌아가기</button>}
        {calls.slice(0, 3).map(({ sym, local }) => (
          <button key={sym.id} className="btn small walk-call" onClick={() => onEnter(sym)} title={`${sym.file}:${sym.start} — 호출된 함수의 첫 단계부터 따라갑니다. 끝나면 이 단계로 돌아옵니다`}>
            ↘ {local ? fnTitle(sym.name) : `${sym.name}()`} 안으로 들어가기
          </button>
        ))}
        {outs.length === 1 && <button className={`btn small ${calls.length ? '' : 'primary'}`} onClick={() => onPath([...path, outs[0].target])}>{calls.length ? '호출 결과만 받고 다음 ▶' : '다음 ▶'} {outs[0].label ? <span className="small">({outs[0].label})</span> : null}</button>}
        {outs.length > 1 && outs.map((e) => (
          <button key={e.id} className={`btn small walk-${e.kind}`} onClick={() => onPath([...path, e.target])}>
            {e.label ?? '→'} <span className="small muted">→ {byId.get(e.target)?.label}</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn small" disabled={path.length < 2} onClick={() => onPath(path.slice(0, -1))}>◀ 이전</button>
        <button className="btn small ghost" onClick={() => onPath(start ? [start.id] : null)}>↺ 처음부터</button>
        <button className="btn small ghost" onClick={() => onPath(null)}>그만하기</button>
      </div>
      <ol className="walk-path">
        {path.map((id, i) => {
          const n = byId.get(id)
          return n && (
            <li key={i} className={i === path.length - 1 ? 'cur' : ''} onClick={() => onNode(id)}>
              <span className="mono small">L{n.start}</span> {n.label}
            </li>
          )
        })}
      </ol>
      <div className="small muted">실제 값으로 실행하지 않는 학습용 모의 실행입니다.</div>
    </div>
  )
}

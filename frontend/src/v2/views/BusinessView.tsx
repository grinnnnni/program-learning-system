// 업무 흐름도 (업무 흐름 관점): 요청이 어떤 업무 규칙을 거쳐 결과에 도달하는가
// 단계가 실행하는 함수 · 호출하는 함수가 있으면 「↘ 함수() 흐름으로 들어가기」로 같은 자리에서 그 함수의 흐름도를 본다.
import { useMemo, useState } from 'react'
import { scenariosOf } from '../autoScenario.ts'
import FlowCanvas from '../../common/FlowCanvas.tsx'
import Arrow from '../../common/Arrow.tsx'
import { useV2, type Selection } from '../store.ts'
import { callsIn, fileFunctions, flowable, innermostFn, stepTargets, type CallTarget } from '../fnIndex.ts'
import { buildSyntaxFlow, fnTitle, isLocalSymbol } from '../syntaxFlow.ts'
import type { CodeSymbol, Project } from '../types.ts'
import { fileName, selOverlaps, type ViewProps } from './shared.ts'

export default function BusinessView({ project: p, feature: f, onPick, mode }: ViewProps) {
  const sel = useV2((s) => s.sel)
  const scenarioId = useV2((s) => s.scenarioId)
  const step = useV2((s) => s.step)
  const authored = p.flows[f.id]
  const auto = p.autoFlows[f.id]
  const hasBoth = authored && auto && !authored.generated
  const [useAuto, setUseAuto] = useState(false)
  const flow = hasBoth && useAuto ? auto : authored ?? auto
  // 들어간 함수들 (업무 기능이 바뀌면 처음으로).
  // saved[i]: i번째 함수로 들어가기 직전의 화면 상태 — 「뒤로」 · 경로를 누르면 그대로 되살린다
  const [drill, setDrill] = useState<{ fid: string; stack: CodeSymbol[]; node: string | null; saved: SavedView[] }>({ fid: '', stack: [], node: null, saved: [] })
  const stack = drill.fid === f.id ? drill.stack : []
  const saved = drill.fid === f.id ? drill.saved : []

  const active = useMemo(() => {
    if (sel.nodeId && flow.nodes.some((n) => n.id === sel.nodeId)) return new Set([sel.nodeId])
    if (!sel.ranges.length) return new Set<string>()
    return new Set(flow.nodes.filter((n) => n.ranges.some((r) => selOverlaps(sel, r))).map((n) => n.id))
  }, [sel, flow])

  const execNode = useMemo(() => {
    if (step === null || !scenarioId) return null
    const sc = scenariosOf(p, f).find((s) => s.id === scenarioId)
    const id = sc?.steps[step]?.nodeId
    return id && flow.nodes.some((n) => n.id === id) ? id : null
  }, [step, scenarioId, p, f, flow])

  const selectedNode = flow.nodes.find((n) => n.id === sel.nodeId) ?? (active.size === 1 ? flow.nodes.find((n) => active.has(n.id)) : undefined)
  const bizTargets = useMemo(() => (selectedNode ? bizStepTargets(p, selectedNode.ranges) : []), [p, selectedNode])

  const enter = (s: CodeSymbol) => {
    const st = useV2.getState()
    const here: SavedView = { sel: st.sel, openFile: st.openFile, line: st.reveal?.line ?? st.sel.line?.line ?? 1, node: stack.length ? drill.node : null }
    setDrill({ fid: f.id, stack: [...stack, s], node: null, saved: [...saved, here] })
    onPick({ ranges: [{ file: s.file, start: s.start, end: s.end }], symbolId: s.id, label: s.name })
  }
  const goTo = (depth: number) => {
    if (depth >= stack.length) return
    const back = saved[depth]
    setDrill({ fid: f.id, stack: stack.slice(0, depth), node: back?.node ?? null, saved: saved.slice(0, depth) })
    // 들어가기 전에 보던 그대로: 선택한 단계 · 열린 파일 · 코드 위치
    if (back) useV2.setState({ sel: back.sel, openFile: back.openFile, reveal: back.openFile ? { line: back.line, key: Date.now() } : null })
  }

  const cur = stack[stack.length - 1]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: mode === 'full' ? 520 : 0 }}>
      {cur ? (
        <FnDrill project={p} fn={cur} stack={stack} nodeId={drill.node} onNode={(id) => setDrill({ fid: f.id, stack, node: id, saved })}
          onEnter={enter} onGoTo={goTo} onPick={onPick} syntaxLink={mode !== 'full'} />
      ) : (
        <>
          <div className="seq-legend">
            {flow.generated
              ? <span className="badge warn">자동 추정 초안 · 검토 필요</span>
              : <span className="badge ok">학습용으로 작성된 업무 흐름</span>}
            {hasBoth && (
              <span className="chips">
                <button className={`subtab ${!useAuto ? 'active' : ''}`} onClick={() => setUseAuto(false)}>작성된 흐름</button>
                <button className={`subtab ${useAuto ? 'active' : ''}`} onClick={() => setUseAuto(true)}>코드에서 자동 추정</button>
              </span>
            )}
            <span>노드를 누르면 연결된 코드(여러 파일)가 강조되고, 그 단계의 함수 흐름으로 들어갈 수 있습니다.</span>
          </div>
          {bizTargets.length > 0 && <EnterBar targets={bizTargets} onEnter={enter} />}
          <div className="grow">
            <FlowCanvas
              flowKey={`${f.id}-${useAuto}-${mode}`}
              nodes={flow.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, sub: n.ranges.length ? [...new Set(n.ranges.map((r) => fileName(r.file)))].slice(0, 2).join(', ') + (new Set(n.ranges.map((r) => r.file)).size > 2 ? ' …' : '') : undefined }))}
              edges={flow.edges}
              activeIds={active}
              execId={execNode}
              onNodeClick={(id) => {
                const n = flow.nodes.find((x) => x.id === id)!
                onPick({ ranges: n.ranges, nodeId: n.id, label: n.label })
              }}
              onPaneClick={() => useV2.getState().clearSel()}
            />
          </div>
          {selectedNode && (selectedNode.rule || selectedNode.description) && (
            <div className="note" style={{ margin: 8 }}>
              <b>{selectedNode.label}</b> — {selectedNode.rule ?? selectedNode.description}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** 업무 단계의 코드 범위가 들어 있는 함수 + 그 범위에서 호출하는 함수 */
function bizStepTargets(p: Project, ranges: { file: string; start: number; end: number }[]): CallTarget[] {
  const out: CallTarget[] = []
  const seen = new Set<string>()
  const add = (s: CodeSymbol | null | undefined) => { if (s && flowable(s) && !seen.has(s.id)) { seen.add(s.id); out.push({ sym: s, local: isLocalSymbol(s) }) } }
  for (const r of ranges) {
    const file = p.files.find((x) => x.path === r.file)
    if (!file) continue
    const ff = fileFunctions(p, file)
    const own = innermostFn(ff, r.start)
    add(own)
    const text = file.lines.slice(r.start - 1, r.end).join('\n')
    for (const c of callsIn(p, file, r, text, own?.id)) add(c.file === file.path ? ff.byId.get(ff.canon(c.id)) ?? c : c)
  }
  return out
}

const fnLabel = (s: CodeSymbol) => (isLocalSymbol(s) ? fnTitle(s.name) : `${s.name}()`)

function EnterBar({ targets, onEnter }: { targets: CallTarget[]; onEnter: (s: CodeSymbol) => void }) {
  return (
    <div className="enter-bar">
      {targets.slice(0, 5).map(({ sym }) => (
        <button key={sym.id} className="btn small primary" onClick={() => onEnter(sym)} title={fileName(sym.file)}>
          ↘ {fnLabel(sym)} 흐름으로 들어가기
        </button>
      ))}
      {targets.length > 5 && <span className="small muted">외 {targets.length - 5}개</span>}
    </div>
  )
}

/** 업무 흐름에서 들어간 함수의 흐름도 */
/** 함수로 들어가기 직전의 화면 상태 */
interface SavedView { sel: Selection; openFile: string | null; line: number; node: string | null }

function FnDrill({ project: p, fn, stack, nodeId, onNode, onEnter, onGoTo, onPick, syntaxLink }: {
  project: Project; fn: CodeSymbol; stack: CodeSymbol[]; nodeId: string | null
  onNode: (id: string | null) => void; onEnter: (s: CodeSymbol) => void; onGoTo: (depth: number) => void; onPick: ViewProps['onPick']
  /** 메인화면(full)에서는 다른 화면으로 가는 버튼을 숨긴다 */ syntaxLink: boolean
}) {
  const file = p.files.find((x) => x.path === fn.file)
  const ff = useMemo(() => (file ? fileFunctions(p, file) : null), [p, file])
  const flow = useMemo(() => (file && ff ? buildSyntaxFlow(file, fn, ff.rawLocals) : null), [file, ff, fn])
  const node = flow?.nodes.find((n) => n.id === nodeId) ?? null
  const targets = file && ff && node && node.kind !== 'define' ? stepTargets(p, file, fn, node, ff) : []
  return (
    <>
      <div className="seq-legend drill-crumbs">
        <button className="btn small" onClick={() => onGoTo(stack.length - 1)} title="한 단계 바깥으로"><Arrow dir="left" />뒤로</button>
        <button className="linkish" onClick={() => onGoTo(0)}>업무 흐름</button>
        {stack.map((s, i) => (
          <span key={i}> › {i === stack.length - 1 ? <b>{fnLabel(s)}</b> : <button className="linkish" onClick={() => onGoTo(i + 1)}>{fnLabel(s)}</button>}</span>
        ))}
        <span className="small muted">· {fileName(fn.file)} L{fn.start}</span>
        <span style={{ flex: 1 }} />
        {syntaxLink && <button className="btn small" onClick={() => onPick({ ranges: [{ file: fn.file, start: fn.start, end: fn.end }], symbolId: fn.id, label: fn.name, toSyntax: true })} title="문법 학습 화면에서 이 함수의 흐름 · 문법 설명 · 실행 순서 따라가기를 봅니다">문법 학습에서 자세히 →</button>}
      </div>
      {targets.length > 0 ? <EnterBar targets={targets} onEnter={onEnter} /> : <div className="enter-bar small muted">단계를 누르면 코드가 강조되고, 그 단계에서 호출하는 함수가 있으면 더 들어갈 수 있습니다.</div>}
      <div className="grow">
        {flow ? (
          <FlowCanvas flowKey={`drill-${fn.id}`} nodes={flow.nodes} edges={flow.edges} activeIds={new Set(nodeId ? [nodeId] : [])}
            onNodeClick={(id) => {
              const n = flow.nodes.find((x) => x.id === id)
              if (!n) return
              onNode(id)
              onPick({ ranges: [{ file: fn.file, start: n.start, end: n.end }], symbolId: fn.id, label: n.label })
            }}
            onPaneClick={() => { onNode(null); useV2.getState().clearSel() }} />
        ) : <div className="empty">이 함수의 코드를 찾을 수 없습니다.</div>}
      </div>
    </>
  )
}

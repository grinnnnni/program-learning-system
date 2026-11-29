// 업무 흐름도 (업무 흐름 관점): 요청이 어떤 업무 규칙을 거쳐 결과에 도달하는가
import { useMemo, useState } from 'react'
import { scenariosOf } from '../autoScenario.ts'
import FlowCanvas from '../../common/FlowCanvas.tsx'
import { useV2 } from '../store.ts'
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: mode === 'full' ? 520 : 0 }}>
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
        <span>노드를 누르면 연결된 코드(여러 파일)가 강조됩니다.</span>
      </div>
      <div className="grow">
        <FlowCanvas
          flowKey={`${f.id}-${useAuto}-${mode}`}
          nodes={flow.nodes.map((n) => ({ id: n.id, type: n.type, label: n.label, sub: n.ranges.length ? [...new Set(n.ranges.map((r) => fileName(r.file)))].slice(0, 2).join(', ') + (new Set(n.ranges.map((r) => r.file)).size > 2 ? ' …' : '') : undefined }))}
          edges={flow.edges}
          activeIds={active}
          execId={execNode}
          dimOthers={mode === 'panel'}
          onNodeClick={(id) => {
            const n = flow.nodes.find((x) => x.id === id)!
            onPick({ ranges: n.ranges, nodeId: n.id, label: n.label })
          }}
        />
      </div>
      {selectedNode && (selectedNode.rule || selectedNode.description) && (
        <div className="note" style={{ margin: 8 }}>
          <b>{selectedNode.label}</b> — {selectedNode.rule ?? selectedNode.description}
        </div>
      )}
    </div>
  )
}

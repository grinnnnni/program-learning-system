// 프로젝트 전체 구조도 (구조적 관계 관점): 파일 간 구조적 의존(주입 · 구현 · 사용 · 매핑 · 요청 URL)
// 호출 순서(실행 흐름)는 넣지 않는다.
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import FitOnMaximize from '../../common/FitOnMaximize.tsx'

const FIT_OPTIONS = { padding: 0.15 }
import { useMemo, useState } from 'react'
import { useV2 } from '../store.ts'
import { LAYER_INFO, LAYER_ORDER, type Layer, type SourceFile } from '../types.ts'
import { fileName, type ViewProps } from './shared.ts'

type FEdgeType = 'INJECTS' | 'IMPLEMENTS' | 'EXTENDS' | 'USES' | 'MAPS' | 'REQUESTS' | 'TABLE' | 'IMPORTS' | 'RENDERS'
// 앞에 있을수록 우선 표시 (두 파일 사이에 관계가 여러 개일 때)
const EDGE_STYLE: Record<FEdgeType, { color: string; dash?: string; label: string }> = {
  INJECTS: { color: '#facc15', dash: '6 4', label: '주입(DI)' },
  IMPLEMENTS: { color: '#4ade80', dash: '2 4', label: '구현' },
  EXTENDS: { color: '#4ade80', dash: '2 4', label: '상속' },
  MAPS: { color: '#c084fc', dash: '6 4', label: 'SQL 매핑' },
  REQUESTS: { color: '#60a5fa', label: 'HTTP 요청 URL' },
  RENDERS: { color: '#22d3ee', label: '렌더링(JSX)' },
  TABLE: { color: '#fb923c', label: '테이블' },
  USES: { color: '#94a3b8', label: '사용' },
  IMPORTS: { color: '#64748b', dash: '2 3', label: 'import' },
}
const PRIORITY = Object.keys(EDGE_STYLE) as FEdgeType[]
const ROW_MAX = 8 // 한 계층 줄에 놓는 최대 파일 수 (넘으면 아래 줄로)
const BIG_PROJECT = 120

type GData = { f: SourceFile; state: string }
function GNode({ data }: NodeProps<Node<GData>>) {
  const info = LAYER_INFO[data.f.layer]
  return (
    <div className={`gnode ${data.state}`} style={{ borderColor: info.dark, background: '#1a2030' }}>
      <Handle type="target" position={Position.Top} />
      <div className="gk" style={{ color: info.dark }}>{info.title.toUpperCase()}</div>
      <div>{data.f.name}</div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  )
}
const nodeTypes = { g: GNode }

interface FEdge { from: string; to: string; types: Set<FEdgeType> }

export default function ProjectGraphView({ project: p, feature: f, onPick, mode }: ViewProps) {
  const sel = useV2((s) => s.sel)
  const openFile = useV2((s) => s.openFile)
  const [picked, setPicked] = useState<string | null>(null)
  const [focus, setFocus] = useState(true)
  const [depth, setDepth] = useState(1)
  // 큰 프로젝트는 처음에 현재 업무 파일만 보여준다
  const [onlyFeature, setOnlyFeature] = useState(p.files.length > BIG_PROJECT && f.chain.length > 0)
  const byId = useMemo(() => new Map(p.symbols.map((s) => [s.id, s])), [p])

  const fedges = useMemo(() => {
    const m = new Map<string, FEdge>()
    const add = (a: string, b: string, t: FEdgeType) => {
      if (!a || !b || a === b) return
      const k = `${a}|${b}`
      if (!m.has(k)) m.set(k, { from: a, to: b, types: new Set() })
      m.get(k)!.types.add(t)
    }
    const fileOf = (id: string) => byId.get(id)?.file ?? (id.startsWith('file:') ? id.slice(5) : '')
    for (const d of p.deps) {
      const to = d.to.startsWith('bean:') ? p.beans.find((b) => b.id === d.to)?.registeredAt?.file ?? '' : fileOf(d.to)
      add(d.from.startsWith('file:') ? d.from.slice(5) : fileOf(d.from), to, d.type as FEdgeType)
    }
    for (const c of p.calls) {
      const from = byId.get(c.from)
      const to = byId.get(c.to)
      if (from?.kind === 'sql' && to?.kind === 'table' && to.file) add(from.file, to.file, 'TABLE')
    }
    return [...m.values()]
  }, [p, byId])

  const featureFiles = useMemo(() => new Set(f.chain.map((id) => byId.get(id)?.file).filter(Boolean) as string[]), [f, byId])
  const files = onlyFeature ? p.files.filter((x) => featureFiles.has(x.path)) : p.files
  const current = picked ?? (mode === 'panel' ? openFile : null) ?? (sel.ranges[0]?.file || null)

  const neighborhood = useMemo(() => {
    if (!current || !focus) return null
    const seen = new Set([current])
    let frontier = [current]
    for (let d = 0; d < depth; d++) {
      const next: string[] = []
      for (const x of frontier) {
        for (const e of fedges) {
          if (e.from === x && !seen.has(e.to)) { seen.add(e.to); next.push(e.to) }
          if (e.to === x && !seen.has(e.from)) { seen.add(e.from); next.push(e.from) }
        }
      }
      frontier = next
    }
    return seen
  }, [current, focus, depth, fedges])

  const { nodes, edges } = useMemo(() => {
    const rows = new Map<Layer, SourceFile[]>()
    files.forEach((x) => { if (!rows.has(x.layer)) rows.set(x.layer, []); rows.get(x.layer)!.push(x) })
    const order = LAYER_ORDER.filter((l) => rows.has(l))
    const nodes: Node<GData>[] = []
    let y = 0
    order.forEach((l) => {
      const all = rows.get(l)!
      for (let k = 0; k < all.length; k += ROW_MAX) {
        const row = all.slice(k, k + ROW_MAX)
        row.forEach((x, i) => {
          const state = x.path === current ? 'sel' : neighborhood && !neighborhood.has(x.path) ? 'dim' : ''
          nodes.push({ id: x.path, type: 'g', position: { x: (i - (row.length - 1) / 2) * 250 + (k / ROW_MAX % 2) * 60, y }, data: { f: x, state } })
        })
        y += 90
      }
      y += 40
    })
    const ids = new Set(files.map((x) => x.path))
    const edges: Edge[] = fedges.filter((e) => ids.has(e.from) && ids.has(e.to)).map((e) => {
      const t = PRIORITY.find((x) => e.types.has(x)) ?? [...e.types][0]
      const st = EDGE_STYLE[t]
      const on = !neighborhood || (neighborhood.has(e.from) && neighborhood.has(e.to))
      const direct = !!current && (e.from === current || e.to === current)
      return {
        id: `${e.from}|${e.to}`, source: e.from, target: e.to, type: 'default',
        style: { stroke: st.color, strokeDasharray: st.dash, strokeWidth: direct ? 3.2 : 1.6, opacity: direct ? 1 : on ? (current ? 0.45 : 0.95) : 0.1 },
        zIndex: direct ? 1 : 0,
        markerEnd: { type: MarkerType.ArrowClosed, color: st.color },
        animated: direct,
      }
    })
    return { nodes, edges }
  }, [files, fedges, current, neighborhood])

  const cur = p.files.find((x) => x.path === current)
  const outs = fedges.filter((e) => e.from === current)
  const ins = fedges.filter((e) => e.to === current)
  const symCount = cur ? p.symbols.filter((s) => s.file === cur.path && s.kind !== 'file').length : 0

  const openCode = (path: string) => {
    const x = p.files.find((y) => y.path === path)
    if (x) onPick({ ranges: [{ file: path, start: 1, end: 1 }], symbolId: `file:${path}`, label: x.name, focus: { file: path, start: 1, end: 1 } })
  }

  return (
    <div className="pg-wrap" style={mode === 'panel' ? { gridTemplateColumns: '1fr' } : { minHeight: 560 }}>
      <div className="pg-canvas">
        <div className="pg-toolbar">
          <div className="tb">Depth {[1, 2, 3].map((d) => <button key={d} className={depth === d ? 'on' : ''} onClick={() => setDepth(d)}>{d}</button>)}</div>
          <div className="tb"><button className={focus ? 'on' : ''} onClick={() => setFocus(!focus)}>Focus {focus ? 'ON' : 'OFF'}</button></div>
          {f.chain.length > 0 && <div className="tb"><button className={onlyFeature ? 'on' : ''} onClick={() => setOnlyFeature(!onlyFeature)}>Only: {f.name}</button></div>}
          <div className="tb">파일 {files.length}개</div>
          {current && <div className="tb">● {fileName(current)} <button onClick={() => setPicked(null)}>✕</button></div>}
        </div>
        <ReactFlow key={`${onlyFeature}-${mode}`} nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.15 }} minZoom={0.2}
          nodesDraggable={false} nodesConnectable={false}
          onNodeClick={(_, n) => { if (mode === 'panel') openCode(n.id); else setPicked(n.id) }}
          onNodeDoubleClick={(_, n) => openCode(n.id)}>
          <Background gap={22} color="#232a3b" />
          <Controls showInteractive={false} />
          <FitOnMaximize options={FIT_OPTIONS} />
        </ReactFlow>
        <div className="pg-legend">
          {(Object.keys(EDGE_STYLE) as FEdgeType[]).map((t) => (
            <span key={t}><i style={{ borderColor: EDGE_STYLE[t].color, borderTopStyle: EDGE_STYLE[t].dash ? 'dashed' : 'solid' }} />{EDGE_STYLE[t].label}</span>
          ))}
        </div>
      </div>
      {mode === 'full' && (
        <aside className="pg-detail">
          {cur ? (
            <>
              <section>
                <h5>Details</h5>
                <div style={{ fontFamily: 'var(--mono)', fontSize: 12, wordBreak: 'break-all' }}>{cur.path}</div>
                <div style={{ marginTop: 6, display: 'flex', gap: 6, alignItems: 'center' }}>
                  <span className="badge" style={{ background: LAYER_INFO[cur.layer].bg, color: LAYER_INFO[cur.layer].color }}>{LAYER_INFO[cur.layer].title}</span>
                  <span className="small muted">{LAYER_INFO[cur.layer].desc}</span>
                </div>
              </section>
              <section className="stat-grid">
                <div className="stat"><b>{cur.lines.length}</b><span>Lines</span></div>
                <div className="stat"><b>{symCount}</b><span>Symbols</span></div>
                <div className="stat"><b>{outs.length}</b><span>Depends on</span></div>
                <div className="stat"><b>{ins.length}</b><span>Used by</span></div>
              </section>
              <section>
                <h5>Dependencies (이 파일이 의존하는 파일)</h5>
                {outs.length ? outs.map((e) => <button key={e.to} className="rel" onClick={() => setPicked(e.to)}><span className="rt">{[...e.types].map((t) => EDGE_STYLE[t].label).join(', ')}</span>{fileName(e.to)}</button>) : <div className="small muted">없음</div>}
              </section>
              <section>
                <h5>Used by (이 파일에 의존하는 파일)</h5>
                {ins.length ? ins.map((e) => <button key={e.from} className="rel" onClick={() => setPicked(e.from)}><span className="rt">{[...e.types].map((t) => EDGE_STYLE[t].label).join(', ')}</span>{fileName(e.from)}</button>) : <div className="small muted">없음</div>}
              </section>
              <section>
                <h5 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>Preview <button className="btn small primary" onClick={() => openCode(cur.path)}>코드에서 열기 →</button></h5>
                <pre>{cur.lines.slice(0, 18).map((l, i) => `${String(i + 1).padStart(2)}  ${l}`).join('\n')}</pre>
              </section>
            </>
          ) : (
            <section>
              <h5>프로젝트 전체 구조도</h5>
              <div className="small" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div>프로젝트의 모든 파일을 계층별로 배치하고, 파일 사이의 <b>구조적 의존</b>(주입, 구현, 사용, SQL 매핑, 요청 URL)을 선으로 표시합니다.</div>
                <div>파일을 클릭하면 상세 정보가, <b>더블클릭</b>하면 코드가 열립니다. Focus/Depth로 선택한 파일 주변만 볼 수 있습니다.</div>
                <div className="muted">파일 {p.files.length}개 · 관계 {fedges.length}개</div>
              </div>
            </section>
          )}
        </aside>
      )}
    </div>
  )
}

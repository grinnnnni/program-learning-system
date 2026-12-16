import {
  Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, useNodesInitialized, useReactFlow,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import FitOnMaximize from './FitOnMaximize.tsx'

const FIT_OPTIONS = { padding: 0.15, maxZoom: 1.1 }
import { useEffect, useMemo, useRef, type RefObject } from 'react'

/** 포커싱할 때의 확대 비율 */
const FOCUS_ZOOM = 1.3

/** 선택한 상자로 화면을 옮기고 확대한다 (상자를 가운데에, 최소 FOCUS_ZOOM 크기로). */
function FocusOn({ targetKey, box }: { targetKey: string; box: RefObject<HTMLDivElement | null> }) {
  const rf = useReactFlow()
  const ready = useNodesInitialized()
  useEffect(() => {
    if (!ready || !targetKey) return
    const ids = targetKey.split('|')
    // 처음 그릴 때의 fitView가 끝난 뒤에 옮긴다
    const id = requestAnimationFrame(() => {
      // 선택한 상자를 크게: 최소 FOCUS_ZOOM까지 확대 (사용자가 더 크게 보고 있었으면 그대로)
      const zoom = Math.max(rf.getZoom(), FOCUS_ZOOM)
      if (ids.length > 1) {
        // 여러 상자: 모두 화면에 들어오게, 들어가는 한 최대 zoom까지 확대
        void rf.fitView({ nodes: ids.map((x) => ({ id: x })), padding: 0.25, maxZoom: zoom, duration: 350 })
        return
      }
      const n = rf.getInternalNode(ids[0])
      if (!n) return
      const w = n.measured.width ?? 0
      const h = n.measured.height ?? 0
      const { x, y } = n.internals.positionAbsolute
      // 패널이 좁으면 상자가 화면 안에 다 들어오는 크기까지만 확대
      const vw = box.current?.clientWidth ?? 0
      const vh = box.current?.clientHeight ?? 0
      const fit = w && h && vw && vh ? Math.min((vw * 0.8) / w, (vh * 0.8) / h) : zoom
      void rf.setCenter(x + w / 2, y + h / 2, { zoom: Math.max(Math.min(zoom, fit), 0.3), duration: 350 })
    })
    return () => cancelAnimationFrame(id)
  }, [targetKey, ready, rf, box])
  return null
}
import { layeredLayout } from './layout.ts'

/** v1(이전판)과 v2(개정판) 업무 흐름도 노드 유형을 모두 지원한다 */
export interface FlowTipLine { tag?: string; text: string; kind?: 'meaning' | 'call' | 'note' }
/** tip: 상자에 마우스를 올렸을 때 보이는 말풍선 (상자 안에는 넣지 않는다) */
export interface FlowNodeSpec { id: string; type: string; label: string; sub?: string; x?: number; y?: number; tip?: { title?: string; lines: FlowTipLine[] } }
export interface FlowEdgeSpec { id: string; source: string; target: string; label?: string; kind?: 'normal' | 'true' | 'false' | 'error' | 'loop' }

const TYPE_STYLE: Record<string, { bg: string; border: string; color: string; name: string; shape?: 'round' | 'diamond' }> = {
  START: { bg: '#1f2430', border: '#1f2430', color: '#fff', name: '시작', shape: 'round' },
  END: { bg: '#1f2430', border: '#1f2430', color: '#fff', name: '종료', shape: 'round' },
  PROCESS: { bg: '#e8f0fe', border: '#3b6fd8', color: '#1e3a8a', name: '처리' },
  ACTION: { bg: '#e8f0fe', border: '#3b6fd8', color: '#1e3a8a', name: '업무 처리' },
  CONDITION: { bg: '#fff7e0', border: '#d4a000', color: '#713f12', name: '조건 판단', shape: 'diamond' },
  INPUT: { bg: '#e7f6ec', border: '#22a05a', color: '#14532d', name: '입력' },
  OUTPUT: { bg: '#e7f6ec', border: '#22a05a', color: '#14532d', name: '결과 응답' },
  RETURN: { bg: '#e7f6ec', border: '#22a05a', color: '#14532d', name: '값 반환' },
  PRINT: { bg: '#e7f6ec', border: '#22a05a', color: '#14532d', name: '출력' },
  DATABASE: { bg: '#f3e8fd', border: '#9b4fd6', color: '#581c87', name: '데이터' },
  DB_SELECT: { bg: '#f3e8fd', border: '#9b4fd6', color: '#581c87', name: '데이터 조회' },
  DB_INSERT: { bg: '#f3e8fd', border: '#9b4fd6', color: '#581c87', name: '데이터 등록' },
  DB_UPDATE: { bg: '#f3e8fd', border: '#9b4fd6', color: '#581c87', name: '데이터 수정' },
  DB_DELETE: { bg: '#f3e8fd', border: '#9b4fd6', color: '#581c87', name: '데이터 삭제' },
  LOOP: { bg: '#fff1e6', border: '#ea7a1a', color: '#7c2d12', name: '반복', shape: 'diamond' },
  TRY: { bg: '#fef3f2', border: '#e08a8a', color: '#7f1d1d', name: '예외 감시' },
  FUNCTION: { bg: '#e0f5f5', border: '#0f9a9a', color: '#134e4a', name: '함수 호출' },
  EXCEPTION: { bg: '#fdecec', border: '#d64545', color: '#7f1d1d', name: '예외 처리' },
  ERROR: { bg: '#fdecec', border: '#d64545', color: '#7f1d1d', name: '오류/거절' },
}

type BizData = { spec: FlowNodeSpec; state: 'active' | 'exec' | 'dim' | 'none' }

function BizNode({ data }: NodeProps<Node<BizData>>) {
  const st = TYPE_STYLE[data.spec.type] ?? TYPE_STYLE.PROCESS
  const cls = ['fnode', st.shape ?? '', data.state !== 'none' ? data.state : ''].join(' ')
  return (
    <div className={cls} style={{ background: st.bg, borderColor: st.border, color: st.color }}>
      <Handle id="in" type="target" position={Position.Top} />
      {/* 되돌아가는 선 · 여러 단을 건너뛰는 선은 상자 옆으로 돌아가게 한다 */}
      <Handle id="r-in" type="target" position={Position.Right} />
      <Handle id="r-out" type="source" position={Position.Right} />
      <Handle id="l-in" type="target" position={Position.Left} />
      <Handle id="l-out" type="source" position={Position.Left} />
      <div className="ftype">{data.spec.type} · {st.name}</div>
      {/* 넘쳐서 …로 줄어든 글자는 마우스를 올리면 전체를 보여준다 (말풍선이 있는 상자는 말풍선으로) */}
      <div className="flabel" title={data.spec.tip?.lines.length ? undefined : data.spec.label}>{data.spec.label}</div>
      {data.spec.sub && <div className="fsub" style={{ color: st.color, opacity: 0.75 }} title={data.spec.tip?.lines.length ? undefined : data.spec.sub}>{data.spec.sub}</div>}
      {data.spec.tip && data.spec.tip.lines.length > 0 && (
        <div className="ftip" role="tooltip">
          {data.spec.tip.title && <div className="ftip-title">{data.spec.tip.title}</div>}
          {data.spec.tip.lines.map((l, i) => (
            <div key={i} className={`ftip-line k-${l.kind ?? 'meaning'}`}>
              {l.tag && <span className="ftip-tag">{l.tag}</span>}<span>{l.text}</span>
            </div>
          ))}
        </div>
      )}
      <Handle id="out" type="source" position={Position.Bottom} />
    </div>
  )
}

const nodeTypes = { biz: BizNode }

// 작은 지도의 상자 색: 작게 줄어도 잘 보이게 진한 색 (종류별 테두리 색).
// 선택이 있으면 큰 흐름도처럼 선택한 상자(주황) · 실행 중인 상자(초록)만 진하게, 나머지는 회색
const miniColor = (n: Node<BizData>) => n.data.state === 'exec' ? '#16a34a' : n.data.state === 'active' ? '#ff5a00' : n.data.state === 'dim' ? '#e5e7eb' : (TYPE_STYLE[n.data.spec.type] ?? TYPE_STYLE.PROCESS).border
const miniStroke = (n: Node<BizData>) => n.data.state === 'exec' ? '#14532d' : n.data.state === 'active' ? '#7c2d12' : n.data.state === 'dim' ? '#9ca3af' : (TYPE_STYLE[n.data.spec.type] ?? TYPE_STYLE.PROCESS).color

const EDGE_COLOR = { normal: '#8a93a3', true: '#16a34a', false: '#dc2626', error: '#dc2626', loop: '#6b7280' }

interface Props {
  nodes: FlowNodeSpec[]
  edges: FlowEdgeSpec[]
  activeIds?: Set<string>
  execId?: string | null
  dimOthers?: boolean
  onNodeClick?: (id: string) => void
  /** 상자가 없는 빈 곳을 눌렀을 때 (흐름 전체 선택) */
  onPaneClick?: () => void
  flowKey: string
  /** 선택한 상자(실행 중 상자 우선)가 바뀌면 그 상자로 화면을 옮긴다 */
  focusActive?: boolean
  /** 오른쪽 아래에 작은 지도(전체 흐름 · 지금 보이는 영역)를 보여준다 */
  minimap?: boolean
}

export default function FlowCanvas({ nodes, edges, activeIds, execId, dimOthers, onNodeClick, onPaneClick, flowKey, focusActive, minimap }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const ids = new Set(nodes.map((n) => n.id))
  const focusKey = !focusActive ? '' : execId ? execId : [...(activeIds ?? [])].filter((x) => ids.has(x)).sort().join('|')
  const positions = useMemo(() => {
    if (nodes.every((n) => n.x !== undefined && n.y !== undefined)) {
      return Object.fromEntries(nodes.map((n) => [n.id, { x: n.x!, y: n.y! }]))
    }
    return layeredLayout(nodes.map((n) => n.id), edges, { xGap: 290, yGap: 150 })
  }, [nodes, edges])

  // 강조 대상: 선택한 단계(주황) + 실행 중 단계(초록, 우선). 강조가 있으면 나머지는 흐리게
  const hl = useMemo(() => {
    const s = new Set(activeIds ?? [])
    if (execId) s.add(execId)
    return s
  }, [activeIds, execId])
  const dim = dimOthers !== false && hl.size > 0

  const rfNodes: Node<BizData>[] = useMemo(() => nodes.map((n) => {
    let state: BizData['state'] = 'none'
    if (execId === n.id) state = 'exec'
    else if (activeIds?.has(n.id)) state = 'active'
    else if (dim) state = 'dim'
    return { id: n.id, type: 'biz', position: positions[n.id], data: { spec: n, state } }
  }), [nodes, positions, activeIds, execId, dim])

  // 선 경로: 위로 되돌아가는 선, 사이에 다른 상자가 있는 긴 선은 상자 옆(바깥쪽)으로 돌린다
  const sides = useMemo(() => {
    const ys = [...new Set(Object.values(positions).map((q) => q.y))].sort((a, b) => a - b)
    const gaps = ys.slice(1).map((y, i) => y - ys[i]).filter((d) => d > 0)
    const rowGap = gaps.length ? Math.min(...gaps) : 100
    const xs = Object.values(positions).map((q) => q.x)
    const centerX = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0
    // 같은 목적지로 가는 옆길 선은 한 줄로 모은다 (선마다 간격을 벌리면 굵은 다발이 생긴다)
    const lane = new Map<string, number>()
    const count = { r: 0, l: 0 }
    const out = new Map<string, { side: 'r' | 'l'; offset: number }>()
    for (const e of edges) {
      const a = positions[e.source]
      const b = positions[e.target]
      if (!a || !b || e.source === e.target) continue
      const up = b.y <= a.y
      const blocked = !up && b.y - a.y > rowGap * 1.5 && nodes.some((n) => {
        const q = positions[n.id]
        return n.id !== e.source && n.id !== e.target && q && q.y > a.y + 5 && q.y < b.y - 5 && (Math.abs(q.x - a.x) < 200 || Math.abs(q.x - b.x) < 200)
      })
      if (!up && !blocked) continue
      const side = (a.x + b.x) / 2 >= centerX ? 'r' : 'l'
      const key = `${side}:${e.target}`
      if (!lane.has(key)) lane.set(key, 26 + 16 * Math.min(count[side]++, 4))
      out.set(e.id, { side, offset: lane.get(key)! })
    }
    return out
  }, [edges, nodes, positions])

  const rfEdges: Edge[] = useMemo(() => edges.map((e) => {
    const kind = e.kind ?? 'normal'
    const color = EDGE_COLOR[kind]
    const route = sides.get(e.id)
    // 강조된 상자로 들어오고 나가는 선: 굵고 진하게 + 흐르는 애니메이션 / 나머지: 흐리게
    const touch = hl.has(e.source) || hl.has(e.target)
    const toExec = !!execId && (e.source === execId || e.target === execId)
    const strong = touch ? (toExec ? '#16a34a' : kind === 'normal' ? '#ea580c' : color) : color
    return {
      id: e.id, source: e.source, target: e.target, label: e.label,
      ...(route ? { sourceHandle: `${route.side}-out`, targetHandle: `${route.side}-in`, pathOptions: { offset: route.offset, borderRadius: 10 } } : { sourceHandle: 'out', targetHandle: 'in', pathOptions: { offset: 18, borderRadius: 8 } }),
      type: 'smoothstep',
      animated: kind === 'loop' || touch,
      zIndex: touch ? 1 : 0,
      style: { stroke: strong, strokeWidth: touch ? 3 : 1.6, strokeDasharray: kind === 'error' ? '5 4' : undefined, opacity: dim && !touch ? 0.22 : 1 },
      labelStyle: { fill: strong, fontWeight: 700, fontSize: touch ? 12 : 11, opacity: dim && !touch ? 0.35 : 1 },
      labelBgStyle: { fill: '#fff' },
      markerEnd: { type: MarkerType.ArrowClosed, color: strong },
    }
  }), [edges, sides, hl, dim, execId])

  return (
    <ReactFlow
      ref={box}
      key={flowKey}
      nodes={rfNodes}
      edges={rfEdges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.15, maxZoom: 1.1 }}
      minZoom={0.3}
      nodesConnectable={false}
      nodesDraggable={false}
      onNodeClick={(_, n) => onNodeClick?.(n.id)}
      onPaneClick={onPaneClick}
    >
      <Background gap={18} color="#e5e7eb" />
      <Controls showInteractive={false} />
      <FitOnMaximize options={FIT_OPTIONS} />
      {focusActive && <FocusOn targetKey={focusKey} box={box} />}
      {minimap && (
        <MiniMap pannable zoomable position="bottom-right" ariaLabel="흐름도 작은 지도"
          className="flow-minimap" maskColor="rgba(226, 232, 240, 0.35)" maskStrokeColor="#3399ff" maskStrokeWidth={2} nodeBorderRadius={4} nodeStrokeWidth={4}
          nodeColor={(n) => miniColor(n as Node<BizData>)} nodeStrokeColor={(n) => miniStroke(n as Node<BizData>)} />
      )}
        </ReactFlow>
  )
}

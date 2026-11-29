import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import FitOnMaximize from './FitOnMaximize.tsx'

const FIT_OPTIONS = { padding: 0.15, maxZoom: 1.1 }
import { useMemo } from 'react'
import { layeredLayout } from './layout.ts'

/** v1(이전판)과 v2(개정판) 업무 흐름도 노드 유형을 모두 지원한다 */
export interface FlowNodeSpec { id: string; type: string; label: string; sub?: string; x?: number; y?: number }
export interface FlowEdgeSpec { id: string; source: string; target: string; label?: string; kind?: 'normal' | 'true' | 'false' | 'error' | 'loop' }

const TYPE_STYLE: Record<string, { bg: string; border: string; color: string; name: string; shape?: 'round' | 'diamond' }> = {
  START: { bg: '#1f2430', border: '#1f2430', color: '#fff', name: '시작', shape: 'round' },
  END: { bg: '#1f2430', border: '#1f2430', color: '#fff', name: '종료', shape: 'round' },
  PROCESS: { bg: '#e8f0fe', border: '#3b6fd8', color: '#1e3a8a', name: '처리' },
  ACTION: { bg: '#e8f0fe', border: '#3b6fd8', color: '#1e3a8a', name: '업무 처리' },
  CONDITION: { bg: '#fff7e0', border: '#d4a000', color: '#713f12', name: '조건 판단', shape: 'diamond' },
  INPUT: { bg: '#e7f6ec', border: '#22a05a', color: '#14532d', name: '입력' },
  OUTPUT: { bg: '#e7f6ec', border: '#22a05a', color: '#14532d', name: '결과 응답' },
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
      <Handle type="target" position={Position.Top} />
      <div className="ftype">{data.spec.type} · {st.name}</div>
      <div className="flabel">{data.spec.label}</div>
      {data.spec.sub && <div className="fsub" style={{ color: st.color, opacity: 0.75 }}>{data.spec.sub}</div>}
      <Handle type="source" position={Position.Bottom} />
    </div>
  )
}

const nodeTypes = { biz: BizNode }

const EDGE_COLOR = { normal: '#8a93a3', true: '#16a34a', false: '#dc2626', error: '#dc2626', loop: '#6b7280' }

interface Props {
  nodes: FlowNodeSpec[]
  edges: FlowEdgeSpec[]
  activeIds?: Set<string>
  execId?: string | null
  dimOthers?: boolean
  onNodeClick?: (id: string) => void
  flowKey: string
}

export default function FlowCanvas({ nodes, edges, activeIds, execId, dimOthers, onNodeClick, flowKey }: Props) {
  const positions = useMemo(() => {
    if (nodes.every((n) => n.x !== undefined && n.y !== undefined)) {
      return Object.fromEntries(nodes.map((n) => [n.id, { x: n.x!, y: n.y! }]))
    }
    return layeredLayout(nodes.map((n) => n.id), edges, { xGap: 250, yGap: 100 })
  }, [nodes, edges])

  const rfNodes: Node<BizData>[] = useMemo(() => nodes.map((n) => {
    let state: BizData['state'] = 'none'
    if (execId === n.id) state = 'exec'
    else if (activeIds?.has(n.id)) state = 'active'
    else if (dimOthers && activeIds && activeIds.size > 0) state = 'dim'
    return { id: n.id, type: 'biz', position: positions[n.id], data: { spec: n, state } }
  }), [nodes, positions, activeIds, execId, dimOthers])

  const rfEdges: Edge[] = useMemo(() => edges.map((e) => {
    const kind = e.kind ?? 'normal'
    const color = EDGE_COLOR[kind]
    return {
      id: e.id, source: e.source, target: e.target, label: e.label,
      type: 'smoothstep',
      animated: kind === 'loop',
      style: { stroke: color, strokeWidth: 1.6, strokeDasharray: kind === 'error' ? '5 4' : undefined },
      labelStyle: { fill: color, fontWeight: 700, fontSize: 11 },
      labelBgStyle: { fill: '#fff' },
      markerEnd: { type: MarkerType.ArrowClosed, color },
    }
  }), [edges])

  return (
    <ReactFlow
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
    >
      <Background gap={18} color="#e5e7eb" />
      <Controls showInteractive={false} />
      <FitOnMaximize options={FIT_OPTIONS} />
        </ReactFlow>
  )
}

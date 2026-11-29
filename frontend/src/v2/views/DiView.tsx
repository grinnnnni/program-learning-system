// Dependency Analyzer (구조적 관계 관점): 설정 정보 → IoC 컨테이너 → Bean 생성 → 의존성 주입
// "누가 누구를 주입받는가"만 표현한다. 호출 순서(실행 흐름)는 이 그림에 섞지 않는다.
import { Background, Controls, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import FitOnMaximize from '../../common/FitOnMaximize.tsx'

const FIT_OPTIONS = { padding: 0.12 }
import { useMemo, useState } from 'react'
import { useV2 } from '../store.ts'
import { LAYER_ORDER, type BeanInfo, type CodeRange, type DepRel } from '../types.ts'
import { fileName, selOverlaps, symRange, type ViewProps } from './shared.ts'

type BeanData = { bean: BeanInfo; state: string; impl?: string }
type DiamondData = { label: string; state: string }
type BoxData = { title: string; lines: string[]; width?: number }

function BeanNode({ data }: NodeProps<Node<BeanData>>) {
  const b = data.bean
  const cls = `dnode ${b.external ? 'bean ext' : 'bean'} ${data.state}`
  return (
    <div className={cls}>
      <Handle id="top-in" type="target" position={Position.Top} />
      <Handle id="top-out" type="source" position={Position.Top} />
      <div className="dk">{b.stereotype}</div>
      <div className="dn">{b.type}</div>
      <div className="ds">{b.external ? '정의 위치 미확인 (외부 라이브러리)' : b.stereotype === '@Bean' ? `@Bean 메서드 ${b.name}()로 등록` : `Bean: ${b.name}`}</div>
      {data.impl && <div className="ds">implements {data.impl}</div>}
      <Handle id="bottom-in" type="target" position={Position.Bottom} />
    </div>
  )
}
function DiamondNode({ data }: NodeProps<Node<DiamondData>>) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: data.state === 'dim' ? 0.3 : 1 }}>
      <div className="di-diamond" style={{ boxShadow: data.state === 'sel' ? '0 0 0 3px rgba(245,180,0,.8)' : undefined }} />
      <div style={{ fontSize: 10.5, fontWeight: 700, textAlign: 'center', whiteSpace: 'pre', lineHeight: 1.3, background: 'rgba(255,255,255,.85)', borderRadius: 4, padding: '0 3px' }}>{data.label}</div>
      <Handle id="in" type="target" position={Position.Bottom} style={{ top: 13 }} />
      <Handle id="out" type="source" position={Position.Bottom} style={{ top: 13 }} />
    </div>
  )
}
function ContainerNode({ data }: NodeProps<Node<BoxData>>) {
  return (
    <div className="dnode container" style={{ width: data.width }}>
      <Handle type="source" position={Position.Top} />
      <div>{data.title}</div>
      {data.lines.map((l, i) => <div key={i} style={{ fontSize: 12, fontWeight: 500, opacity: 0.95 }}>{l}</div>)}
      <Handle type="target" position={Position.Bottom} />
    </div>
  )
}
function ConfigNode({ data }: NodeProps<Node<BoxData>>) {
  return (
    <div className="dnode config">
      <Handle type="source" position={Position.Top} />
      <div style={{ fontWeight: 800 }}>{data.title}</div>
      {data.lines.map((l, i) => <div key={i} style={{ fontSize: 11.5, fontFamily: 'var(--mono)' }}>{l}</div>)}
    </div>
  )
}
const nodeTypes = { bean: BeanNode, diamond: DiamondNode, container: ContainerNode, config: ConfigNode }

const INJ_KO = { constructor: '생성자 주입', field: '필드 주입', setter: '세터 주입' }

export default function DiView({ project: p, feature: f, onPick, mode }: ViewProps) {
  const sel = useV2((s) => s.sel)
  const [onlyFeature, setOnlyFeature] = useState(true)
  const byId = useMemo(() => new Map(p.symbols.map((s) => [s.id, s])), [p])

  // 인터페이스 → 구현 Bean
  const implBeanOf = (id: string): BeanInfo[] => {
    const direct = p.beans.find((b) => b.id === id)
    if (direct) return [direct]
    return p.beans.filter((b) => b.implementsIds.includes(id))
  }

  const injections = useMemo(() => p.deps.filter((d) => d.type === 'INJECTS'), [p])

  const beans = useMemo(() => {
    let list = p.beans
    if (onlyFeature) {
      const owners = new Set(f.chain.map((id) => byId.get(id)?.owner ?? id))
      const keep = new Set<string>(p.beans.filter((b) => owners.has(b.id)).map((b) => b.id))
      injections.filter((d) => keep.has(d.from)).forEach((d) => implBeanOf(d.to).forEach((b) => keep.add(b.id)))
      list = p.beans.filter((b) => keep.has(b.id))
    }
    const rank = (b: BeanInfo) => (b.external ? 98 : b.stereotype === '@Bean' ? 90 : LAYER_ORDER.indexOf(b.layer))
    return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, f, onlyFeature, byId, injections])

  const beanRange = (b: BeanInfo): CodeRange | null => b.registeredAt ? (symRange(p, b.id) ?? b.registeredAt) : null

  const selectedBean = beans.find((b) => {
    const r = beanRange(b)
    return (sel.symbolId && (sel.symbolId === b.id || byId.get(sel.symbolId)?.owner === b.id)) || (r && sel.ranges.length > 0 && selOverlaps(sel, r) && !sel.line)
  }) ?? beans.find((b) => {
    if (!sel.line) return false
    const r = beanRange(b)
    return r && r.file === sel.line.file && sel.line.line >= r.start && sel.line.line <= r.end
  })

  const injRanges = (d: DepRel): CodeRange[] => {
    const rs: CodeRange[] = [{ file: d.file, start: d.line, end: d.line }]
    const ctor = p.symbols.find((s) => s.kind === 'constructor' && s.owner === d.from)
    if (d.injection === 'constructor' && ctor) rs.push({ file: ctor.file, start: ctor.start, end: ctor.end })
    return rs
  }

  const { nodes, edges } = useMemo(() => {
    const gap = 240
    const xs = new Map(beans.map((b, i) => [b.id, i * gap]))
    const totalW = Math.max(560, (beans.length - 1) * gap + 200)
    const centerX = ((beans.length - 1) * gap) / 2
    const nodes: Node[] = []
    const edges: Edge[] = []
    const selId = selectedBean?.id
    const related = new Set<string>()
    if (selId) {
      related.add(selId)
      injections.forEach((d) => {
        const providers = implBeanOf(d.to).map((b) => b.id)
        if (d.from === selId) providers.forEach((x) => related.add(x))
        if (providers.includes(selId)) related.add(d.from)
      })
    }
    const C: [number, number] = [0.5, 0] // 노드 위치를 가로 중앙 기준으로 지정
    beans.forEach((b, i) => {
      const iface = b.implementsIds.map((id) => byId.get(id)?.name).filter(Boolean).join(', ')
      const state = selId ? (b.id === selId ? 'sel' : related.has(b.id) ? '' : 'dim') : ''
      nodes.push({ id: b.id, type: 'bean', origin: C, position: { x: xs.get(b.id)!, y: 190 }, data: { bean: b, state, impl: iface || undefined } })
      edges.push({
        id: `c-${b.id}`, source: 'container', target: b.id, targetHandle: 'bottom-in', type: 'smoothstep',
        label: i === 0 ? '생성 (Creation)' : undefined, labelStyle: { fontSize: 10, fontWeight: 700 }, labelBgStyle: { fill: '#fbfcfe' },
        style: { stroke: '#1f2430', strokeWidth: 2, opacity: state === 'dim' ? 0.25 : 1 }, markerEnd: { type: MarkerType.ArrowClosed, color: '#1f2430' },
      })
    })
    let k = 0
    injections.forEach((d) => {
      if (!xs.has(d.from)) return
      implBeanOf(d.to).filter((b) => xs.has(b.id)).forEach((prov) => {
        const id = `inj-${d.from}-${prov.id}`
        const midX = (xs.get(d.from)! + xs.get(prov.id)!) / 2
        const type = byId.get(d.to)?.name ?? prov.type
        const viaIface = d.to !== prov.id
        const on = selId ? selId === d.from || selId === prov.id : true
        nodes.push({ id, type: 'diamond', origin: C, position: { x: midX, y: 30 - (k % 2) * 70 }, data: { label: `${INJ_KO[d.injection ?? 'field']}\n${type}${viaIface ? ' 타입' : ''}`, state: on ? (selId ? 'sel' : '') : 'dim' } })
        edges.push({ id: `${id}-a`, source: prov.id, sourceHandle: 'top-out', target: id, targetHandle: 'in', type: 'straight', style: { stroke: on && selId ? '#ea580c' : '#1f2430', strokeWidth: on && selId ? 3 : 2, strokeDasharray: '8 6', opacity: on ? 1 : 0.2 }, animated: on && !!selId })
        edges.push({ id: `${id}-b`, source: id, sourceHandle: 'out', target: d.from, targetHandle: 'top-in', type: 'straight', style: { stroke: on && selId ? '#ea580c' : '#1f2430', strokeWidth: on && selId ? 3.2 : 2.2, opacity: on ? 1 : 0.2 }, markerEnd: { type: MarkerType.ArrowClosed, color: on && selId ? '#ea580c' : '#1f2430', width: 18, height: 18 } })
        k++
      })
    })
    nodes.push({
      id: 'container', type: 'container', origin: C, position: { x: centerX, y: 360 },
      data: { title: 'IoC Container (ApplicationContext)', lines: ['Bean 생성 · 보관 · 의존성 주입 · 생명주기 관리'], width: totalW },
    })
    const regs = p.registrations.slice(0, 7).map((r) => `${r.kind}: ${r.detail}`)
    nodes.push({ id: 'config', type: 'config', origin: C, position: { x: centerX, y: 500 }, data: { title: 'XML / Java 애너테이션 / 설정 클래스', lines: regs.length ? regs : ['등록 정보를 찾지 못했습니다'] } })
    edges.push({ id: 'cfg', source: 'config', target: 'container', type: 'straight', style: { stroke: '#7cc7e8', strokeWidth: 10 }, markerEnd: { type: MarkerType.ArrowClosed, color: '#7cc7e8', width: 10, height: 10 } })
    return { nodes, edges }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beans, injections, selectedBean, p, byId])

  const onNodeClick = (id: string) => {
    if (id === 'container' || id === 'config') {
      const r = p.registrations[0]
      if (r) onPick({ ranges: p.registrations.map((x) => ({ file: x.file, start: x.line, end: x.line })), label: 'Bean 등록 정보', focus: { file: r.file, start: r.line, end: r.line } })
      return
    }
    if (id.startsWith('inj-')) {
      const d = injections.find((x) => id.startsWith(`inj-${x.from}-`))
      if (d) onPick({ ranges: injRanges(d), symbolId: d.from, label: `${d.from} 의존성 주입` })
      return
    }
    const b = beans.find((x) => x.id === id)
    const r = b && beanRange(b)
    if (b && r) onPick({ ranges: [r], symbolId: b.id.startsWith('bean:') ? null : b.id, label: `${b.type} Bean`, focus: b.registeredAt })
  }

  if (p.beans.length === 0) {
    const imports = p.deps.filter((d) => d.type === 'IMPORTS').length
    return (
      <div className="empty" style={{ maxWidth: 640, margin: '0 auto', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <b style={{ color: 'var(--text)', fontSize: 15 }}>이 프로젝트에는 IoC 컨테이너(DI 프레임워크)가 없습니다</b>
        <div>Spring이나 NestJS는 컨테이너가 객체(Bean)를 만들고 필요한 곳에 <b>주입</b>합니다.
          반면 Express · Next.js · 일반 React 코드는 각 파일이 필요한 모듈을 직접 <code>import</code>해서 사용합니다.</div>
        <div className="note">
          예: <code>import {'{ userService }'} from '../services/user.service'</code> — 사용하는 쪽이 의존 대상을 직접 선택한다(제어권이 코드에 있음).
          IoC에서는 사용하는 쪽이 생성자로 <i>받기만</i> 하고, 무엇을 넣을지는 컨테이너가 정한다.
        </div>
        <div>이 프로젝트의 모듈 연결(import {imports}개)은 <b>③ 구조적 관계 › 프로젝트 전체 구조도</b>에서 확인할 수 있습니다.</div>
        <div>
          <button className="btn small" onClick={() => useV2.getState().setView('project')}>프로젝트 전체 구조도 열기 →</button>
        </div>
      </div>
    )
  }

  const consumers = selectedBean ? injections.filter((d) => implBeanOf(d.to).some((b) => b.id === selectedBean.id)) : []
  const needs = selectedBean ? injections.filter((d) => d.from === selectedBean.id) : []

  return (
    <div className="di-wrap" style={mode === 'panel' ? { gridTemplateColumns: '1fr' } : { minHeight: 560 }}>
      <div className="di-canvas">
        <div className="pg-toolbar">
          <div className="tb" style={{ background: '#fff', color: '#374151', borderColor: '#d1d5db' }}>
            <button className={onlyFeature ? 'on' : ''} style={{ color: onlyFeature ? '#fff' : '#374151' }} onClick={() => setOnlyFeature(true)}>현재 업무 관련 Bean</button>
            <button className={!onlyFeature ? 'on' : ''} style={{ color: !onlyFeature ? '#fff' : '#374151' }} onClick={() => setOnlyFeature(false)}>전체 Bean</button>
          </div>
        </div>
        <ReactFlow key={`${onlyFeature}-${mode}-${f.id}`} nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.12 }} minZoom={0.2}
          nodesDraggable={false} nodesConnectable={false} onNodeClick={(_, n) => onNodeClick(n.id)}>
          <Background gap={20} color="#eef1f6" />
          <Controls showInteractive={false} />
          <FitOnMaximize options={FIT_OPTIONS} />
        </ReactFlow>
      </div>
      {mode === 'full' && (
        <aside className="pg-detail">
          {selectedBean ? (
            <>
              <section>
                <h5>선택한 Bean</h5>
                <div style={{ fontWeight: 700, fontFamily: 'var(--mono)' }}>{selectedBean.type}</div>
                <div className="small muted">{selectedBean.stereotype} · Bean 이름 "{selectedBean.name}"</div>
                {selectedBean.registeredAt && <button className="btn small" style={{ marginTop: 6 }} onClick={() => onNodeClick(selectedBean.id)}>등록 위치 코드 보기 →</button>}
              </section>
              <section>
                <h5>주입받는 의존성 (이 Bean이 필요로 하는 것)</h5>
                {needs.length ? needs.map((d, i) => (
                  <button key={i} className="rel" onClick={() => onPick({ ranges: injRanges(d), symbolId: d.from, label: '의존성 주입' })}>
                    <span className="rt">{INJ_KO[d.injection ?? 'field']}</span>{byId.get(d.to)?.name ?? d.to.replace(/^(ext|bean):/, '')}
                  </button>
                )) : <div className="small muted">없음</div>}
              </section>
              <section>
                <h5>주입되는 곳 (이 Bean을 사용하는 쪽)</h5>
                {consumers.length ? consumers.map((d, i) => (
                  <button key={i} className="rel" onClick={() => onPick({ ranges: injRanges(d), symbolId: d.from, label: '의존성 주입' })}>
                    <span className="rt">{INJ_KO[d.injection ?? 'field']}</span>{byId.get(d.from)?.name ?? d.from}
                    {d.to !== selectedBean.id && <span className="small muted">({byId.get(d.to)?.name} 타입으로)</span>}
                  </button>
                )) : <div className="small muted">없음</div>}
              </section>
            </>
          ) : (
            <section>
              <h5>읽는 방법</h5>
              <div className="small" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div><b>IoC</b>: 설정 정보(애너테이션/XML/@Bean)를 읽은 컨테이너가 객체(Bean)를 직접 <b>생성</b>하고 관리합니다.</div>
                <div><b>DI</b>: ◇ 표시는 컨테이너가 한 Bean을 다른 Bean에 <b>주입</b>하는 지점입니다. 점선 쪽 Bean이 실선 화살표 쪽 Bean에 들어갑니다.</div>
                <div className="warnbox" style={{ margin: 0 }}>이 그림은 "누가 누구를 주입받는가"(구조)만 보여줍니다. 실제 호출 순서는 ② 실행 흐름에서 확인하세요.</div>
                <div className="muted">VO, 예외 클래스는 Bean이 아니라 필요할 때 new로 만드는 일반 객체입니다.</div>
              </div>
            </section>
          )}
          <section>
            <h5>Bean 등록 근거</h5>
            {p.registrations.map((r, i) => (
              <button key={i} className="rel" onClick={() => onPick({ ranges: [{ file: r.file, start: r.line, end: r.line }], label: r.kind })}>
                <span className="rt">{r.kind}</span>{r.detail || fileName(r.file)}
              </button>
            ))}
          </section>
        </aside>
      )}
    </div>
  )
}

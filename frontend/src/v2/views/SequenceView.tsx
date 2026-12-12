// Call Flow Analyzer (실행 흐름 관점): 실제 코드가 어떤 순서로 호출되는가 — 시퀀스 다이어그램
import { useEffect, useMemo, useRef, useState } from 'react'
import { scenariosOf } from '../autoScenario.ts'
import { buildSequence } from '../sequence.ts'
import { useV2 } from '../store.ts'
import { LAYER_INFO } from '../types.ts'
import { selOverlaps, type ViewProps } from './shared.ts'

export default function SequenceView({ project: p, feature: f, onPick, mode }: ViewProps) {
  const [hideDomain, setHideDomain] = useState(true)
  const sel = useV2((s) => s.sel)
  const wrapRef = useRef<HTMLDivElement>(null)
  const scenarioId = useV2((s) => s.scenarioId)
  const step = useV2((s) => s.step)
  const seq = useMemo(() => buildSequence(p, f, { hideDomain }), [p, f, hideDomain])

  const execSym = useMemo(() => {
    if (step === null || !scenarioId) return null
    return scenariosOf(p, f).find((s) => s.id === scenarioId)?.steps[step]?.symbolId ?? null
  }, [p, f, scenarioId, step])

  const colW = mode === 'full' ? 180 : 150
  const pad = 16
  const headH = 52
  const rowH = mode === 'full' ? 40 : 36
  const topOff = 16 // 위쪽 박스 위에 «인터페이스» 표기 공간
  const topY = headH + topOff + 22
  const n = seq.participants.length
  const width = pad * 2 + n * colW
  const height = topY + seq.messages.length * rowH + 16 + headH + 10
  const cx = (key: string) => pad + seq.participants.findIndex((x) => x.key === key) * colW + colW / 2
  const rowY = (i: number) => topY + i * rowH + rowH / 2

  const symById = useMemo(() => new Map(p.symbols.map((x) => [x.id, x])), [p])
  const isSel = (i: number) => {
    const m = seq.messages[i]
    if (m.kind === 'return') return false
    if (sel.symbolId && m.symbolId === sel.symbolId && !sel.line) return true
    // 위쪽 참여자 상자(클래스 · 인터페이스)를 누르면 그 상자로 들어가는 호출을 강조 (Mapper 인터페이스 포함)
    if (sel.symbolId && !sel.line && m.symbolId && symById.get(m.symbolId)?.owner === sel.symbolId) return true
    return sel.ranges.length > 0 && selOverlaps(sel, m.range)
  }
  // 호출 메시지에만 순번을 붙인다
  const callNos = useMemo(
    () => seq.messages.map((m, i) => (m.kind === 'return' ? null : seq.messages.slice(0, i + 1).filter((x) => x.kind !== 'return').length)),
    [seq],
  )

  const box = (y: number) => seq.participants.map((pt) => {
    const info = LAYER_INFO[pt.layer]
    const x = cx(pt.key) - (colW - 18) / 2
    return (
      <g key={pt.key + y} style={{ cursor: 'pointer' }} onClick={() => {
        const s = p.symbols.find((x2) => x2.id === pt.symbolId)
        if (s?.file) { onPick({ ranges: [{ file: s.file, start: s.start, end: s.kind === 'file' ? s.start : s.end }], symbolId: s.id, label: pt.name }); return }
        // 클래스가 없는 상자(Database · 외부 API · Client): 그 상자로 들어가는 호출(SQL 등)을 강조
        const ranges = seq.messages.filter((m) => m.to === pt.key && m.kind !== 'return' && m.range.file).map((m) => m.range)
        if (ranges.length) onPick({ ranges, label: pt.title })
      }}>
        <rect x={x} y={y} width={colW - 18} height={headH - 8} rx={7} fill={info.bg} stroke={info.dark} strokeWidth={1.4} />
        <text x={cx(pt.key)} y={y + 18} textAnchor="middle" fontSize={12.5} fontWeight={700} fill={info.color}>{pt.title}</text>
        <text x={cx(pt.key)} y={y + 33} textAnchor="middle" fontSize={11} fontFamily="var(--mono)" fill="#374151">{pt.name.length > 22 ? pt.name.slice(0, 21) + '…' : pt.name}</text>
        {pt.iface && <text x={cx(pt.key)} y={y - 3} textAnchor="middle" fontSize={10} fill="#6b7280">«{pt.iface}» 구현체</text>}
      </g>
    )
  })

  const hlIdx = seq.messages.findIndex((m, i) => (execSym && m.symbolId === execSym && m.kind !== 'return') || isSel(i))
  const anyHl = hlIdx >= 0
  // 강조된 호출이 보이도록 시퀀스 영역만 스크롤한다 (화면 전체를 움직이지 않음)
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap || hlIdx < 0) return
    const y = rowY(hlIdx)
    if (y < wrap.scrollTop + 40 || y > wrap.scrollTop + wrap.clientHeight - 40) wrap.scrollTo({ top: Math.max(0, y - wrap.clientHeight / 3), behavior: 'smooth' })
  }, [hlIdx]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, flex: 1 }}>
      <div className="seq-legend">
        <span><b style={{ color: '#1f2430' }}>──▶</b> 호출</span>
        <span><b style={{ color: '#6b7280' }}>┄┄▷</b> 반환</span>
        <span><b style={{ color: '#9ca3af' }}>▮</b> 실행 중(활성화)</span>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" checked={hideDomain} onChange={(e) => setHideDomain(e.target.checked)} /> VO getter/setter 숨기기
        </label>
        <span>조건 분기와 관계없이 소스 순서대로 모든 호출 경로를 표시합니다. 화살표를 누르면 호출 위치로 이동합니다.</span>
      </div>
      <div className="seq-wrap" ref={wrapRef}>
        <svg width={width} height={height} style={{ display: 'block', minWidth: width }}>
          <defs>
            <marker id="arr-call" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1f2430" /></marker>
            <marker id="arr-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#ea580c" /></marker>
            <marker id="arr-exec" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#16a34a" /></marker>
            <marker id="arr-ret" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10" fill="none" stroke="#6b7280" strokeWidth="1.5" /></marker>
          </defs>
          {seq.participants.map((pt) => (
            <line key={pt.key} x1={cx(pt.key)} x2={cx(pt.key)} y1={headH + topOff + 4} y2={height - headH - 4} stroke="#cbd2dc" strokeDasharray="4 4" />
          ))}
          {seq.activations.map((a, i) => (
            <rect key={i} x={cx(a.participant) - 5 + a.level * 6} y={rowY(a.start) - 6} width={10} height={(a.end - a.start) * rowH + 12} fill="#e5e7eb" stroke="#9ca3af" strokeWidth={1} />
          ))}
          {seq.messages.map((m, i) => {
            const y = rowY(i)
            const x1 = cx(m.from)
            const x2 = cx(m.to)
            const selected = isSel(i)
            const exec = execSym && m.symbolId === execSym && m.kind !== 'return'
            const no = callNos[i]
            const cls = `seq-msg ${selected ? 'sel' : ''} ${exec ? 'exec' : ''} ${anyHl && !selected && !exec ? 'dim' : ''}`
            const hc = exec ? '#16a34a' : selected ? '#ea580c' : null // 강조 선 색 (글씨는 항상 검은색)
            const marker = exec ? 'url(#arr-exec)' : selected ? 'url(#arr-sel)' : m.kind === 'return' ? 'url(#arr-ret)' : 'url(#arr-call)'
            const pick = () => onPick({ ranges: [m.range], symbolId: m.symbolId ?? null, label: m.label, focus: m.range })
            if (m.kind === 'self') {
              return (
                <g key={m.id} className={cls} onClick={pick}>
                  <rect className="seq-hit" x={0} y={y - rowH / 2} width={width} height={rowH} fill="transparent" />
                  <path d={`M${x1 + 5},${y - 8} H${x1 + 42} V${y + 8} H${x1 + 12}`} fill="none" stroke={hc ?? '#1f2430'} strokeWidth={hc ? 3 : 1.4} markerEnd={marker} />
                  <text x={x1 + 48} y={y + 3} fontSize={hc ? 12.5 : 11.5} fontWeight={hc ? 700 : 400} fontFamily="var(--mono)" fill="#1f2430">{no}. {m.label}</text>
                </g>
              )
            }
            const dir = x2 > x1 ? 1 : -1
            return (
              <g key={m.id} className={cls} onClick={pick}>
                <rect className="seq-hit" x={0} y={y - rowH / 2} width={width} height={rowH} fill="transparent" />
                <line x1={x1 + dir * 6} x2={x2 - dir * 7} y1={y} y2={y} stroke={hc ?? (m.kind === 'return' ? '#6b7280' : '#1f2430')} strokeWidth={hc ? 3 : 1.4} strokeDasharray={m.kind === 'return' ? '5 4' : undefined} markerEnd={marker} />
                <text x={(x1 + x2) / 2} y={y - 6} textAnchor="middle" fontSize={hc ? 12.5 : 11.5} fontWeight={hc ? 700 : 400} fontFamily={m.kind === 'return' ? undefined : 'var(--mono)'} fill={hc ? '#1f2430' : m.kind === 'return' ? '#6b7280' : '#1f2430'}>
                  {no ? `${no}. ` : ''}{m.label}
                </text>
              </g>
            )
          })}
          {box(topOff + 4)}
          {box(height - headH - 2)}
        </svg>
      </div>
    </div>
  )
}

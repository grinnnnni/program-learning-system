// Execution Timeline (실행 흐름 관점): 실행 순서별 현재 라인 · 호출 스택 · 변수 · 조건 결과
import { scenariosOf } from '../autoScenario.ts'
import { useV2 } from '../store.ts'
import { fileName, type ViewProps } from './shared.ts'

export default function TimelineView({ project: p, feature: f, onPick, mode }: ViewProps) {
  const scenarios = scenariosOf(p, f)
  const scenarioId = useV2((s) => s.scenarioId)
  const storeStep = useV2((s) => s.step)
  const setStep = useV2((s) => s.setStep)
  const sc = scenarios.find((s) => s.id === scenarioId) ?? scenarios[0] ?? null
  const step = sc && sc.id === scenarioId ? storeStep : null

  if (!scenarios.length) {
    return (
      <div className="empty">
        <div className="simulated" style={{ marginBottom: 8 }}>모의 실행</div>
        <div>이 업무에서 따라갈 호출 순서를 찾지 못했습니다.</div>
        <div className="small" style={{ marginTop: 6 }}>업무 기능의 진입점에서 이어지는 함수 호출이 있어야 실행 순서를 만들 수 있습니다.</div>
      </div>
    )
  }

  const go = (i: number) => {
    if (!sc) return
    setStep(sc.id, i)
    const s = sc.steps[i]
    onPick({ ranges: [], symbolId: s.symbolId ?? null, focus: { file: s.file, start: s.line, end: s.line } })
  }
  const cur = sc && step !== null ? sc.steps[step] : null
  const prevVars = sc && step ? sc.steps[step - 1].vars : {}

  return (
    <div className="timeline" style={{ minHeight: mode === 'full' ? 520 : 0 }}>
      <div className="seq-legend">
        <span className="simulated">{sc?.auto ? '⚠ 모의 실행 (코드 구조로 자동 생성 · 실제 실행 아님)' : '⚠ 모의 실행 (준비된 시나리오 · 실제 실행 아님)'}</span>
        <span className="chips">
          {scenarios.map((s) => (
            <button key={s.id} className={`subtab ${s.id === sc?.id ? 'active' : ''}`} onClick={() => setStep(s.id, null)} title={s.description}>{s.name}</button>
          ))}
        </span>
      </div>
      <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)' }} className="stepper">
        <button className="btn small" disabled={step === null || step === 0} onClick={() => go(Math.max(0, (step ?? 0) - 1))}>◀ 이전</button>
        <button className="btn small primary" disabled={!!sc && step === sc.steps.length - 1} onClick={() => go(step === null ? 0 : step + 1)}>{step === null ? '▶ 실행 시작' : '다음 ▶'}</button>
        <input type="range" min={0} max={(sc?.steps.length ?? 1) - 1} value={step ?? 0} onChange={(e) => go(Number(e.target.value))} />
        <span className="small muted">{step === null ? '-' : step + 1} / {sc?.steps.length}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: mode === 'full' ? '1fr 1fr' : '1fr', flex: 1, minHeight: 0, overflow: 'auto' }}>
        <div className="timeline-list">
          <div className="small muted" style={{ padding: '2px 6px 6px' }}>{sc?.description}</div>
          {sc?.steps.map((s, i) => (
            <button key={i} className={`tl-row ${i === step ? 'cur' : ''}`} onClick={() => go(i)}
              ref={i === step ? (el) => { el?.scrollIntoView({ block: 'nearest' }) } : undefined}>
              <span className="ti">{i + 1}</span>
              <span>
                <div>{s.note}</div>
                <div className="tloc">{fileName(s.file)}:{s.line} · {s.stack[s.stack.length - 1]}</div>
              </span>
            </button>
          ))}
        </div>
        {cur && (
          <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 10, borderLeft: mode === 'full' ? '1px solid var(--border)' : undefined, borderTop: mode === 'full' ? undefined : '1px solid var(--border)' }}>
            <div className="note">
              <b>{fileName(cur.file)}:{cur.line}</b> — {cur.note}
              {cur.cond && <div style={{ marginTop: 4 }}><span className="cond">{cur.cond.expr} → <span className={`badge ${cur.cond.result ? 'ok' : 'bad'}`}>{cur.cond.result ? 'TRUE' : 'FALSE'}</span></span></div>}
            </div>
            <div>
              <div className="small muted" style={{ marginBottom: 4 }}>호출 스택 (위가 현재 실행 중)</div>
              <div className="stack">{cur.stack.map((s, i) => <div key={i}>{s}</div>)}</div>
            </div>
            {Object.keys(cur.vars).length > 0 && (
              <table className="vars">
                <thead><tr><th>변수 / 상태</th><th>값</th></tr></thead>
                <tbody>{Object.entries(cur.vars).map(([k, v]) => <tr key={k} className={prevVars[k] !== undefined && prevVars[k] !== v ? 'changed' : ''}><td>{k}</td><td className="v">{v}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

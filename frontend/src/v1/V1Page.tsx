import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CodeEditor, { type Highlight } from '../common/CodeEditor.tsx'
import FlowCanvas from '../common/FlowCanvas.tsx'
import MaxPanel from '../common/MaxPanel.tsx'
import NumIcon from '../common/NumIcon.tsx'
import Split from '../common/Split.tsx'
import Topbar from '../common/Topbar.tsx'
import { lineOf, rangeOf } from '../common/anchors.ts'
import { useMobile } from '../common/useMobile.ts'
import { V1_CONTENTS, type InputValue, type V1Content } from './contents.ts'

const DONE_KEY = 'codeflow.v1.done'
const loadDone = (): string[] => { try { return JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') } catch { return [] } }

export default function V1Page() {
  const { contentId } = useParams()
  const navigate = useNavigate()
  const content = V1_CONTENTS.find((c) => c.id === contentId) ?? V1_CONTENTS[0]
  const [done, setDone] = useState<string[]>(loadDone)

  const toggleDone = () => {
    const next = done.includes(content.id) ? done.filter((d) => d !== content.id) : [...done, content.id]
    setDone(next)
    localStorage.setItem(DONE_KEY, JSON.stringify(next))
  }

  const languages = [...new Set(V1_CONTENTS.map((c) => c.language))]
  const mobile = useMobile()

  return (
    <div className="app">
      <Topbar tab="v1" right={mobile ? <V1MobileMenu>{(close) => menu(close)}</V1MobileMenu> : undefined}>
        <span>{content.language} · {content.category}</span><span>›</span><b>{content.title}</b>
      </Topbar>
      <Split id="v1-body" className="v1-body" initial={mobile ? [1] : [220, 1000]} min={mobile ? [320] : [150, 520]}>
        {!mobile && <aside className="v1-side">{menu()}</aside>}
        <LearningView key={content.id} content={content} done={done.includes(content.id)} onToggleDone={toggleDone} />
      </Split>
    </div>
  )

  function menu(close?: () => void) {
    return (
        <>
          {languages.map((lang) => (
            <div key={lang}>
              <h4>{lang}</h4>
              {V1_CONTENTS.filter((c) => c.language === lang).map((c) => (
                <button key={c.id} className={`v1-item ${c.id === content.id ? 'active' : ''}`} onClick={() => { navigate(`/v1/${c.id}`); close?.() }}>
                  <span>
                    <div style={{ fontSize: 11, opacity: 0.7 }}>{c.category} · {c.difficulty}</div>
                    {c.title}
                  </span>
                  {done.includes(c.id) && <span className="check">✓</span>}
                </button>
              ))}
            </div>
          ))}
          <div className="small muted" style={{ padding: '16px 8px' }}>
            이전판 설계: 문법 주제별 콘텐츠 하나에 예제 코드 · 비즈니스 흐름도 · 설명을 연결합니다.
          </div>
        </>
    )
  }
}

/** 모바일: 상단 오른쪽 「예제 목록」 토글 → 오른쪽 위에서 내려오는 목록 (예제를 고르면 닫힌다) */
function V1MobileMenu({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <>
      <button type="button" className={`btn small m-exp-toggle ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}
        aria-label={open ? '예제 목록 닫기' : '예제 목록 열기'}>☰ <span>예제 목록</span></button>
      {open && (
        <>
          <div className="m-exp-backdrop" onClick={() => setOpen(false)} />
          <section className="panel col m-exp-drawer">
            <div className="panel-head exp-head">
              <span>예제 목록</span>
              <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="예제 목록 닫기">✕</button>
            </div>
            <div className="v1-side" style={{ flex: 1, minHeight: 0, borderRight: 'none' }}>{children(() => setOpen(false))}</div>
          </section>
        </>
      )}
    </>
  )
}

function LearningView({ content, done, onToggleDone }: { content: V1Content; done: boolean; onToggleDone: () => void }) {
  const [values, setValues] = useState<Record<string, InputValue>>(() => Object.fromEntries(content.inputs.map((i) => [i.name, i.default])))
  const [fileName, setFileName] = useState(content.files[0].name)
  const [selectedNode, setSelectedNode] = useState<string | null>(null)
  const [selectedLine, setSelectedLine] = useState<{ file: string; line: number } | null>(null)
  const [rawStep, setStep] = useState<number | null>(null)
  const [reveal, setReveal] = useState<{ line: number; key: number } | null>(null)

  const codes = useMemo(() => Object.fromEntries(content.files.map((f) => [f.name, f.code(values)])), [content, values])
  const file = content.files.find((f) => f.name === fileName)!
  const code = codes[fileName]

  const resolve = useCallback((a: { file: string; start: string; end?: string }) => ({ file: a.file, ...rangeOf(codes[a.file], a.start, a.end) }), [codes])

  const mappingRanges = useMemo(() => Object.fromEntries(
    Object.entries(content.mappings).map(([nodeId, anchors]) => [nodeId, anchors.map(resolve)]),
  ), [content, resolve])

  const sim = useMemo(() => content.simulate(values, (text, f) => lineOf(codes[f ?? content.files[0].name], text)), [content, values, codes])
  // 입력값이 바뀌어 단계 수가 줄어도 범위를 넘지 않게 한다
  const step = rawStep === null ? null : Math.min(rawStep, sim.steps.length - 1)
  const cur = step !== null ? sim.steps[step] : null
  const curFile = cur ? (cur.file ?? content.files[0].name) : null

  // 코드 → 흐름도: 선택한 라인이 포함된 노드들
  const lineNodes = useMemo(() => {
    if (!selectedLine) return new Set<string>()
    return new Set(Object.entries(mappingRanges)
      .filter(([, rs]) => rs.some((r) => r.file === selectedLine.file && selectedLine.line >= r.start && selectedLine.line <= r.end))
      .map(([id]) => id))
  }, [selectedLine, mappingRanges])

  const activeIds = selectedNode ? new Set([selectedNode]) : lineNodes

  const highlights: Highlight[] = useMemo(() => {
    const hs: Highlight[] = []
    if (selectedNode) {
      mappingRanges[selectedNode]?.filter((r) => r.file === fileName).forEach((r) => hs.push({ start: r.start, end: r.end, kind: 'range' }))
    } else if (selectedLine && selectedLine.file === fileName) {
      hs.push({ start: selectedLine.line, end: selectedLine.line, kind: 'range' })
    }
    if (cur && curFile === fileName) hs.push({ start: cur.line, end: cur.line, kind: 'exec' })
    return hs
  }, [selectedNode, selectedLine, mappingRanges, fileName, cur, curFile])

  const explanation = useMemo(() => {
    let target: { file: string; line: number } | null = selectedLine
    if (!target && selectedNode) {
      const r = mappingRanges[selectedNode]?.[0]
      if (r) target = { file: r.file, line: r.start }
    }
    if (!target) return null
    const t = target
    const cands = content.explanations
      .map((e) => ({ e, r: resolve(e) }))
      .filter(({ r }) => r.file === t.file && t.line >= r.start && t.line <= r.end)
      .sort((a, b) => (a.r.end - a.r.start) - (b.r.end - b.r.start))
    return cands[0]?.e ?? null
  }, [selectedLine, selectedNode, mappingRanges, content, resolve])

  const onNodeClick = (id: string) => {
    setSelectedLine(null)
    setSelectedNode(id === selectedNode ? null : id)
    const ranges = mappingRanges[id] ?? []
    const first = ranges.find((r) => r.file === fileName) ?? ranges[0]
    if (first) {
      setFileName(first.file)
      setReveal({ line: first.start, key: Date.now() })
    }
  }

  const onLineClick = (line: number) => {
    setSelectedNode(null)
    setSelectedLine({ file: fileName, line })
  }

  const goStep = (i: number) => {
    setStep(i)
    const s = sim.steps[i]
    const f = s.file ?? content.files[0].name
    setFileName(f)
    setReveal({ line: s.line, key: Date.now() })
  }

  const selectedRanges = selectedNode ? mappingRanges[selectedNode] ?? [] : []
  const prevVars = step && step > 0 ? sim.steps[step - 1].vars : {}

  return (
    <main className="v1-main">
      <div className="panel v1-req">
        <span className="req-label">업무 요구사항</span>
        <div style={{ flex: 1 }}>
          {content.requirement.map((r, i) => <div key={i}>{i + 1}. {r}</div>)}
        </div>
        <button className={`btn small ${done ? '' : 'primary'}`} onClick={onToggleDone}>{done ? '✓ 학습 완료됨' : '학습 완료로 표시'}</button>
      </div>

      <Split id="v1-main" dir="column" className="v1-rows" initial={[62, 38]} min={[180, 140]}>
      <Split id="v1-top" className="v1-split" initial={[1, 1]} min={260}>
        <MaxPanel title="① 소스코드" className="panel col">
          <div className="panel-head"><NumIcon n={1} />소스코드 <span className="hint">라인을 클릭하면 담당 업무 단계가 표시됩니다</span></div>
          <div className="filetabs">
            {content.files.map((f) => {
              const mapped = selectedRanges.some((r) => r.file === f.name)
              return (
                <button key={f.name} className={`filetab ${f.name === fileName ? 'active' : ''}`} onClick={() => setFileName(f.name)}>
                  {f.name}{mapped && <span style={{ color: '#f59e0b' }}> ●</span>}
                </button>
              )
            })}
          </div>
          <div className="grow">
            <CodeEditor path={`v1/${content.id}/${file.name}`} value={code} language={file.language} highlights={highlights} reveal={reveal} onLineClick={onLineClick} />
          </div>
        </MaxPanel>
        <MaxPanel title="② 비즈니스 로직" className="panel col">
          <div className="panel-head"><NumIcon n={2} />비즈니스 로직 <span className="hint">단계를 클릭하면 관련 코드가 강조됩니다</span></div>
          <div className="grow">
            <FlowCanvas flowKey={content.id} nodes={content.nodes} edges={content.edges} activeIds={activeIds} execId={cur?.nodeId ?? null} onNodeClick={onNodeClick} />
          </div>
        </MaxPanel>
      </Split>

      <Split id="v1-bottom" className="v1-bottom" initial={[1.2, 1]} min={260}>
        <MaxPanel title="③ 문법 및 코드 설명" className="panel col">
          <div className="panel-head"><NumIcon n={3} />문법 및 코드 설명</div>
          {explanation ? (
            <div className="explain">
              <h3>{explanation.title}</h3>
              <dl>
                <dt>사용 문법</dt><dd>{explanation.syntax}</dd>
                <dt>업무 역할</dt><dd>{explanation.role}</dd>
                {explanation.reason && <><dt>사용 이유</dt><dd>{explanation.reason}</dd></>}
                {explanation.result && <><dt>실행 결과</dt><dd>{explanation.result}</dd></>}
                {explanation.alternative && <><dt>대체 구현</dt><dd><code>{explanation.alternative}</code></dd></>}
                {explanation.caution && <><dt>실무 주의</dt><dd>{explanation.caution}</dd></>}
                {selectedNode && selectedRanges.length > 1 && (
                  <><dt>연결된 코드</dt><dd className="chips">{selectedRanges.map((r, i) => (
                    <button key={i} className="chip" onClick={() => { setFileName(r.file); setReveal({ line: r.start, key: Date.now() }) }}>{r.file}:{r.start}{r.end !== r.start ? `-${r.end}` : ''}</button>
                  ))}</dd></>
                )}
              </dl>
            </div>
          ) : (
            <div className="empty">코드 라인이나 흐름도 단계를 선택하면 문법, 업무 역할, 사용 이유가 표시됩니다.</div>
          )}
        </MaxPanel>

        <MaxPanel title="실행 시각화" className="panel col">
          <div className="panel-head">실행 시각화 <span className="hint">값을 바꾸면 조건 결과와 실행 경로가 바뀝니다</span></div>
          <div className="sim">
            <div className="sim-inputs">
              {content.inputs.map((inp) => (
                <label key={inp.name}>
                  {inp.label}
                  {inp.type === 'boolean' ? (
                    <select value={String(values[inp.name])} onChange={(e) => setValues({ ...values, [inp.name]: e.target.value === 'true' })} style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid var(--border-strong)' }}>
                      <option value="true">true</option><option value="false">false</option>
                    </select>
                  ) : (
                    <input className={inp.type === 'text' ? 'wide' : ''} type={inp.type === 'number' ? 'number' : 'text'} value={String(values[inp.name])}
                      onChange={(e) => setValues({ ...values, [inp.name]: inp.type === 'number' ? Number(e.target.value) : e.target.value })} />
                  )}
                </label>
              ))}
            </div>
            <div className="stepper">
              <button className="btn small" onClick={() => goStep(Math.max(0, (step ?? 0) - 1))} disabled={step === null || step === 0}>◀ 이전</button>
              <input type="range" min={0} max={sim.steps.length - 1} value={step ?? 0} onChange={(e) => goStep(Number(e.target.value))} />
              <button className="btn small primary" onClick={() => goStep(step === null ? 0 : Math.min(sim.steps.length - 1, step + 1))} disabled={step === sim.steps.length - 1}>
                {step === null ? '▶ 실행 시작' : '다음 ▶'}
              </button>
              <span className="small muted">{step === null ? '-' : step + 1} / {sim.steps.length}</span>
            </div>
            {cur ? (
              <>
                <div className="note">
                  <b>{curFile}:{cur.line}</b> — {cur.note}
                  {cur.cond && <div style={{ marginTop: 4 }}><span className="cond">{cur.cond.expr} → <span className={`badge ${cur.cond.result ? 'ok' : 'bad'}`}>{cur.cond.result ? 'TRUE' : 'FALSE'}</span></span></div>}
                </div>
                <table className="vars">
                  <thead><tr><th>변수</th><th>값</th></tr></thead>
                  <tbody>
                    {Object.entries(cur.vars).map(([k, v]) => (
                      <tr key={k} className={prevVars[k] !== undefined && prevVars[k] !== v ? 'changed' : ''}><td>{k}</td><td className="v">{v}</td></tr>
                    ))}
                  </tbody>
                </table>
                {step === sim.steps.length - 1 && <div className="output">&gt; {sim.output}</div>}
              </>
            ) : (
              <div className="muted small">"실행 시작"을 누르면 현재 실행 줄(초록), 실행 중인 업무 단계, 변수 값이 단계별로 표시됩니다. 결과 미리보기: <code>{sim.output}</code></div>
            )}
          </div>
        </MaxPanel>
      </Split>
      </Split>
    </main>
  )
}

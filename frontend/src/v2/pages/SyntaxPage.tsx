// 문법 학습 화면: 업무 학습과 같은 프로젝트 트리에서 함수 하나를 골라
// ① 코드 ↔ ② 함수 흐름도(제어 구조) ↔ ③ 문법 설명 ↔ ④ 실행 순서 따라가기(모의)를 서로 연결한다.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CodeEditor, { type Highlight } from '../../common/CodeEditor.tsx'
import FlowCanvas from '../../common/FlowCanvas.tsx'
import MaxPanel from '../../common/MaxPanel.tsx'
import Split from '../../common/Split.tsx'
import Topbar from '../../common/Topbar.tsx'
import Explorer, { ExplorerRail } from '../components/Explorer.tsx'
import LayerBar, { type LayerStep } from '../components/LayerBar.tsx'
import { explainLine } from '../explain.ts'
import { useV2 } from '../store.ts'
import { KIND_DOC, NODE_ROLE, SYNTAX_BY_ID, syntaxAt, syntaxUsage, type SyntaxDoc } from '../syntaxCatalog.ts'
import { buildSyntaxFlow, FN_KINDS, type SNode, type SyntaxFlow } from '../syntaxFlow.ts'
import { LAYER_INFO, type CodeSymbol, type Project, type SourceFile } from '../types.ts'
import { useProjectFeature } from './useProject.ts'

const KIND_LABEL: Record<string, string> = { method: '메서드', constructor: '생성자', function: '함수', component: '컴포넌트', hook: '훅', jsfunction: '함수' }

export default function SyntaxPage() {
  const { project: p, feature } = useProjectFeature()
  const st = useV2()
  const { sel, openFile, reveal, explorerOpen } = st
  const navigate = useNavigate()
  const [fnPick, setFnPick] = useState<{ file: string; id: string } | null>(null)
  const [nodePick, setNodePick] = useState<{ key: string; id: string } | null>(null)
  const [sim, setSim] = useState<{ key: string; path: string[] } | null>(null)
  const [tab, setTab] = useState<'line' | 'catalog'>('line')

  const fnFiles = useMemo(() => new Set(p ? p.symbols.filter((s) => FN_KINDS.has(s.kind) && s.file).map((s) => s.file) : []), [p])
  const defaultFile = useMemo(() => {
    if (!p) return null
    const inChain = feature?.chain.map((id) => p.symbols.find((s) => s.id === id)).find((s) => s && FN_KINDS.has(s.kind) && s.file)
    return inChain?.file ?? p.files.find((f) => fnFiles.has(f.path))?.path ?? p.files[0]?.path ?? null
  }, [p, feature, fnFiles])

  const filePath = openFile ?? defaultFile
  const file = p?.files.find((f) => f.path === filePath) ?? null
  const fns = useMemo(() => (p && file ? p.symbols.filter((s) => s.file === file.path && FN_KINDS.has(s.kind)).sort((a, b) => a.start - b.start) : []), [p, file])
  const selLine = sel.line && sel.line.file === filePath ? sel.line.line : null

  const fn: CodeSymbol | null = useMemo(() => {
    if (fnPick && fnPick.file === filePath) {
      const f = fns.find((s) => s.id === fnPick.id)
      if (f) return f
    }
    if (selLine) {
      const inner = fns.filter((s) => selLine >= s.start && selLine <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
      if (inner) return inner
    }
    const near = sel.ranges.find((r) => r.file === filePath)
    if (near) {
      const inner = fns.filter((s) => near.start >= s.start && near.start <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
      if (inner) return inner
    }
    // 기본: 지금 업무에 포함된 함수 → 생성자가 아닌 첫 함수 → 첫 함수
    return fns.find((s) => feature?.chain.includes(s.id)) ?? fns.find((s) => s.kind !== 'constructor') ?? fns[0] ?? null
  }, [fnPick, filePath, fns, selLine, sel.ranges, feature])

  const fnKey = `${filePath}#${fn?.id ?? ''}`
  const flow: SyntaxFlow | null = useMemo(() => (file && fn ? buildSyntaxFlow(file, fn) : null), [file, fn])
  const byId = useMemo(() => new Map(flow?.nodes.map((n) => [n.id, n]) ?? []), [flow])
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

  const usage = useMemo(() => (file ? syntaxUsage(file) : []), [file])
  const bizFeatures = useMemo(() => (p && fn ? p.features.filter((f) => f.chain.includes(fn.id)) : []), [p, fn])

  if (!p) return null

  // ---- 이벤트 ----
  const openPath = (path: string) => { setFnPick(null); st.open(path) }
  const onLineClick = (line: number) => {
    if (!file) return
    setFnPick(null)
    setNodePick(null)
    setTab('line')
    st.pickLine(file.path, line)
  }
  const onNodeClick = (id: string) => {
    const n = byId.get(id)
    if (!n || !file || !fn) return
    setFnPick({ file: file.path, id: fn.id })
    setNodePick({ key: fnKey, id })
    setTab('line')
    st.pick({ ranges: [{ file: file.path, start: n.start, end: n.end }], symbolId: fn.id, label: n.label })
  }
  const chooseFn = (id: string) => {
    const f = fns.find((s) => s.id === id)
    if (!f || !file) return
    setFnPick({ file: file.path, id })
    setNodePick(null)
    st.pick({ ranges: [{ file: file.path, start: f.start, end: f.end }], symbolId: f.id, label: f.name })
  }
  const goLine = (line: number) => {
    if (!file) return
    setFnPick(null)
    setNodePick(null)
    st.open(file.path, line)
    st.pickLine(file.path, line)
  }
  const setPath = (next: string[] | null) => {
    setSim(next ? { key: fnKey, path: next } : null)
    const cur = next ? byId.get(next[next.length - 1]) : null
    if (cur) useV2.setState({ reveal: { line: cur.start, key: Date.now() } })
  }
  const onLayer = (l: LayerStep) => {
    setFnPick(null)
    setNodePick(null)
    setTab('line')
    st.pick({ ranges: l.ranges, symbolId: l.first, label: `${LAYER_INFO[l.layer].title} 계층` })
  }
  const toBiz = (featureId: string) => {
    if (!file || !fn) return
    st.setFeature(featureId)
    st.pick({ ranges: [{ file: file.path, start: fn.start, end: fn.end }], symbolId: fn.id, label: fn.name })
    navigate('/v2/workspace')
  }

  return (
    <div className="app">
      <Topbar tab="syntax">
        {file && <span className="crumb-file">{file.name}</span>}
        {fn && <><span>›</span><b>{fn.name}()</b></>}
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

      <div className="ws-row">
      {!explorerOpen && <ExplorerRail />}
      <Split id="syn-body" className="v1-body" initial={explorerOpen ? [230, 1000] : [1]} min={explorerOpen ? [150, 560] : [560]}>
        {explorerOpen && <Explorer files={p.files} active={filePath} highlight={fnFiles} hint="● 표시: 함수 · 메서드가 있는 파일" onOpen={openPath} />}

        <main className="v1-main">
          <Split id="syn-main" dir="column" className="v1-rows" initial={[62, 38]} min={[200, 150]}>
            <Split id="syn-top" className="v1-split" initial={[1.05, 1]} min={280}>
              <MaxPanel title="① 소스코드" className="panel col">
                <div className="panel-head">① 소스코드 <span className="hint">라인을 누르면 흐름도 단계와 문법 설명이 표시됩니다</span></div>
                <div className="navbar">
                  <span className="path">{file?.path ?? '파일을 선택하세요'}</span>
                  {file && <span className="badge" style={{ background: LAYER_INFO[file.layer].bg, color: LAYER_INFO[file.layer].color }}>{LAYER_INFO[file.layer].title}</span>}
                  {execNode && <span className="simulated">따라가기 {path!.length}단계</span>}
                </div>
                <div className="grow">
                  {file ? <CodeEditor path={`v2/${file.path}`} value={file.content} language={file.language} highlights={highlights} reveal={reveal} onLineClick={onLineClick} />
                    : <div className="empty">왼쪽 탐색기에서 파일을 선택하세요.</div>}
                </div>
              </MaxPanel>

              <MaxPanel title="② 함수 흐름도" className="panel col">
                <div className="panel-head">② 함수 흐름도 <span className="hint">단계를 누르면 해당 코드가 강조됩니다</span></div>
                <div className="syn-fnbar">
                  {fns.length > 0 ? (
                    <select value={fn?.id ?? ''} onChange={(e) => chooseFn(e.target.value)} title="이 파일의 함수 · 메서드">
                      {fns.map((s) => <option key={s.id} value={s.id}>{KIND_LABEL[s.kind] ?? s.kind} · {s.name}() — L{s.start}</option>)}
                    </select>
                  ) : <span className="small muted">이 파일에는 함수 · 메서드가 없습니다</span>}
                  <span style={{ flex: 1 }} />
                  {bizFeatures.slice(0, 2).map((f) => (
                    <button key={f.id} className="btn small" onClick={() => toBiz(f.id)} title="이 함수가 포함된 업무를 업무 학습 화면에서 봅니다">업무 「{f.name}」에서 보기 →</button>
                  ))}
                </div>
                <div className="grow">
                  {flow ? (
                    <FlowCanvas flowKey={fnKey} nodes={flow.nodes} edges={flow.edges} activeIds={activeIds} execId={execNode?.id ?? null} onNodeClick={onNodeClick} />
                  ) : (
                    <div className="empty">함수가 있는 파일(탐색기의 ● 표시)을 열면 그 함수의 실행 구조(조건 · 반복 · 예외 · 반환)를 순서도로 보여줍니다.<br />이 파일은 코드 라인을 눌러 문법 설명을 볼 수 있습니다.</div>
                  )}
                </div>
              </MaxPanel>
            </Split>

            <Split id="syn-bottom" className="v1-bottom" initial={[1.2, 1]} min={280}>
              <MaxPanel title="③ 문법 및 코드 설명" className="panel col">
                <div className="panel-head syn-head">
                  ③ 문법 설명
                  <span className="syn-tabs">
                    <button className={tab === 'line' ? 'on' : ''} onClick={() => setTab('line')}>선택한 코드</button>
                    <button className={tab === 'catalog' ? 'on' : ''} onClick={() => setTab('catalog')}>이 파일의 문법 {usage.length ? `(${usage.length})` : ''}</button>
                  </span>
                </div>
                <div className="explain grow" style={{ overflow: 'auto' }}>
                  {tab === 'line'
                    ? <LineDetail p={p} file={file} node={node} line={selLine} flow={flow} onNode={onNodeClick} />
                    : <Catalog usage={usage} onLine={goLine} current={selLine} />}
                </div>
              </MaxPanel>

              <MaxPanel title="④ 실행 순서 따라가기" className="panel col">
                <div className="panel-head">④ 실행 순서 따라가기 <span className="simulated">모의 실행</span></div>
                {flow ? <Walker flow={flow} byId={byId} path={path} onPath={setPath} onNode={onNodeClick} />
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
  return (
    <div className="syn-doc">
      <div className="sd-name">{doc.name} <span className="badge gray">{doc.group}</span></div>
      <dl>
        <dt>문법</dt><dd>{doc.desc}</dd>
        <dt>업무에서</dt><dd>{doc.role}</dd>
        {!compact && doc.caution && <><dt>실무 주의</dt><dd>{doc.caution}</dd></>}
        {!compact && doc.example && <><dt>예시</dt><dd><pre className="syn-code">{doc.example}</pre></dd></>}
      </dl>
    </div>
  )
}

function LineDetail({ p, file, node, line, flow, onNode }: { p: Project; file: SourceFile | null; node: SNode | null; line: number | null; flow: SyntaxFlow | null; onNode: (id: string) => void }) {
  if (!file) return <div className="empty">파일을 선택하세요.</div>

  if (node) {
    const docId = KIND_DOC[node.kind]
    const doc = docId ? SYNTAX_BY_ID.get(docId) : undefined
    const outs = flow?.edges.filter((e) => e.source === node.id) ?? []
    const lineDocs = syntaxAt(file, node.start).filter((d) => d.id !== doc?.id).slice(0, 3)
    return (
      <>
        <h3><span className="badge warn">{node.type}</span> {node.label} <span className="small muted">L{node.start}{node.end !== node.start ? `-${node.end}` : ''}</span></h3>
        {node.code && <pre className="syn-code">{node.code.split('\n').slice(0, 10).join('\n')}{node.code.split('\n').length > 10 ? '\n…' : ''}</pre>}
        {doc ? <DocBlock doc={doc} /> : NODE_ROLE[node.kind] && <p className="syn-role">{NODE_ROLE[node.kind]}</p>}
        {outs.length > 0 && (
          <div className="syn-next">
            <b>다음 단계</b>
            {outs.map((e) => {
              const t = flow!.nodes.find((n) => n.id === e.target)
              return t && (
                <button key={e.id} className={`chip k-${e.kind}`} onClick={() => onNode(t.id)}>
                  {e.label ? `${e.label} → ` : '→ '}{t.label}
                </button>
              )
            })}
          </div>
        )}
        {lineDocs.map((d) => <DocBlock key={d.id} doc={d} compact />)}
      </>
    )
  }

  if (line) {
    const exp = explainLine(p, file.path, line)
    const docs = syntaxAt(file, line)
    return (
      <>
        <h3>{file.name}:{line} {exp?.auto === false && <span className="badge ok">학습용 설명</span>}</h3>
        <pre className="syn-code">{file.lines[line - 1]?.trim() || '(빈 줄)'}</pre>
        {docs.map((d) => <DocBlock key={d.id} doc={d} />)}
        {exp && !exp.auto && (
          <dl>
            <dt>설명</dt><dd>{exp.title}</dd>
            {exp.syntax && <><dt>사용 문법</dt><dd style={{ whiteSpace: 'pre-line' }}>{exp.syntax}</dd></>}
            {exp.role && <><dt>업무 역할</dt><dd>{exp.role}</dd></>}
            {exp.reason && <><dt>사용 이유</dt><dd>{exp.reason}</dd></>}
            {exp.caution && <><dt>실무 주의</dt><dd>{exp.caution}</dd></>}
          </dl>
        )}
        {exp?.auto && exp.syntax && (
          <dl>
            <dt>코드 읽기</dt><dd style={{ whiteSpace: 'pre-line' }}>{exp.syntax}</dd>
            {exp.role && <><dt>위치</dt><dd>{exp.role}</dd></>}
          </dl>
        )}
        {!docs.length && !exp?.syntax && <div className="muted small">이 줄에서 따로 설명할 문법 항목을 찾지 못했습니다. {exp?.role}</div>}
      </>
    )
  }

  return <div className="empty">코드 라인이나 흐름도 단계를 선택하면 사용한 문법, 업무에서의 역할, 실무 주의점이 표시됩니다.<br />"이 파일의 문법" 탭에서 파일에 쓰인 문법을 모아 볼 수 있습니다.</div>
}

function Catalog({ usage, onLine, current }: { usage: { doc: SyntaxDoc; lines: number[] }[]; onLine: (l: number) => void; current: number | null }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!usage.length) return <div className="empty">이 파일 형식(Java · JS · TS · JSP)이 아니어서 문법 목록을 만들 수 없습니다.</div>
  const groups = [...new Set(usage.map((u) => u.doc.group))]
  return (
    <div className="syn-cat">
      {groups.map((g) => (
        <div key={g}>
          <h4>{g}</h4>
          {usage.filter((u) => u.doc.group === g).map((u) => (
            <div key={u.doc.id} className={`sc-item ${open === u.doc.id ? 'open' : ''}`}>
              <button className="sc-name" onClick={() => setOpen(open === u.doc.id ? null : u.doc.id)}>
                <span>{open === u.doc.id ? '▾' : '▸'} {u.doc.name}</span><span className="small muted">{u.lines.length}곳</span>
              </button>
              <div className="chips">
                {u.lines.slice(0, 24).map((l) => <button key={l} className={`chip ${current === l ? 'on' : ''}`} onClick={() => onLine(l)}>L{l}</button>)}
                {u.lines.length > 24 && <span className="small muted">외 {u.lines.length - 24}곳</span>}
              </div>
              {open === u.doc.id && <DocBlock doc={u.doc} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function Walker({ flow, byId, path, onPath, onNode }: { flow: SyntaxFlow; byId: Map<string, SNode>; path: string[] | null; onPath: (p: string[] | null) => void; onNode: (id: string) => void }) {
  const start = flow.nodes.find((n) => n.kind === 'start')
  if (!path) {
    return (
      <div className="sim">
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
  return (
    <div className="sim">
      <div className="note">
        <b>{path.length}단계 · L{cur.start}</b> — <span className="badge gray">{cur.type}</span> {cur.label}
        {isLoop && loops > 1 && <span className="small muted"> · {loops}번째 확인</span>}
      </div>
      <div className="walk-choices">
        {outs.length === 0 && <span className="badge ok">{cur.kind === 'end' ? '함수 실행 끝' : '이 단계에서 끝납니다'}</span>}
        {outs.length === 1 && <button className="btn small primary" onClick={() => onPath([...path, outs[0].target])}>다음 ▶ {outs[0].label ? <span className="small">({outs[0].label})</span> : null}</button>}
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

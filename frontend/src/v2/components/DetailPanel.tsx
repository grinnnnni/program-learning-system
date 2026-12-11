// 하단 학습 상세: 코드 설명 | 관계 · 이동(Cross-File Navigation) | 개념 연결(Concept Mapping)
import { useMemo, useRef, useState } from 'react'
import Arrow from '../../common/Arrow.tsx'
import Chevron from '../../common/Chevron.tsx'
import MaxPanel from '../../common/MaxPanel.tsx'
import NumIcon from '../../common/NumIcon.tsx'
import Split from '../../common/Split.tsx'
import { CONCEPTS, conceptById, conceptOccurrences, PERSPECTIVE_LABEL } from '../concepts.ts'
import { conceptInView } from '../conceptVisual.ts'
import { explainLine, lineLinks } from '../explain.ts'
import { useV2, VIEW_GROUPS, type Selection } from '../store.ts'
import { LAYER_INFO, type CodeRange, type Feature, type Project } from '../types.ts'
import { fileName, overlaps } from '../views/shared.ts'

const r1 = (file: string, line: number): CodeRange => ({ file, start: line, end: line })

/** 설명 글: 여러 줄(항목 여러 개)이면 목록(li)으로, 한 줄이면 그대로 */
function items(text: string) {
  const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
  if (lines.length < 2) return text
  return <ul className="exp-items">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
}

export default function DetailPanel({ project: p, feature: f }: { project: Project; feature: Feature }) {
  const sel = useV2((s) => s.sel)
  const openFile = useV2((s) => s.openFile)
  const pick = useV2((s) => s.pick)
  const setView = useV2((s) => s.setView)
  const setFeature = useV2((s) => s.setFeature)
  // 「이 개념을 시각화에서 보기」 안내: 연결된 내용이 없거나, 다른 업무로 옮겨 갔을 때
  const [visNote, setVisNote] = useState<{ id: string; text: string } | null>(null)
  const viewName = (v: string) => VIEW_GROUPS.flatMap((g) => g.views).find((x) => x.id === v)?.full ?? v
  const showConcept = (c: (typeof CONCEPTS)[number]) => {
    const rs = occ[c.id]
    if (conceptInView(p, f, c.view, rs)) { setVisNote(null); setView(c.view); return }
    // 현재 업무에 없으면 이 개념이 그 시각화에 나오는 다른 업무로 옮긴다
    const other = p.features.find((x) => x.id !== f.id && conceptInView(p, x, c.view, rs))
    if (!other) { setVisNote({ id: c.id, text: viewName(c.view) + '에는 이 개념과 연결된 내용이 없습니다.' }); return }
    before.current = null
    setFeature(other.id)
    setView(c.view)
    pick({ ranges: rs, conceptId: c.id, label: c.name })
    setVisNote({ id: c.id, text: '현재 업무에는 없어서 「' + other.name + '」 업무로 이동했습니다.' })
  }

  const target = sel.line ?? (sel.ranges[0] && sel.ranges[0].file ? { file: (sel.ranges.find((r) => r.file === openFile) ?? sel.ranges[0]).file, line: (sel.ranges.find((r) => r.file === openFile) ?? sel.ranges[0]).start } : null)
  const exp = useMemo(() => (target ? explainLine(p, target.file, target.line) : null), [p, target?.file, target?.line]) // eslint-disable-line react-hooks/exhaustive-deps
  const links = useMemo(() => (target ? lineLinks(p, target.file, target.line) : null), [p, target?.file, target?.line]) // eslint-disable-line react-hooks/exhaustive-deps
  const occ = useMemo(() => conceptOccurrences(p), [p])
  const flow = p.flows[f.id]
  const bizNodes = target ? flow.nodes.filter((n) => n.ranges.some((r) => overlaps(r, r1(target.file, target.line)))) : []
  const activeConcepts = new Set(sel.conceptId ? [sel.conceptId] : exp?.concepts ?? [])
  const usedConcepts = CONCEPTS.filter((c) => occ[c.id].length > 0)

  // 개념 카드: 한 번 누르면 열고(코드에서 쓰인 곳 강조), 다시 누르면 닫고 누르기 전 선택 · 파일 위치로 되돌린다
  const before = useRef<{ sel: Selection; openFile: string | null; line: number } | null>(null)
  const toggleConcept = (id: string, name: string) => {
    const st = useV2.getState()
    if (st.sel.conceptId === id) {
      const b = before.current
      before.current = null
      useV2.setState(b
        ? { sel: b.sel, openFile: b.openFile, reveal: { line: b.line, key: Date.now() } }
        : { sel: { ...st.sel, ranges: [], conceptId: null, label: null } })
      return
    }
    if (!st.sel.conceptId) {
      const line = st.sel.line?.line ?? st.sel.ranges.find((r) => r.file === st.openFile)?.start ?? st.reveal?.line ?? 1
      before.current = { sel: st.sel, openFile: st.openFile, line }
    }
    pick({ ranges: occ[id], conceptId: id, label: name })
  }

  return (
    <MaxPanel title="학습 상세 (설명 · 이동 · 개념)" as="div" className="panel detail-wrap">
    <Split id="ws-detail" className="detail-grid" initial={[1.25, 1, 1]} min={200}>
      {/* 1. 코드 설명 */}
      <div>
        <div className="panel-head">코드 설명 {exp?.auto ? <span className="badge gray">규칙 기반 자동 설명</span> : exp ? <span className="badge ok">학습용 설명</span> : null}</div>
        {exp && target ? (
          <div className="explain">
            <h3>
              {exp.title}
              <span className="small muted mono">{fileName(target.file)}:{exp.start}{exp.end !== exp.start ? `-${exp.end}` : ''}</span>
            </h3>
            <dl>
              {exp.syntax && <><dt>문법</dt><dd>{items(exp.syntax)}</dd></>}
              {exp.role && <><dt>업무상 역할</dt><dd>{items(exp.role)}</dd></>}
              {exp.reason && <><dt>사용 이유</dt><dd>{items(exp.reason)}</dd></>}
              {exp.result && <><dt>실행 결과</dt><dd>{items(exp.result)}</dd></>}
              {exp.alternative && <><dt>대체 구현</dt><dd><code>{exp.alternative}</code></dd></>}
              {exp.caution && <><dt>실무 주의</dt><dd>{items(exp.caution)}</dd></>}
              {!!exp.concepts?.length && <><dt>관련 개념</dt><dd className="chips">{exp.concepts.map((c) => <button key={c} className="chip concept" onClick={() => pick({ ranges: occ[c], conceptId: c, label: conceptById(c)?.name })}>{conceptById(c)?.name}</button>)}</dd></>}
            </dl>
          </div>
        ) : sel.label ? (
          <div className="explain"><h3>{sel.label}</h3><div className="muted small">연결된 코드 {sel.ranges.length}곳이 강조되었습니다. 코드 라인을 클릭하면 상세 설명이 표시됩니다.</div></div>
        ) : (
          <div className="empty">코드 라인을 클릭하거나 시각화 요소를 선택하면 문법 · 업무상 역할 · 사용 이유가 표시됩니다.<br /><span className="small">Ctrl + 클릭: 호출 대상 파일로 바로 이동</span></div>
        )}
      </div>

      {/* 2. 관계 · 이동 */}
      <div>
        <div className="panel-head">관계 · 파일 간 이동 <span className="hint">Cross-File Navigation</span></div>
        <div className="rel-list">
          {sel.ranges.length > 1 && (
            <div>
              <h5>선택한 요소와 연결된 코드 ({sel.ranges.length}곳)</h5>
              <div className="chips">{sel.ranges.map((r, i) => <button key={i} className="chip" onClick={() => pick({ ...sel, focus: r, ranges: sel.ranges })}>{fileName(r.file)}:{r.start}{r.end !== r.start ? `-${r.end}` : ''}</button>)}</div>
            </div>
          )}
          {links && links.callees.length > 0 && (
            <div>
              <h5>이 줄에서 호출 <Arrow /> 이동</h5>
              <div className="chips">{links.callees.map((c, i) => (
                <button key={i} className="chip" onClick={() => pick({ ranges: [{ file: c.target.file, start: c.target.start, end: c.target.end }], symbolId: c.target.id })}>
                  <Arrow /> {c.target.kind === 'sql' ? `SQL ${c.target.name}` : c.target.kind === 'table' ? `테이블 ${c.target.name}`
                    : c.target.http ? `HTTP ${c.target.http.method} ${c.target.http.path}`
                    : c.target.kind === 'component' ? `<${c.target.name} />` : `${c.target.id.split('#').pop()}()`}
                  <span className="muted">{fileName(c.target.file)}</span>
                </button>
              ))}</div>
              {links.callees.some((c) => c.call.via) && <div className="small muted" style={{ marginTop: 4 }}>인터페이스 타입으로 호출하지만 실제로는 주입된 구현체가 실행됩니다.</div>}
            </div>
          )}
          {links && links.deps.length > 0 && (
            <div>
              <h5>구조적 관계 (이 줄)</h5>
              <div className="chips">{links.deps.map((d, i) => {
                const t = d.target ?? p.symbols.find((s) => s.id === d.dep.to)
                const bean = p.beans.find((b) => b.id === d.dep.to)
                const r = t?.file ? { file: t.file, start: t.start, end: t.end } : bean?.registeredAt
                return (
                  <button key={i} className="chip" disabled={!r} onClick={() => r && pick({ ranges: [r], symbolId: t?.id })}>
                    {d.dep.type}{d.dep.injection ? `(${d.dep.injection})` : ''} <Arrow /> {t?.name ?? bean?.type ?? d.dep.to}
                  </button>
                )
              })}</div>
            </div>
          )}
          {links?.symbol && links.callers.length > 0 && (
            <div>
              <h5>{links.symbol.name}() 을(를) 호출하는 곳 <Arrow dir="left" /> 이동</h5>
              <div className="chips">{links.callers.map((c, i) => (
                <button key={i} className="chip" onClick={() => pick({ ranges: [r1(c.source.file, c.call.line)], symbolId: c.source.id })}>
                  <Arrow dir="left" /> {c.source.kind === 'jsfunction' ? `${c.source.name}()` : c.source.id.split('#').pop()} <span className="muted">{fileName(c.source.file)}:{c.call.line}</span>
                </button>
              ))}</div>
            </div>
          )}
          {bizNodes.length > 0 && (
            <div>
              <h5>이 코드가 담당하는 업무 단계</h5>
              <div className="chips">{bizNodes.map((n) => <button key={n.id} className="chip" onClick={() => { setView('business'); pick({ ranges: n.ranges, nodeId: n.id, label: n.label }) }}>{n.label}</button>)}</div>
            </div>
          )}
          {target && (
            <div>
              <h5>다른 관점에서 보기</h5>
              <div className="chips">
                <button className="chip" onClick={() => setView('business')}><NumIcon n={1} plain />업무 흐름</button>
                <button className="chip" onClick={() => setView('sequence')}><NumIcon n={2} plain />호출 시퀀스</button>
                <button className="chip" onClick={() => setView('timeline')}><NumIcon n={2} plain />실행 타임라인</button>
                <button className="chip" onClick={() => setView('di')}><NumIcon n={3} plain />의존 관계</button>
                <button className="chip" onClick={() => setView('arch')}><NumIcon n={3} plain />아키텍처</button>
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>{LAYER_INFO[p.files.find((x) => x.path === target.file)?.layer ?? 'OTHER'].title} 계층 · {fileName(target.file)}:{target.line}</div>
            </div>
          )}
          {!target && <div className="muted small">코드나 시각화 요소를 선택하면 호출 대상, 호출하는 곳, 주입 관계로 바로 이동할 수 있습니다.</div>}
        </div>
      </div>

      {/* 3. 개념 연결 */}
      <div>
        <div className="panel-head">개념 연결 <span className="hint">Concept Mapping</span></div>
        <div className="concept-list">
          {usedConcepts.map((c) => {
            const on = activeConcepts.has(c.id)
            const open = sel.conceptId === c.id
            return (
              <div key={c.id} className={`concept-card ${on ? 'active' : ''} ${open ? 'open' : ''}`}>
                <button style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }} aria-expanded={open}
                  title={open ? '다시 누르면 닫고 원래 선택으로 돌아갑니다' : '누르면 설명을 열고 코드에서 쓰인 곳을 강조합니다'} onClick={() => toggleConcept(c.id, c.name)}>
                  <div className="cn"><Chevron open={open} /> {c.name} <span className="badge gray">{PERSPECTIVE_LABEL[c.perspective]}</span> <span className="small muted">{occ[c.id].length}곳</span></div>
                  <div className="cd">{c.summary}</div>
                </button>
                {open && (
                  <>
                    <div className="cd" style={{ color: 'var(--text)', marginTop: 4 }}>{c.detail}</div>
                    <div className="occ">
                      {occ[c.id].slice(0, 8).map((r, i) => (
                        <button key={i} onClick={() => pick({ ranges: occ[c.id], conceptId: c.id, label: c.name, focus: r })}>
                          {fileName(r.file)}:{r.start} · {p.files.find((x) => x.path === r.file)?.lines[r.start - 1]?.trim().slice(0, 40)}
                        </button>
                      ))}
                    </div>
                    <button className="btn small" style={{ marginTop: 6 }} onClick={() => showConcept(c)}>이 개념을 시각화에서 보기 <Arrow /></button>
                    {visNote?.id === c.id && <div className="concept-novis" role="status">{visNote.text}</div>}
                  </>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </Split>
    </MaxPanel>
  )
}

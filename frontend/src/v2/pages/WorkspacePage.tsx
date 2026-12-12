// 코드 탐색 화면 (3분할): 탐색기 + 코드 | 시각화(세 관점 전환) | 하단 학습 상세
import { useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import CodeEditor, { type Highlight } from '../../common/CodeEditor.tsx'
import MaxPanel from '../../common/MaxPanel.tsx'
import Arrow from '../../common/Arrow.tsx'
import HomeIcon from '../../common/HomeIcon.tsx'
import { useHoverTip } from '../../common/HoverTip.tsx'
import Split from '../../common/Split.tsx'
import Topbar from '../../common/Topbar.tsx'
import DetailPanel from '../components/DetailPanel.tsx'
import IdentBar, { useIdent } from '../components/IdentBar.tsx'
import Explorer, { ExplorerRail, MobileExplorer } from '../components/Explorer.tsx'
import { useMobile } from '../../common/useMobile.ts'
import SearchBox from '../components/SearchBox.tsx'
import LayerBar, { type LayerStep } from '../components/LayerBar.tsx'
import { fileName, type PickTarget } from '../views/shared.ts'
import { featureAt, lineLinks } from '../explain.ts'
import { scenariosOf } from '../autoScenario.ts'
import { useV2 } from '../store.ts'
import ModeGate from '../components/ModeGate.tsx'
import { LAYER_INFO } from '../types.ts'
import { PerspectiveBar, ViewHost } from '../views/ViewHost.tsx'
import { PROJECT_ONLY, useProjectFeature } from './useProject.ts'
import { braceBlocks, selectBlock } from '../codeBlocks.ts'
import { fileFunctions } from '../fnIndex.ts'
import { isTopSymbol } from '../syntaxFlow.ts'

/** 업무 학습: 문법 학습과 따로 코드 위치를 기억한다 */
export default function WorkspacePage() {
  return <ModeGate mode="biz"><WorkspaceScreen /></ModeGate>
}

function WorkspaceScreen() {
  const { project: p, feature: f } = useProjectFeature()
  const st = useV2()
  const { sel, openFile, reveal, view, scenarioId, step, history, histIdx, explorerOpen } = st
  const navigate = useNavigate()
  const layerTip = useHoverTip('문법 학습으로 이동', 'right')
  const homeTip = useHoverTip('메인화면으로 이동', 'right')
  const mobile = useMobile()
  const showExp = explorerOpen && !mobile
  // 업무 계층 단계 → 문법 학습 탭에서 그 단계의 코드 · 함수 흐름 보기
  const onViewPick = (t: PickTarget) => {
    st.pick(t)
    if (t.toSyntax) { st.carryNav(); navigate('/v2/syntax') }
  }
  // 업무 계층 단계 → 업무 학습에 머물며 업무 흐름도에서 그 계층의 단계를 강조
  const onLayer = (l: LayerStep) => {
    st.pick({ ranges: l.ranges, symbolId: l.first, label: `${LAYER_INFO[l.layer].title} 계층` })
    st.setView('business')
  }

  // 처음 들어왔을 때 열린 파일이 없으면 업무의 진입점(Controller)을 연다
  useEffect(() => {
    if (!p || openFile) return
    const entry = f ? p.symbols.find((s) => s.id === f.entry) : undefined
    const file = entry?.file ?? p.files[0]?.path
    if (file) st.open(file, entry?.start ?? 1)
  }, [p, f, openFile]) // eslint-disable-line react-hooks/exhaustive-deps

  const file = p?.files.find((x) => x.path === openFile) ?? null
  const ident = useIdent(p, file)
  // 줄을 누르면 그 줄을 감싸는 { } 블록을 한 묶음으로 고른다 (문법 학습과 같은 규칙)
  const blocks = useMemo(() => (file ? braceBlocks(file.content) : []), [file])
  const fnRanges = useMemo(() => {
    if (!p || !file) return []
    const ff = fileFunctions(p, file)
    return [...ff.visible, ...ff.locals].map((s) => ({ start: s.start, end: s.end, top: isTopSymbol(s) }))
  }, [p, file])
  const chainFiles = useMemo(() => new Set(f && p ? f.chain.map((id) => p.symbols.find((s) => s.id === id)?.file).filter(Boolean) as string[] : []), [p, f])

  const execStep = useMemo(() => {
    if (!p || !f || step === null || !scenarioId) return null
    return scenariosOf(p, f).find((s) => s.id === scenarioId)?.steps[step] ?? null
  }, [p, f, scenarioId, step])

  const highlights: Highlight[] = useMemo(() => {
    if (!file) return []
    const hs: Highlight[] = sel.ranges.filter((r) => r.file === file.path).map((r) => ({ start: r.start, end: r.end, kind: sel.conceptId ? 'concept' : 'range' }))
    if (execStep && execStep.file === file.path) hs.push({ start: execStep.line, end: execStep.line, kind: 'exec' })
    return hs
  }, [sel, file, execStep])

  if (!p) return null

  const onLineClick = (line: number, opts: { ctrl: boolean; column: number }) => {
    if (!file) return
    // Ctrl+클릭은 이동하기 전에 누른 줄(블록)을 먼저 골라 둔다 → ◀ 로 돌아오면 그 블록 강조가 되살아난다
    if (opts.ctrl) selectAt(line)
    if (ident.onClick(line, opts.column, opts.ctrl)) return
    if (opts.ctrl) {
      const target = lineLinks(p, file.path, line).callees[0]?.target
      if (target?.file) { st.pick({ ranges: [{ file: target.file, start: target.start, end: target.end }], symbolId: target.id }); return }
    }
    // 다른 업무 기능에 속한 코드면 그 기능으로 바꿔서 업무 흐름도 · Call Flow 등에서 강조되게 한다
    const g = featureAt(p, file.path, line, f)
    if (g && g.id !== f?.id) st.setFeature(g.id)
    selectAt(line)
  }
  /** 줄 선택 + 블록 강조 */
  const selectAt = (line: number) => {
    if (!file) return
    st.pickLine(file.path, line)
    const b = selectBlock(blocks, file.lines, line, fnRanges)
    if (b) {
      const cur = useV2.getState().sel
      useV2.setState({ sel: { ...cur, ranges: [{ file: file.path, start: b.start, end: b.end }], label: `L${b.start}-${b.end} 블록` } })
    }
  }
  // 검색 결과 → 그 파일 · 줄 (그 코드가 속한 업무 기능으로 바꿔 업무 흐름도 등에서 강조)
  const onSearchGo = (path: string, line: number, select: boolean) => {
    const g = featureAt(p, path, select ? line : null, f)
    if (g && g.id !== f?.id) st.setFeature(g.id)
    st.open(path, line)
    if (select) st.pickLine(path, line)
  }
  const openFromTree = (path: string) => {
    const g = featureAt(p, path, null, f)
    if (g && g.id !== f?.id) st.setFeature(g.id)
    st.open(path)
  }
  // 선택한 줄이 어느 업무 기능에도 속하지 않을 때 안내
  const outside = !!(sel.line && f && !featureAt(p, sel.line.file, sel.line.line, f))

  const currentLayer = file?.layer

  return (
    <div className="app">
      <Topbar tab="biz" right={<>
        <Link className="btn small back-link" to="/v2/overview" aria-label="메인화면으로 이동" {...homeTip.handlers}><HomeIcon />메인화면</Link>
        {homeTip.tip}
        {mobile && <MobileExplorer files={p.files} active={openFile} highlight={chainFiles} hint="● 표시: 현재 업무에 포함된 파일" onOpen={openFromTree} />}
      </>}>
        <b title={f?.http ? `${f.http.method} ${f.http.path}` : undefined}>{f?.name ?? '코드 탐색'}</b>
        {f?.http && <span className="mono small crumb-sub">{f.http.method} {f.http.path}</span>}
      </Topbar>

      {f ? (
        <LayerBar project={p} feature={f} current={currentLayer} hint="누르면 업무 흐름도에서 이 계층의 단계를 강조합니다" onPick={onLayer}>
          <SearchBox project={p} onGo={onSearchGo} />
        </LayerBar>
      ) : (
        <div className="ws-layers"><span style={{ flex: 1 }} /><SearchBox project={p} onGo={onSearchGo} /></div>
      )}

      <Split id="ws-body" dir="column" className="ws-body" initial={[70, 30]} min={[220, 110]}>
        <div className="ws-row">
        {!explorerOpen && !mobile && <ExplorerRail />}
        <Split id="ws-top-v2" className="ws-top" initial={showExp ? [180, 460, 760] : [460, 760]} min={showExp ? [130, 300, 280] : [300, 280]}>
          {showExp && <Explorer files={p.files} active={openFile} highlight={chainFiles} hint="● 표시: 현재 업무에 포함된 파일" onOpen={openFromTree} />}

          <MaxPanel title="코드" className="panel col">
            <div className="navbar">
              <button className="btn small ghost hist-btn" disabled={histIdx <= 0} onClick={st.back} aria-label="이전 위치로"
                title={histIdx > 0 ? `뒤로: ${fileName(history[histIdx - 1].file)}:${history[histIdx - 1].line}` : '뒤로 (이동 이력 없음)'}>◀</button>
              <button className="btn small ghost hist-btn" disabled={histIdx >= history.length - 1} onClick={st.forward} aria-label="다음 위치로"
                title={histIdx < history.length - 1 ? `앞으로: ${fileName(history[histIdx + 1].file)}:${history[histIdx + 1].line}` : '앞으로 (이동 이력 없음)'}>▶</button>
              <span className="path">{file?.path ?? '파일을 선택하세요'}</span>
              {file && <button className="badge layer-go" {...layerTip.handlers} style={{ background: LAYER_INFO[file.layer].bg, color: LAYER_INFO[file.layer].color }} onClick={() => { st.carryNav(); navigate('/v2/syntax') }} aria-label="문법 학습으로 이동">{LAYER_INFO[file.layer].title} <Arrow /></button>}
              {file && layerTip.tip}
              {execStep && <span className="simulated">모의 실행 {step! + 1}단계</span>}
            </div>
            {ident.info && <IdentBar info={ident.info} onGo={ident.goDef} onClose={ident.clear} />}
            <div className="grow">
              {file ? (
                <CodeEditor path={`v2/${file.path}`} value={file.content} language={file.language} highlights={highlights} reveal={reveal} onLineClick={onLineClick} marks={ident.marks} onGoDef={ident.goDef} linkAt={ident.linkAt} />
              ) : <div className="empty">왼쪽 탐색기에서 파일을 선택하세요.</div>}
            </div>
          </MaxPanel>

          <MaxPanel title="시각화" className="panel col">
            {f ? (
              <>
                <PerspectiveBar view={view} onChange={st.setView} compact />
                {outside && (
                  <div className="warnbox" style={{ margin: '6px 8px 0' }}>
                    선택한 코드({fileName(sel.line!.file)}:{sel.line!.line})는 분석된 업무 기능의 실행 경로에 없습니다. 「전체 구조도」에서 이 파일의 위치와 관계를 확인하세요.
                  </div>
                )}
                <div className="grow" style={{ display: 'flex', flexDirection: 'column', overflow: view === 'arch' ? 'auto' : 'hidden' }}>
                  <ViewHost view={view} project={p} feature={f} mode="panel" onPick={onViewPick} />
                </div>
              </>
            ) : (
              <div className="grow" style={{ display: 'flex', flexDirection: 'column' }}>
                <ViewHost view="project" project={p} feature={PROJECT_ONLY} mode="panel" onPick={st.pick} />
              </div>
            )}
          </MaxPanel>
        </Split>
        </div>

        {f ? <DetailPanel project={p} feature={f} /> : <div className="panel empty">업무 기능이 없습니다.</div>}
      </Split>
    </div>
  )
}

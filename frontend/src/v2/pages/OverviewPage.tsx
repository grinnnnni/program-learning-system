// 업무 구조 화면: 코드를 넣으면 가장 먼저 보이는 화면.
// 업무 기능을 고르면 계층 구조(View → Controller → Service → Mapper → DB)가 표시되고,
// 세 관점의 분석도(업무 흐름 / 실행 흐름 / 구조적 관계)로 바로 전환할 수 있다. 요소를 누르면 코드 3분할 화면으로 이동한다.
import { useEffect } from 'react'
import MaxPanel from '../../common/MaxPanel.tsx'
import NumIcon from '../../common/NumIcon.tsx'
import Arrow from '../../common/Arrow.tsx'
import Split from '../../common/Split.tsx'
import Topbar from '../../common/Topbar.tsx'
import { useV2 } from '../store.ts'
import ModeGate from '../components/ModeGate.tsx'
import type { ViewId } from '../concepts.ts'
import { PerspectiveBar, ViewHost } from '../views/ViewHost.tsx'
import type { PickTarget } from '../views/shared.ts'
import { PROJECT_ONLY, useProjectFeature } from './useProject.ts'
import { fileName, selOverlaps } from '../views/shared.ts'

const DIAGRAMS: { view: ViewId; k: string; color: string; title: string; desc: string }[] = [
  { view: 'project', k: '③ 구조적 관계', color: '#7c3aed', title: '프로젝트 전체 구조도', desc: '모든 파일과 파일 간 의존(주입·구현·매핑·요청)을 계층별로 탐색' },
  { view: 'sequence', k: '② 실행 흐름', color: '#15803d', title: '실행 흐름 추적 (Call Flow)', desc: 'Client → Controller → Service → Mapper → DB 호출과 반환 순서' },
  { view: 'di', k: '③ 구조적 관계', color: '#7c3aed', title: '의존 관계 시각화 (IoC · DI)', desc: '설정 → IoC 컨테이너 → Bean 생성 → 의존성 주입' },
  { view: 'business', k: '① 업무 흐름', color: '#b45309', title: '업무 흐름도', desc: '요청이 어떤 업무 규칙(조건 · 거절 · 저장)을 거치는가' },
  { view: 'timeline', k: '② 실행 흐름', color: '#15803d', title: '실행 타임라인', desc: '한 줄씩 실행하며 호출 스택과 변수 값 변화를 추적 (모의 실행)' },
]

/** 메인화면: 고른 요소는 업무 학습에서 이어 보므로 업무 학습의 코드 위치를 쓴다 */
export default function OverviewPage() {
  return <ModeGate mode="biz"><OverviewScreen /></ModeGate>
}

function OverviewScreen() {
  const { project: p, feature: f } = useProjectFeature()
  // 메인화면은 자기 분석도 · 업무 기능을 따로 기억한다 (업무 학습에서 바꿔도 돌아오면 떠나기 전 그대로)
  const view = useV2((s) => s.ovView)
  const setOvView = useV2((s) => s.setOvView)
  const setView = useV2((s) => s.setView)
  const featureId = useV2((s) => s.featureId)
  const ovFeatureId = useV2((s) => s.ovFeatureId)
  const setFeature = (id: string) => { useV2.setState({ ovFeatureId: id }); useV2.getState().setFeature(id) }
  const pick = useV2((s) => s.pick)
  const sel = useV2((s) => s.sel)
  useEffect(() => {
    if (ovFeatureId && ovFeatureId !== featureId) useV2.getState().setFeature(ovFeatureId)
    // 어떤 길로 떠나든(요소 클릭 · 상단 탭 · 버튼) 떠날 때의 업무 기능을 기억한다
    return () => { const id = useV2.getState().featureId; if (id) useV2.setState({ ovFeatureId: id }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return null

  /** 메인화면에서 누른 요소: 화면은 옮기지 않고 선택만 해 둔다.
   *  상단의 업무 학습 · 문법 학습 탭으로 가면 이 선택(코드 위치 · 분석도)이 그대로 열린다. */
  const onPick = (t: PickTarget, workView: ViewId = view) => {
    setView(workView)
    pick(t)
    useV2.getState().carryNav() // 문법 학습 탭으로 가도 이 선택을 가져간다
  }
  const flow = f ? p.flows[f.id] : null
  // 왼쪽에서 고른 카드 · 메서드(또는 오른쪽에서 고른 단계)에 해당하는 업무 단계는 회색으로 표시
  const stepOn = (n: { id: string; ranges: { file: string; start: number; end: number }[] }) =>
    sel.nodeId ? sel.nodeId === n.id : sel.ranges.length > 0 && n.ranges.some((r) => selOverlaps(sel, r))

  return (
    <div className="app">
      <Topbar tab={null}>
        <b>{f?.name ?? '전체 구조'}</b>
        {f?.http && <span className="mono small crumb-sub">{f.http.method} {f.http.path}</span>}
      </Topbar>
      {/* 업무 구조 화면: 파일 탐색기(Project Explorer) 없이 업무 기능 목록 + 구조 시각화만 */}
      <Split id="ov-body-v2" className="ov-body" initial={[180, 1000]} min={[150, 480]}>
        <aside className="ov-side">
          <h4>업무 기능 ({p.features.length})</h4>
          {p.features.map((x) => (
            <button key={x.id} className={`feature-item ${x.id === f?.id ? 'active' : ''}`} onClick={() => setFeature(x.id)}>
              <span className="fname">
                {x.name}
                {p.flows[x.id]?.generated ? <span className="badge warn">추정</span> : <span className="badge ok">작성됨</span>}
              </span>
              {x.http && <span className="fhttp">{x.http.method} {x.http.path}</span>}
              {x.description && <span className="small muted">{x.description}</span>}
            </button>
          ))}
          {p.warnings.map((w, i) => <div key={i} className="warnbox">{w}</div>)}
          <h4 style={{ marginTop: 16 }}>프로젝트</h4>
          {!!p.stacks?.length && <div className="stack-chips">{p.stacks.map((s) => <span key={s} className="badge gray">{s}</span>)}</div>}
          <div className="small muted" style={{ padding: '6px 6px 0', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span>파일 {p.files.length}개 · 심볼 {p.symbols.filter((s) => s.kind !== 'file').length}개</span>
            <span>호출 관계 {p.calls.length} · 구조 관계 {p.deps.length} · Bean {p.beans.length}</span>
            <span>출처: {({ sample: '샘플 프로젝트', upload: '폴더 업로드', zip: 'ZIP', github: 'GitHub', paste: '붙여넣기' } as Record<string, string>)[p.source] ?? p.source}</span>
            <span>분석: {p.engine === 'server' ? 'Tree-sitter AST (서버)' : '규칙 기반 (브라우저)'}</span>
          </div>
        </aside>

        <MaxPanel as="main" title="분석도" className="ov-main">
          {f ? (
            <>
              <PerspectiveBar view={view} onChange={setOvView} />
              {view === 'arch' ? (
                <div className="ov-content">
                  <div className="layer-wrap">
                    <ViewHost view="arch" project={p} feature={f} mode="full" onPick={onPick} />
                    <div className="goto-grid">
                      {flow && (
                        <div className="panel steps-panel">
                          <div className="panel-head">{f.name} 업무 단계 {flow.generated ? <span className="badge warn">자동 추정</span> : <span className="badge ok">작성됨</span>}</div>
                          <div className="steps-list">
                            {flow.nodes.filter((n) => n.type !== 'END').map((n, i) => (
                              <button key={n.id} className={`step-row ${stepOn(n) ? 'on' : ''}`} onClick={() => onPick({ ranges: n.ranges, nodeId: n.id, label: n.label }, 'business')}>
                                <span className="sn">{i + 1}</span>
                                <span style={{ flex: 1 }}>
                                  {n.label}
                                  <span className="small muted"> · {[...new Set(n.ranges.map((r) => fileName(r.file)))].slice(0, 2).join(', ')}</span>
                                </span>
                                <span className="small muted">{n.type}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="small muted" style={{ fontWeight: 600, marginTop: 4 }}>이 업무를 다른 분석도로 보기</div>
                      {DIAGRAMS.map((d) => (
                        <button key={d.view} className="goto-card" onClick={() => setOvView(d.view)}>
                          <span className="badge gray gc-k"><NumIcon n={'①②③'.indexOf(d.k[0]) + 1} plain />{d.k.replace(/^[①②③]s*/, '')}</span>
                          <span className="gc-t">{d.title} <Arrow /></span>
                          <span className="gc-d">{d.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="ov-content full">
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: '#fff' }}>
                    <ViewHost view={view} project={p} feature={f} mode="full" onPick={onPick} />
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="ov-content full" style={{ flexDirection: 'column' }}>
              <div className="warnbox" style={{ margin: 10 }}>업무 기능(서버 요청 매핑 · API 호출 · 최상위 컴포넌트)을 찾지 못해 프로젝트 전체 구조만 표시합니다.</div>
              <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
                <ViewHost view="project" project={p} feature={PROJECT_ONLY} mode="full" onPick={onPick} />
              </div>
            </div>
          )}
        </MaxPanel>
      </Split>
    </div>
  )
}

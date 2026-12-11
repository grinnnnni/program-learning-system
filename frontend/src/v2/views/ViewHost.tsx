import type { ViewId } from '../concepts.ts'
import NumIcon from '../../common/NumIcon.tsx'
import { VIEW_GROUPS, groupOf } from '../store.ts'
import ArchView from './ArchView.tsx'
import BusinessView from './BusinessView.tsx'
import DiView from './DiView.tsx'
import ProjectGraphView from './ProjectGraphView.tsx'
import SequenceView from './SequenceView.tsx'
import TimelineView from './TimelineView.tsx'
import type { ViewProps } from './shared.ts'

export function ViewHost({ view, ...props }: ViewProps & { view: ViewId }) {
  switch (view) {
    case 'business': return <BusinessView {...props} />
    case 'sequence': return <SequenceView {...props} />
    case 'timeline': return <TimelineView {...props} />
    case 'arch': return <ArchView {...props} />
    case 'di': return <DiView {...props} />
    case 'project': return <ProjectGraphView {...props} />
  }
}

/** 세 관점(업무 흐름 / 실행 흐름 / 구조적 관계) 전환 바 */
export function PerspectiveBar({ view, onChange, compact }: { view: ViewId; onChange: (v: ViewId) => void; compact?: boolean }) {
  const g = groupOf(view)
  return (
    <>
      <div className={`persp-bar ${compact ? 'compact' : ''}`} role="tablist" aria-label="세 관점 전환">
        {VIEW_GROUPS.map((grp, gi) => (
          <div key={grp.id} className={`persp ${grp.id}`} title={`${grp.title} — ${grp.question}`}>
            <span className="ptitle"><NumIcon n={gi + 1} />{grp.short.replace(/^[①②③④⑤]s*/, '')}</span>
            <span className="pbtns">
              {grp.views.map((v) => (
                <button key={v.id} role="tab" aria-selected={view === v.id} className={`pbtn ${view === v.id ? 'active' : ''}`} onClick={() => onChange(v.id)} title={v.full}>
                  {v.label}
                </button>
              ))}
            </span>
          </div>
        ))}
      </div>
      <div className="persp-q">
        <span className="badge gray"><NumIcon n={VIEW_GROUPS.indexOf(g) + 1} plain />{g.title.replace(/^[①②③④⑤]s*/, '')}</span>
        <b>{g.question}</b>
        {!compact && <span>· 세 관점은 서로 다른 그림으로 표현하고, 선택한 코드와 요소만 관점 사이에서 이어집니다.</span>}
      </div>
    </>
  )
}

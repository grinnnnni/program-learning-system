// Architecture Visualizer: 하나의 업무가 View → Controller → Service → Mapper → DB 계층을 어떻게 지나는지 (구조적 관계)
import { Fragment, useMemo, type CSSProperties } from 'react'
import Arrow from '../../common/Arrow.tsx'
import LayerIcon from '../components/LayerIcon.tsx'
import { useV2 } from '../store.ts'
import { LAYER_INFO, MAIN_LAYERS, type CodeRange, type CodeSymbol, type Layer } from '../types.ts'
import { fileName, selOverlaps, type ViewProps } from './shared.ts'

const LINK_LABEL: Record<string, string> = {
  'VIEW>CONTROLLER': '사용자 입력 및 AJAX 요청',
  'VIEW>CLIENT': '이벤트 핸들러가 API 함수 호출',
  'CLIENT>CONTROLLER': 'HTTP 요청 (fetch / axios)',
  'CONTROLLER>SERVICE': '서비스 호출',
  'SERVICE>MAPPER': '데이터 접근 요청',
  'MAPPER>DATABASE': 'SQL 실행',
  'CONTROLLER>VIEW': '화면 응답 (JSP 렌더링)',
}

export default function ArchView({ project: p, feature: f, mode, onPick }: ViewProps) {
  const sel = useV2((s) => s.sel)
  const byId = useMemo(() => new Map(p.symbols.map((s) => [s.id, s])), [p])

  const layers = useMemo(() => {
    const m = new Map<Layer, CodeSymbol[]>()
    for (const id of f.chain) {
      const s = byId.get(id)
      if (!s) continue
      const layer: Layer = s.kind === 'table' ? 'DATABASE' : s.layer
      if (!MAIN_LAYERS.includes(layer)) continue
      if (!m.has(layer)) m.set(layer, [])
      m.get(layer)!.push(s)
    }
    return MAIN_LAYERS.filter((l) => m.has(l)).map((l) => ({ layer: l, syms: m.get(l)! }))
  }, [f, byId])

  const linkDetail = (from: Layer, to: Layer): string => {
    const fromIds = new Set(layers.find((x) => x.layer === from)?.syms.map((s) => s.id))
    const toIds = new Set(layers.find((x) => x.layer === to)?.syms.map((s) => s.id))
    const cs = p.calls.filter((c) => fromIds.has(c.from) && toIds.has(c.to))
    if (to === 'CONTROLLER' && (from === 'VIEW' || from === 'CLIENT')) {
      const ep = cs.map((c) => byId.get(c.to)?.http).find(Boolean)
      return ep ? `${ep.method} ${ep.path}` : f.http ? `${f.http.method} ${f.http.path}` : ''
    }
    if (to === 'DATABASE') return [...new Set(cs.map((c) => byId.get(c.from)?.sqlType + ' ' + c.to.replace('table:', '')))].join(', ')
    return [...new Set(cs.map((c) => `${byId.get(c.to)?.name}()`))].join(', ')
  }

  const rangesOf = (syms: CodeSymbol[]): CodeRange[] => syms.filter((s) => s.file).map((s) => ({ file: s.file, start: s.start, end: s.kind === 'file' ? Math.min(s.end, s.start + 20) : s.end }))
  const compact = mode === 'panel'

  return (
    <div className="panel layer-stack" style={compact ? { border: 'none', borderRadius: 0, padding: 10 } : undefined}>
      <div className="ls-head">
        <span>{f.name} 업무</span>
        <span className="badge v2">전체 프로젝트</span>
      </div>
      {layers.map(({ layer, syms }, i) => {
        const info = LAYER_INFO[layer]
        const files = [...new Set(syms.filter((s) => s.file).map((s) => fileName(s.file)))]
        const methods = syms.filter((s) => s.kind !== 'file' && s.kind !== 'table')
        const active = rangesOf(syms).some((r) => selOverlaps(sel, r))
        const next = layers[i + 1]
        return (
          <Fragment key={layer}>
            <div
              role="button"
              tabIndex={0}
              className={`layer-card ${active ? 'active' : ''}`}
              style={{ background: info.bg, cursor: 'pointer', '--neon': info.neon } as CSSProperties}
              title="누르면 이 단계의 코드를 강조합니다"
              onClick={() => onPick({ ranges: rangesOf(syms), symbolId: syms[0]?.id, label: `${info.title} 계층` })}
            >
              <div className="lc-icon" style={{ color: info.color }}><LayerIcon layer={layer} size={20} /></div>
              <div className="lc-title">{info.title}</div>
              <div className="lc-desc">{layer === 'DATABASE' ? `${syms.map((s) => s.name).join(', ')} 테이블에 데이터 저장/조회` : info.desc}</div>
              <div className="lc-files">{files.join(' / ') || (layer === 'DATABASE' ? syms.map((s) => s.name).join(', ') + ' 테이블' : layer === 'CONTROLLER' ? '프로젝트 밖의 외부 API 서버' : '')}</div>
              {!compact && methods.length > 0 && (
                <div className="lc-syms">
                  {methods.map((s) => (
                    <button key={s.id} className="lc-sym" onClick={(e) => { e.stopPropagation(); onPick({ ranges: [{ file: s.file, start: s.start, end: s.end }], symbolId: s.id, label: s.id }) }}>
                      {s.kind === 'sql' ? (s.fqn ? `<${s.sqlType?.toLowerCase()} id="${s.name}">` : s.name)
                        : s.kind === 'component' ? `<${s.name} />`
                        : s.kind === 'route' ? s.name
                        : `${s.name}()`}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {next && (
              <div className="layer-link">
                <span className="arrow"><Arrow dir="down" /></span>
                <span className="ll-label">{LINK_LABEL[`${layer}>${next.layer}`] ?? '호출'}</span>
                {!compact && <span className="ll-detail">{linkDetail(layer, next.layer)}</span>}
              </div>
            )}
          </Fragment>
        )
      })}
      <div className="layer-foot">실제 프로젝트에 따라 DAO, Repository, Mapper 등의 구성과 명칭은 달라질 수 있습니다. {mode === 'full' ? '카드나 메서드를 누르면 선택되고, 상단의 업무 학습 · 문법 학습 탭에서 그 코드를 볼 수 있습니다.' : '카드나 메서드를 누르면 해당 코드로 이동합니다.'}</div>
    </div>
  )
}

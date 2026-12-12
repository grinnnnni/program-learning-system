// 업무 계층 바: View → (API Client) → Controller → Service → Mapper → Database
// 단계를 누르면 그 계층의 코드로 이동한다 (업무 학습 → 문법 학습 탭으로 넘어가 그 단계의 함수를 보여준다).
import { useMemo, type CSSProperties, type ReactNode } from 'react'
import Arrow from '../../common/Arrow.tsx'
import LayerIcon from './LayerIcon.tsx'
import { LAYER_INFO, MAIN_LAYERS, type CodeRange, type Feature, type Layer, type Project } from '../types.ts'

export interface LayerStep { layer: Layer; ranges: CodeRange[]; first?: string }

interface Props {
  project: Project
  feature: Feature
  current?: Layer
  hint?: string
  onPick: (step: LayerStep) => void
  children?: ReactNode
}

export default function LayerBar({ project: p, feature: f, current, hint, onPick, children }: Props) {
  const steps = useMemo(() => {
    const m = new Map<Layer, LayerStep>()
    for (const id of f.chain) {
      const s = p.symbols.find((x) => x.id === id)
      if (!s || !s.file) continue
      const layer: Layer = s.kind === 'table' ? 'DATABASE' : s.layer
      if (!MAIN_LAYERS.includes(layer)) continue
      if (!m.has(layer)) m.set(layer, { layer, ranges: [], first: s.id })
      m.get(layer)!.ranges.push({ file: s.file, start: s.start, end: s.kind === 'file' ? Math.min(s.end, 20) : s.end })
    }
    return MAIN_LAYERS.filter((l) => m.has(l)).map((l) => m.get(l)!)
  }, [p, f])

  return (
    <div className="ws-layers">
      <span className="small muted" style={{ marginRight: 4 }} title={hint}>업무 계층</span>
      {steps.map((l, i) => (
        <span key={l.layer} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {i > 0 && <Arrow className="sep-arrow" />}
          <button className={`lp ${current === l.layer ? 'active' : ''}`} style={{ background: LAYER_INFO[l.layer].bg, color: LAYER_INFO[l.layer].color, '--lc': LAYER_INFO[l.layer].dark } as CSSProperties}
            title={`${LAYER_INFO[l.layer].desc}${hint ? ` · ${hint}` : ''}`} onClick={() => onPick(l)}>
            <LayerIcon layer={l.layer} /> {LAYER_INFO[l.layer].title}
          </button>
        </span>
      ))}
      <span style={{ flex: 1 }} />
      {children}
    </div>
  )
}

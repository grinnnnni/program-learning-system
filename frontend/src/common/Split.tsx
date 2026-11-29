// 마우스로 끌어서 크기를 조절하는 분할 영역 (외부 라이브러리 없이 flex 비율로 구현)
// - 경계선(gutter)을 끌면 양옆 두 영역의 비율만 바뀐다.
// - 경계선을 더블클릭하면 처음 비율로 되돌린다.
// - 비율은 id별로 localStorage에 저장된다.
import { Children, Fragment, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

interface Props {
  id: string
  dir?: 'row' | 'column'
  /** 각 영역의 처음 비율 (합계와 관계없이 상대값) */
  initial: number[]
  /** 각 영역의 최소 크기(px). 숫자 하나면 모두 같게 */
  min?: number | number[]
  className?: string
  style?: CSSProperties
  children: ReactNode
}

const KEY = (id: string) => `codeflow.split.${id}`
const GUTTER = 8

function normalize(xs: number[]) {
  const sum = xs.reduce((a, b) => a + b, 0) || 1
  return xs.map((x) => (x / sum) * 100)
}

function load(id: string, n: number): number[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(id)) ?? 'null')
    return Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && x > 0) ? v : null
  } catch {
    return null
  }
}

export default function Split({ id, dir = 'row', initial, min = 120, className, style, children }: Props) {
  const kids = Children.toArray(children)
  const n = kids.length
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState(() => ({ n, sizes: load(id, n) ?? normalize(initial) }))
  // 영역 수가 바뀌면(조건부 패널) 처음 비율로 다시 시작
  const sizes = state.n === n ? state.sizes : normalize(initial.slice(0, n))
  const minOf = (i: number) => (Array.isArray(min) ? min[i] ?? 80 : min)

  const startDrag = (i: number, e: ReactPointerEvent<HTMLDivElement>) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box || e.button !== 0) return
    e.preventDefault()
    const row = dir === 'row'
    const total = (row ? box.width : box.height) - GUTTER * (n - 1)
    const start = row ? e.clientX : e.clientY
    const s0 = sizes.slice()
    const pair = s0[i] + s0[i + 1]
    const lo = (minOf(i) / total) * 100
    const hi = pair - (minOf(i + 1) / total) * 100
    let last = s0
    document.body.classList.add(row ? 'resizing-col' : 'resizing-row')

    const move = (ev: PointerEvent) => {
      const d = (((row ? ev.clientX : ev.clientY) - start) / total) * 100
      const a = Math.min(Math.max(s0[i] + d, lo), Math.max(lo, hi))
      last = s0.slice()
      last[i] = a
      last[i + 1] = pair - a
      setState({ n, sizes: last })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing-col', 'resizing-row')
      localStorage.setItem(KEY(id), JSON.stringify(last))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const reset = () => {
    localStorage.removeItem(KEY(id))
    setState({ n, sizes: normalize(initial.slice(0, n)) })
  }

  return (
    <div ref={ref} className={`split ${dir} ${className ?? ''}`} style={style}>
      {kids.map((k, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <div className="gutter" role="separator" aria-orientation={dir === 'row' ? 'vertical' : 'horizontal'}
              title="끌어서 크기 조절 · 더블클릭: 원래 크기" onPointerDown={(e) => startDrag(i - 1, e)} onDoubleClick={reset} />
          )}
          <div className="split-pane" style={{ flex: `${sizes[i]} 1 0px` }}>{k}</div>
        </Fragment>
      ))}
    </div>
  )
}

// 돋보기 버튼으로 전체 화면 크게 보기가 되는 패널
// 같은 컴포넌트 트리를 CSS(position: fixed)로만 키우므로 코드 편집기·다이어그램 상태가 그대로 유지된다.
// Esc 또는 같은 버튼으로 원래 크기로 돌아온다.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PANEL_RESIZE_EVENT } from './events.ts'

interface Props {
  title: string
  className?: string
  style?: CSSProperties
  children: ReactNode
  as?: 'section' | 'div' | 'main' | 'aside'
}

export function MagnifierIcon({ minus }: { minus?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="6.8" cy="6.8" r="4.8" />
      <path d="M10.4 10.4 14.5 14.5" />
      <path d="M4.6 6.8h4.4" />
      {!minus && <path d="M6.8 4.6v4.4" />}
    </svg>
  )
}

export default function MaxPanel({ title, className = '', style, children, as: Tag = 'section' }: Props) {
  const [max, setMax] = useState(false)

  useEffect(() => {
    if (!max) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMax(false) }
    window.addEventListener('keydown', onKey)
    document.body.classList.add('has-max')
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('has-max') }
  }, [max])

  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    // 크기가 바뀐 것을 다이어그램에 알려 새 크기에 맞춰 다시 배치하게 한다
    const t = window.setTimeout(() => { window.dispatchEvent(new Event('resize')); window.dispatchEvent(new Event(PANEL_RESIZE_EVENT)) }, 30)
    return () => window.clearTimeout(t)
  }, [max])

  return (
    <Tag className={`maxable ${className} ${max ? 'maximized' : ''}`} style={style}>
      {children}
      <button type="button" className={`max-btn ${max ? 'on' : ''}`} onClick={() => setMax(!max)}
        title={max ? `${title} — 원래 크기로 (Esc)` : `${title} — 크게 보기`} aria-label={max ? `${title} 원래 크기로` : `${title} 크게 보기`}>
        <MagnifierIcon minus={max} />
        {max && <span>원래 크기 (Esc)</span>}
      </button>
    </Tag>
  )
}

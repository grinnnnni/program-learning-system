// 마우스를 올리면 보이는 말풍선 (상단 탭 말풍선과 같은 모양).
// 패널 · 편집기 같은 다른 요소에 가려지지 않도록 화면 맨 위(body)에 고정 위치로 그린다.
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** 요소에 붙일 마우스 핸들러와 말풍선. align: 말풍선을 요소의 어느 쪽 끝에 맞출지 */
export function useHoverTip(text: ReactNode, align: 'center' | 'right' = 'center') {
  const [at, setAt] = useState<DOMRect | null>(null)
  const show = (e: { currentTarget: Element }) => setAt(e.currentTarget.getBoundingClientRect())
  const hide = () => setAt(null)
  const tip = at
    ? createPortal(
        <span className={`vtip float ${align}`} role="tooltip"
          style={align === 'right' ? { top: at.bottom + 6, right: window.innerWidth - at.right - 4 } : { top: at.bottom + 6, left: at.left + at.width / 2 }}>
          {text}
        </span>,
        document.body,
      )
    : null
  return { handlers: { onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide }, tip }
}

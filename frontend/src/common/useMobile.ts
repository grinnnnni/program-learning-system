// 화면 폭이 좁은(모바일 · 좁은 창) 레이아웃인지: 패널을 세로로 쌓고 탐색기를 토글 버튼으로 바꾼다
import { useEffect, useState } from 'react'

export const MOBILE_QUERY = '(max-width: 900px)'

export function useMobile() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY)
    const on = () => setMobile(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return mobile
}

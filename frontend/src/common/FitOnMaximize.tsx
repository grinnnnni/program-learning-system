// React Flow 안에 넣으면, 돋보기(크게 보기/원래 크기)로 패널 크기가 바뀔 때 그림을 새 크기에 맞춘다.
import { useEffect } from 'react'
import { useReactFlow, type FitViewOptions } from '@xyflow/react'

import { PANEL_RESIZE_EVENT } from './events.ts'

export default function FitOnMaximize({ options }: { options?: FitViewOptions }) {
  const rf = useReactFlow()
  useEffect(() => {
    const on = () => { window.setTimeout(() => void rf.fitView({ duration: 200, ...options }), 60) }
    window.addEventListener(PANEL_RESIZE_EVENT, on)
    return () => window.removeEventListener(PANEL_RESIZE_EVENT, on)
  }, [rf, options])
  return null
}

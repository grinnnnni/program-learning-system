// 학습 화면(문법 학습 · 업무 학습)의 코드 위치를 화면마다 따로 쓰게 하는 관문.
// 들어올 때 그 화면이 기억한 위치(열린 파일 · 선택 · 이동 이력)로 바꾼 뒤에 화면을 그린다.
import { useLayoutEffect, type ReactNode } from 'react'
import { useV2, type StudyMode } from '../store.ts'

export default function ModeGate({ mode, children }: { mode: StudyMode; children: ReactNode }) {
  const owner = useV2((s) => s.navOwner)
  useLayoutEffect(() => { useV2.getState().enterMode(mode) }, [mode])
  // 위치를 바꾸기 전(다른 화면의 위치)으로는 그리지 않는다: 자식의 효과가 엉뚱한 파일로 돌지 않게
  if (owner !== mode) return null
  return <>{children}</>
}

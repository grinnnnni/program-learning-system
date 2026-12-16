// AI 학습 탭의 상태: 질문에 붙일 코드 · 주고받은 질문과 답 (탭을 옮겨 다녀도 유지)
// 다른 화면(문법 학습 · 업무 학습)의 코드 우클릭 「AI에게 이 코드 묻기」도 여기에 코드를 붙이고 AI 학습 탭으로 온다.
import { useEffect } from 'react'
import { create } from 'zustand'
import type { LearnCode } from '../api/client.ts'
import type { Project } from './types.ts'

export interface LearnItem {
  id: number
  question: string
  code: LearnCode | null
  status: 'loading' | 'done' | 'error'
  answer?: string
  error?: string
}

/** 다른 화면(문법 학습 · 업무 학습)에서 마지막으로 보던 코드 위치: AI 학습 탭에 들어오면 그대로 연다 */
export interface ViewedLoc { file: string; line: number; ranges: { start: number; end: number }[] }

interface AiLearnState {
  code: LearnCode | null
  /** 우클릭으로 코드를 붙이고 막 넘어온 경우: 그 코드 위치를 먼저 연다 */
  jump: boolean
  viewed: ViewedLoc | null
  items: LearnItem[]
  setCode: (c: LearnCode | null, jump?: boolean) => void
  consumeJump: () => boolean
  setViewed: (v: ViewedLoc | null) => void
  add: (item: LearnItem) => void
  update: (id: number, patch: Partial<LearnItem>) => void
  clear: () => void
}

export const useAiLearn = create<AiLearnState>((set, get) => ({
  code: null,
  jump: false,
  viewed: null,
  items: [],
  setCode: (code, jump = false) => set({ code, jump }),
  consumeJump: () => { const j = get().jump; if (j) set({ jump: false }); return j },
  setViewed: (viewed) => set({ viewed }),
  add: (item) => set((s) => ({ items: [...s.items, item] })),
  update: (id, patch) => set((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
  clear: () => set({ items: [] }),
}))

/** 학습 화면이 지금 보여주는 파일 · 줄 · 선택 범위를 기억한다 (AI 학습 탭으로 이어 보기) */
export function useRememberForAi(file: string | null | undefined, line: number | null | undefined, ranges: { file: string; start: number; end: number }[]) {
  const key = file ? `${file}:${line ?? ''}:${ranges.filter((r) => r.file === file).map((r) => `${r.start}-${r.end}`).join(',')}` : ''
  useEffect(() => {
    if (!file) return
    useAiLearn.getState().setViewed({ file, line: line ?? 1, ranges: ranges.filter((r) => r.file === file).map(({ start, end }) => ({ start, end })) })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** 파일의 start~end 줄을 질문에 붙일 코드로 만든다 (감싸는 함수 · 클래스 이름 포함) */
export function codeContext(p: Project, filePath: string, start: number, end: number): LearnCode | null {
  const f = p.files.find((x) => x.path === filePath)
  if (!f) return null
  const to = Math.min(end, f.lines.length)
  const owner = p.symbols
    .filter((s) => s.file === filePath && s.kind !== 'file' && s.start <= start && s.end >= to)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
  return {
    file: filePath, start, end: to,
    code: f.lines.slice(start - 1, to).join('\n').slice(0, 20000),
    language: f.language, layer: f.layer, owner: owner?.name,
  }
}

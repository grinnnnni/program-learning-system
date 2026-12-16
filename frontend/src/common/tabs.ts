// 상단 메뉴: 문법 학습(하위: 문법 학습 · AI 학습) / 업무 학습 (같은 프로젝트)
// 탭마다 마지막으로 보던 화면 경로를 기억한다.
export type TabId = 'syntax' | 'ai' | 'biz'

const LAST_KEY = 'codeflow.lastPath'
const TAB_KEY = 'codeflow.lastTab'
const DEFAULT: Record<TabId, string> = { syntax: '/v2/syntax', ai: '/v2/ai', biz: '/v2/workspace' }

export function tabOf(pathname: string): TabId | null {
  if (pathname.startsWith('/v2/syntax')) return 'syntax'
  if (pathname.startsWith('/v2/ai')) return 'ai'
  if (pathname.startsWith('/v2/overview') || pathname.startsWith('/v2/workspace')) return 'biz'
  return null
}

function readLast(): Partial<Record<TabId, string>> {
  try { return JSON.parse(sessionStorage.getItem(LAST_KEY) ?? '{}') } catch { return {} }
}

export function rememberPath(pathname: string) {
  const t = tabOf(pathname)
  if (!t) return
  sessionStorage.setItem(LAST_KEY, JSON.stringify({ ...readLast(), [t]: pathname }))
  localStorage.setItem(TAB_KEY, t)
}

/** 업무 학습 탭은 항상 업무 학습 화면(코드 탐색)으로 간다. 업무 구조 화면은 그 화면의 '← 업무 구조' 버튼으로 연다. */
export const lastPath = (t: TabId) => (t === 'biz' ? DEFAULT.biz : readLast()[t] ?? DEFAULT[t])
export const lastTab = (): TabId => {
  const v = localStorage.getItem(TAB_KEY)
  return v === 'syntax' || v === 'ai' ? v : 'biz'
}
/** 프로젝트를 아직 넣지 않았을 때 문법/업무 탭은 코드 넣기 화면으로 간다 */
export const importPath = (t: TabId) => `/v2?next=${t}`

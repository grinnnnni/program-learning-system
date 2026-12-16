// CodeFlow API 클라이언트 (FastAPI /api/v1)
import type { Project } from '../v2/types.ts'

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1'

/** 이 브라우저의 식별 키: 서버는 이 키로 프로젝트를 구분해, 다른 사람이 올린 코드는 목록 · 조회 · 삭제할 수 없다. */
const CLIENT_KEY_STORE = 'codeflow.clientKey'
function clientKey(): string {
  let k = localStorage.getItem(CLIENT_KEY_STORE)
  if (!k || !/^[A-Za-z0-9-]{16,128}$/.test(k)) {
    k = crypto.randomUUID()
    localStorage.setItem(CLIENT_KEY_STORE, k)
  }
  return k
}

export interface ProjectSummary {
  id: number
  name: string
  source: string
  sourceUrl?: string | null
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED'
  error?: string | null
  stats: { files?: number; features?: number; stacks?: string[]; skipped?: number; symbols?: number }
  createdAt: string
  analyzedAt?: string | null
}
export interface Health { status: string; database: string; parsers: string[]; languages: string[] }
export interface SampleInfo { id: string; name: string; description: string; stacks: string[] }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface AiStatus { enabled: boolean; model: string | null; reason: string | null }
export interface LearnCode { file: string; start: number; end: number; code: string; language?: string; layer?: string; owner?: string }
export interface LearnTurn { role: 'user' | 'assistant'; content: string }
export interface LearnRequest { question: string; project?: string; stacks?: string[]; code?: LearnCode | null; history?: LearnTurn[] }
export interface LearnAnswer { answer: string; model: string; usage: { input_tokens: number; output_tokens: number } }
export interface AiLocation { file: string; start: number; end: number; reason: string; preview: string }
export interface AiAnswer {
  answer: string
  locations: AiLocation[]
  usage: { input_tokens: number; output_tokens: number; turns: number; tool_calls: number }
  model: string
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set('X-Client-Key', clientKey())
  const res = await fetch(BASE + path, { ...init, headers })
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`
    try { msg = (await res.json()).detail ?? msg } catch { /* 본문 없음 */ }
    throw new ApiError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return res.status === 204 ? (undefined as T) : res.json()
}
/** 서버 응답을 화면 모델로: 파일 줄 배열 채우기 */
function hydrate(p: Project): Project {
  p.files = p.files.map((f) => ({ ...f, lines: f.content.split('\n') }))
  p.engine = 'server'
  p.explanations ??= []
  p.scenarios ??= {}
  return p
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const api = {
  health: () => req<Health>('/health', { signal: AbortSignal.timeout(2500) }),
  listProjects: () => req<ProjectSummary[]>('/projects'),
  samples: () => req<SampleInfo[]>('/projects/samples'),
  fromSample: (id: string) => req<ProjectSummary>(`/projects/samples/${id}`, { method: 'POST' }),
  paste: (name: string, files: { path: string; content: string }[]) => req<ProjectSummary>('/projects/paste', json({ name, files })),
  /** token: 비공개 저장소용 GitHub 개인 액세스 토큰 (서버는 내려받을 때만 쓰고 저장하지 않는다) */
  github: (url: string, branch?: string, token?: string) => req<ProjectSummary>('/projects/github', json({ url, branch: branch || null, token: token || null })),
  get: (id: number) => req<ProjectSummary>(`/projects/${id}`),
  analysis: async (id: number) => hydrate(await req<Project>(`/projects/${id}/analysis`)),
  reanalyze: (id: number) => req<ProjectSummary>(`/projects/${id}/analyze`, { method: 'POST' }),
  remove: (id: number) => req<void>(`/projects/${id}`, { method: 'DELETE' }),
  /** AI 질문 사용 가능 여부 (서버에 API 키가 없으면 enabled=false) */
  aiStatus: () => req<AiStatus>('/ai/status', { signal: AbortSignal.timeout(4000) }),
  /** AI 질문: 질문에 해당하는 코드 위치를 찾는다 */
  ask: (id: number, question: string, signal?: AbortSignal) => req<AiAnswer>(`/projects/${id}/ask`, { ...json({ question }), signal }),
  /** AI 학습: 질문(+ 고른 코드)을 보내면 서버가 프롬프트를 만들어 묻고 답(마크다운)만 돌려준다 */
  learn: (body: LearnRequest, signal?: AbortSignal) => req<LearnAnswer>('/ai/learn', { ...json(body), signal }),

  /** 폴더/파일/ZIP 업로드 (업로드 진행률 콜백) */
  upload(name: string, files: { file: Blob; path: string }[], onProgress?: (ratio: number) => void): Promise<ProjectSummary> {
    const form = new FormData()
    form.append('name', name)
    for (const f of files) {
      form.append('files', f.file, f.path.split('/').pop())
      form.append('paths', f.path)
    }
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${BASE}/projects/upload`)
      xhr.setRequestHeader('X-Client-Key', clientKey())
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total) }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(JSON.parse(xhr.responseText))
        else {
          let msg = `${xhr.status}`
          try { msg = JSON.parse(xhr.responseText).detail ?? msg } catch { /* 무시 */ }
          reject(new ApiError(xhr.status, msg))
        }
      }
      xhr.onerror = () => reject(new ApiError(0, '서버에 연결할 수 없습니다.'))
      xhr.send(form)
    })
  },

  /** 분석이 끝날 때까지 상태를 확인한 뒤 결과를 받는다 */
  async waitForAnalysis(id: number, onStatus?: (s: ProjectSummary) => void, timeoutMs = 10 * 60 * 1000): Promise<Project> {
    const start = Date.now()
    let delay = 400
    for (;;) {
      const s = await api.get(id)
      onStatus?.(s)
      if (s.status === 'DONE') return api.analysis(id)
      if (s.status === 'FAILED') throw new ApiError(500, s.error ?? '분석에 실패했습니다.')
      if (Date.now() - start > timeoutMs) throw new ApiError(408, '분석 시간이 초과되었습니다.')
      await new Promise((r) => setTimeout(r, delay))
      delay = Math.min(delay * 1.5, 2000)
    }
  },
}

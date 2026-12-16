// 업무 계층 바 오른쪽의 검색창: [파일명 | 소스코드 | 주석 | AI 질문] + 검색어 → 결과를 누르면 그 파일 · 줄로 이동
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { api, type AiAnswer, type AiLocation, type AiStatus } from '../../api/client.ts'
import { buildClaudePrompt, claudeUrl } from '../claudeAi.ts'
import { SEARCH_MODES, searchProject, type SearchHit, type SearchMode } from '../search.ts'
import type { Project } from '../types.ts'
import { fileName } from '../views/shared.ts'

interface Props {
  project: Project
  /** 결과를 눌렀을 때: 파일명 검색이면 line은 1, select=false */
  onGo: (file: string, line: number, select: boolean) => void
}

/** 찾은 부분 앞뒤만 잘라서 보여준다 */
function snippet(h: SearchHit, mode: SearchMode) {
  if (mode === 'file') return { before: h.text.slice(0, h.start), match: h.text.slice(h.start, h.end), after: h.text.slice(h.end) }
  const from = Math.max(0, h.start - 36)
  const lead = h.text.slice(from, h.start)
  const before = (from > 0 ? '…' : '') + (from === 0 ? lead.replace(/^\s+/, '') : lead)
  const after = h.text.slice(h.end, h.end + 60) + (h.end + 60 < h.text.length ? '…' : '')
  return { before, match: h.text.slice(h.start, h.end), after }
}

type BoxMode = SearchMode | 'ai'

// AI 사용 가능 여부는 서버에 한 번만 묻는다
let aiStatusOnce: Promise<AiStatus> | null = null
const loadAiStatus = () => (aiStatusOnce ??= api.aiStatus().catch(() => ({ enabled: false, model: null, reason: '분석 서버에 연결할 수 없습니다.' })))

type AiState = { kind: 'idle' } | { kind: 'claude'; question: string; url: string; copied: boolean } | { kind: 'loading'; question: string } | { kind: 'done'; question: string; data: AiAnswer } | { kind: 'error'; question: string; message: string }

export default function SearchBox({ project, onGo }: Props) {
  const [mode, setMode] = useState<BoxMode>('file')
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [aiState, setAiState] = useState<AiState>({ kind: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => { let live = true; void loadAiStatus().then((s) => { if (live) setAi(s) }); return () => { live = false } }, [])
  useEffect(() => () => abort.current?.abort(), [])
  // 서버 AI(API 키)는 서버에 저장된 프로젝트에서만 쓸 수 있다. 못 쓰면 claude.ai 새 탭으로 질문한다
  const serverAi = !!ai?.enabled && project.id != null
  const useClaude = !!ai && !serverAi
  const isAi = mode === 'ai'
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [cur, setCur] = useState(0)
  const deferred = useDeferredValue(q)
  const wrap = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const res = useMemo(() => (isAi ? { hits: [], total: 0, files: 0 } : searchProject(project, mode, deferred)), [project, mode, deferred, isAi])
  const aiLocs = aiState.kind === 'done' ? aiState.data.locations : []
  const count = isAi ? aiLocs.length : res.hits.length
  const active = Math.min(cur, Math.max(0, count - 1))

  // 바깥을 누르면 결과 목록을 닫는다
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const go = (h: SearchHit | undefined) => {
    if (!h) return
    onGo(h.file, h.line, mode !== 'file')
    setOpen(false)
  }
  const goLoc = (l: AiLocation | undefined) => {
    if (!l) return
    onGo(l.file, l.start, true)
    setOpen(false)
  }
  const askAi = () => {
    const question = q.trim()
    if (!ai || question.length < 2 || aiState.kind === 'loading') return
    if (useClaude) {
      const prompt = buildClaudePrompt(project, question)
      const url = claudeUrl(prompt)
      window.open(url, '_blank', 'noopener')
      setAiState({ kind: 'claude', question, url, copied: false }); setCur(0); setOpen(true)
      void navigator.clipboard?.writeText(prompt).then(() => setAiState((s) => (s.kind === 'claude' && s.url === url ? { ...s, copied: true } : s)), () => {})
      return
    }
    if (project.id == null) return
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    setAiState({ kind: 'loading', question }); setCur(0); setOpen(true)
    api.ask(project.id, question, ctl.signal)
      .then((data) => { if (!ctl.signal.aborted) setAiState({ kind: 'done', question, data }) })
      .catch((e: unknown) => { if (!ctl.signal.aborted) setAiState({ kind: 'error', question, message: e instanceof Error ? e.message : String(e) }) })
  }
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setCur(Math.min(active + 1, count - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCur(Math.max(active - 1, 0)) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (!isAi) go(res.hits[active])
      else if (aiState.kind === 'done' && aiState.question === q.trim() && open) goLoc(aiLocs[active])
      else askAi()
    }
    else if (e.key === 'Escape') setOpen(false)
  }
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.sr-item.on')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const placeholder = isAi ? (useClaude ? '질문 입력 후 Enter → claude.ai에서 답 (예: 로그인 실패 처리는 어디?)' : '질문 입력 후 Enter (예: 로그인 실패 처리는 어디?)') : SEARCH_MODES.find((m) => m.id === mode)!.placeholder
  return (
    <div className={`search-box ${isAi ? 'ai' : ''}`} ref={wrap}>
      <select value={mode} onChange={(e) => { setMode(e.target.value as BoxMode); setCur(0); setOpen(!!q) }} aria-label="검색 구분"
        title={useClaude ? 'AI 질문: 관련 코드 조각과 함께 claude.ai 새 탭에서 질문합니다 (claude.ai 로그인 필요)' : 'AI 질문: 질문에 해당하는 코드 위치를 AI가 찾아 줍니다'}>
        {SEARCH_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        <option value="ai" disabled={!ai}>{!ai ? 'AI 질문 (확인 중…)' : useClaude ? 'AI 질문 (claude.ai)' : 'AI 질문'}</option>
      </select>
      <input type="search" value={q} placeholder={placeholder} spellCheck={false} aria-label={isAi ? 'AI 질문' : '검색어'}
        onChange={(e) => { setQ(e.target.value); setCur(0); if (!isAi) setOpen(true) }} onFocus={() => { if (q && (!isAi || aiState.kind !== 'idle')) setOpen(true) }} onKeyDown={onKey} />
      {open && isAi && aiState.kind !== 'idle' && (
        <div className="search-results ai-results" ref={listRef} role="listbox">
          <div className="sr-head">🤖 「{aiState.question}」</div>
          {aiState.kind === 'claude' && (
            <div className="ai-msg">
              관련 코드 조각을 담아 claude.ai 새 탭에서 질문을 열었습니다. 답에 나온 「파일:줄」은 파일명 검색으로 찾아 확인하세요.
              {aiState.copied && <> 프롬프트는 클립보드에도 복사했습니다.</>}
              <div style={{ marginTop: 6 }}>
                <a href={aiState.url} target="_blank" rel="noopener noreferrer">새 탭이 열리지 않았다면 여기를 누르세요 ↗</a>
              </div>
            </div>
          )}
          {aiState.kind === 'loading' && <div className="ai-msg">AI가 코드를 찾아 읽는 중입니다… (보통 10~40초)</div>}
          {aiState.kind === 'error' && <div className="ai-msg err">{aiState.message}</div>}
          {aiState.kind === 'done' && (
            <>
              <div className="ai-answer">{aiState.data.answer}</div>
              {aiLocs.length === 0 && <div className="ai-msg">확인된 코드 위치가 없습니다.</div>}
              {aiLocs.map((l, i) => (
                <button key={`${l.file}:${l.start}:${i}`} role="option" aria-selected={i === active} className={`sr-item ${i === active ? 'on' : ''}`}
                  onMouseEnter={() => setCur(i)} onClick={() => goLoc(l)} title={`${l.file}:${l.start}-${l.end}`}>
                  <span className="sr-loc"><span className="sr-file">{fileName(l.file)}</span><span className="sr-line">L{l.start}{l.end > l.start ? `–${l.end}` : ''}</span></span>
                  <span className="ai-reason">{l.reason}</span>
                  {l.preview && <code className="sr-code">{l.preview}</code>}
                </button>
              ))}
              <div className="ai-foot">AI가 실제로 읽은 줄만 위치로 보여 줍니다. 답이 틀릴 수 있으니 코드에서 확인하세요.</div>
            </>
          )}
        </div>
      )}
      {open && !isAi && q.trim() && (
        <div className="search-results" ref={listRef} role="listbox">
          <div className="sr-head">
            {res.total
              ? <>{mode === 'file' ? `파일 ${res.total}개` : `${res.files}개 파일 · ${res.total}곳`}{res.total > res.hits.length ? ` (앞의 ${res.hits.length}개만 표시)` : ''}</>
              : <>{SEARCH_MODES.find((m) => m.id === mode)!.label}에서 「{q.trim()}」을(를) 찾지 못했습니다</>}
          </div>
          {res.hits.map((h, i) => {
            const s = snippet(h, mode)
            return (
              <button key={`${h.file}:${h.line}:${i}`} role="option" aria-selected={i === active} className={`sr-item ${i === active ? 'on' : ''}`}
                onMouseEnter={() => setCur(i)} onClick={() => go(h)} title={`${h.file}${mode === 'file' ? '' : `:${h.line}`}`}>
                {mode === 'file' ? (
                  <>
                    <span className="sr-file">{fileName(h.file)}</span>
                    <span className="sr-path">{s.before}<mark>{s.match}</mark>{s.after}</span>
                  </>
                ) : (
                  <>
                    <span className="sr-loc"><span className="sr-file">{fileName(h.file)}</span><span className="sr-line">L{h.line}</span></span>
                    <code className="sr-code">{s.before}<mark>{s.match}</mark>{s.after}</code>
                  </>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

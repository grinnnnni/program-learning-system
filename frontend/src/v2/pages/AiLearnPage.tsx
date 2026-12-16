// AI 학습 화면: 코드를 골라(우클릭 「AI에게 이 코드 묻기」) 질문하면, 앱이 프롬프트를 만들어 AI에게 묻고 답만 보여준다.
// 프롬프트는 서버(/ai/learn)가 만든다. 서버에 API 키가 없으면 claude.ai 새 탭으로 묻는다(답은 그 탭에서 본다).
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, type AiStatus, type LearnTurn } from '../../api/client.ts'
import CodeEditor, { type Highlight } from '../../common/CodeEditor.tsx'
import Markdown from '../../common/Markdown.tsx'
import MaxPanel from '../../common/MaxPanel.tsx'
import Split from '../../common/Split.tsx'
import Topbar from '../../common/Topbar.tsx'
import { codeContext, useAiLearn, type LearnItem } from '../aiLearn.ts'
import { askClaudeAboutCode, buildClaudePrompt, claudeUrl } from '../claudeAi.ts'
import { useV2 } from '../store.ts'
import { fileName } from '../views/shared.ts'
import { useProjectFeature } from './useProject.ts'

const QUICK_CODE = ['이 코드가 하는 일을 줄마다 설명해 줘', '여기 쓰인 문법과 개념을 설명해 줘', '이 코드는 다른 계층과 어떻게 이어져?', '더 좋게 고칠 점이 있을까?']
const QUICK_FREE = ['이 프로젝트의 전체 구조를 설명해 줘', 'Controller · Service · Mapper는 각각 무슨 역할이야?']
let seq = 0

export default function AiLearnPage() {
  const { project: p } = useProjectFeature()
  const openFileShared = useV2((s) => s.openFile)
  const { code, items, setCode, add, update, clear } = useAiLearn()
  const [ai, setAi] = useState<AiStatus | null>(null)
  // 들어올 때 열 위치: 우클릭으로 코드를 붙이고 넘어왔으면 그 코드 → 아니면 직전 화면(문법 · 업무 학습)에서 보던 파일 · 줄 · 선택
  const [entry] = useState(() => {
    const s = useAiLearn.getState()
    if (s.jump && s.code) return { file: s.code.file, line: s.code.start, ranges: [] as { start: number; end: number }[] }
    if (s.viewed) return s.viewed
    return openFileShared ? { file: openFileShared, line: 1, ranges: [] } : null
  })
  useEffect(() => { useAiLearn.getState().consumeJump() }, [])
  const [filePath, setFilePath] = useState<string | null>(entry?.file ?? null)
  const [reveal, setReveal] = useState<{ line: number; key: number } | null>(entry ? { line: entry.line, key: 1 } : null)
  const [q, setQ] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    let live = true
    api.aiStatus().then((s) => { if (live) setAi(s) }).catch(() => { if (live) setAi({ enabled: false, model: null, reason: '분석 서버에 연결할 수 없습니다.' }) })
    return () => { live = false; abort.current?.abort() }
  }, [])
  // 새 답이 붙으면 맨 아래로
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }) }, [items.length])

  const file = p?.files.find((f) => f.path === (filePath ?? '')) ?? p?.files[0] ?? null
  // 강조: 질문에 붙인 코드, 없으면 직전 화면에서 고른 범위
  const highlights: Highlight[] = useMemo(() => {
    if (!file) return []
    if (code && code.file === file.path) return [{ start: code.start, end: code.end, kind: 'range' }]
    if (entry && entry.file === file.path) return entry.ranges.map((r) => ({ start: r.start, end: r.end, kind: 'range' as const }))
    return []
  }, [code, file, entry])
  const loading = items.some((x) => x.status === 'loading')
  const serverAi = !!ai?.enabled

  if (!p) return null

  const attach = (start: number, end: number) => {
    if (!file) return
    const c = codeContext(p, file.path, start, end)
    if (c) setCode(c)
    return `L${start}-${end} 코드를 질문에 붙였습니다. 아래에 질문을 쓰거나 예시 질문을 누르세요.`
  }

  const send = (text?: string) => {
    const question = (text ?? q).trim() || (code ? QUICK_CODE[0] : '')
    if (!question || loading || !ai) return
    if (!serverAi) {
      // 서버에 키가 없으면 claude.ai 새 탭으로 (답은 그 탭에서)
      if (code) setNotice(askClaudeAboutCode(p, code.file, code.start, code.end, question))
      else { window.open(claudeUrl(buildClaudePrompt(p, question)), '_blank', 'noopener'); setNotice('claude.ai 새 탭에서 질문을 열었습니다.') }
      setQ('')
      return
    }
    // 앞선 대화 3번까지 함께 보낸다 (이어서 묻기)
    const history: LearnTurn[] = items.filter((x) => x.status === 'done').slice(-3).flatMap((x) => [
      { role: 'user' as const, content: x.code ? `${x.question}\n(코드: ${x.code.file} L${x.code.start}-${x.code.end})` : x.question },
      { role: 'assistant' as const, content: x.answer ?? '' },
    ])
    const item: LearnItem = { id: ++seq, question, code, status: 'loading' }
    add(item)
    setQ('')
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    api.learn({ question, project: p.name, stacks: p.stacks, code, history }, ctl.signal)
      .then((r) => update(item.id, { status: 'done', answer: r.answer }))
      .catch((e: unknown) => { if (!ctl.signal.aborted) update(item.id, { status: 'error', error: e instanceof Error ? e.message : String(e) }) })
  }
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
  }

  return (
    <div className="app ai-page">
      <Topbar tab="ai">
        {file && <span className="crumb-file">{file.name}</span>}
      </Topbar>

      <div className="ws-row syn-row">
        <div className="ai-body">
          <main className="syn-main">
            <Split id="ai-main" className="syn-split" initial={[1, 1]} min={280}>
              <MaxPanel title="소스코드" className="panel col">
                <div className="panel-head">소스코드 <span className="hint">코드 블록을 드래그해 고른 뒤 우클릭 → 「AI에게 이 코드 묻기」</span></div>
                <div className="navbar"><span className="path">{file?.path ?? '파일을 선택하세요'}</span></div>
                <div className="grow">
                  {file
                    ? <CodeEditor path={`v2/${file.path}`} value={file.content} language={file.language} highlights={highlights} reveal={reveal} onAskAi={attach} />
                    : <div className="empty">문법 학습 · 업무 학습에서 파일을 연 뒤 이 탭으로 오세요.</div>}
                </div>
              </MaxPanel>

              <MaxPanel title="AI 답변" className="panel col ai-learn">
                <div className="panel-head">AI 답변
                  <span className="hint">{!ai ? '확인 중…' : serverAi ? `질문을 보내면 AI의 설명만 여기에 보여 줍니다 (${ai.model})` : 'claude.ai 새 탭에서 답을 봅니다'}</span>
                  {items.length > 0 && <button className="btn small ghost" style={{ marginLeft: 'auto' }} onClick={clear} disabled={loading}>지우기</button>}
                </div>
                {ai && !serverAi && (
                  <div className="ai-off">
                    서버에 Anthropic API 키가 없어 이 화면에서 답을 보여 줄 수 없습니다 ({ai.reason}).
                    <br /><code>backend/.env</code>에 <code>ANTHROPIC_API_KEY=…</code>를 넣고 서버를 다시 시작하면 답이 여기에 나옵니다. 그 전까지는 질문하면 claude.ai 새 탭이 열립니다.
                  </div>
                )}
                <div className="ai-list" ref={listRef}>
                  {!items.length && (
                    <div className="ai-empty">
                      <p>왼쪽 코드에서 궁금한 부분을 고르고 우클릭해 「AI에게 이 코드 묻기」를 누르거나, 아래에 바로 질문하세요.</p>
                      <p className="small muted">문법 학습 · 업무 학습 화면의 코드에서 우클릭해도 이 탭으로 코드가 넘어옵니다.</p>
                    </div>
                  )}
                  {items.map((x) => (
                    <article key={x.id} className="ai-card">
                      <div className="ai-q" title={x.question}>
                        {x.code && <span className="ai-chip">{fileName(x.code.file)} L{x.code.start}-{x.code.end}</span>}
                        <span className="ai-q-text">{x.question}</span>
                      </div>
                      {x.status === 'loading' && <div className="ai-msg">AI가 답을 쓰는 중입니다… (보통 10~30초)</div>}
                      {x.status === 'error' && <div className="ai-msg err">{x.error} <button className="btn small ghost" onClick={() => send(x.question)}>다시 묻기</button></div>}
                      {x.status === 'done' && <Markdown text={x.answer ?? ''} />}
                    </article>
                  ))}
                </div>

                <div className="ai-compose">
                  {notice && <div className="ai-notice" onClick={() => setNotice(null)}>{notice}</div>}
                  {code && (
                    <div className="ai-attached">
                      <button className="ai-chip" onClick={() => { setFilePath(code.file); setReveal({ line: code.start, key: Date.now() }) }} title="누르면 그 코드로 이동">
                        📎 {fileName(code.file)} L{code.start}-{code.end}{code.owner ? ` · ${code.owner}` : ''}
                      </button>
                      <button className="icon-btn" onClick={() => setCode(null)} aria-label="붙인 코드 빼기" title="붙인 코드 빼기">✕</button>
                    </div>
                  )}
                  <div className="ai-quick">
                    {(code ? QUICK_CODE : QUICK_FREE).map((t) => <button key={t} className="btn small ghost" disabled={loading || !ai} onClick={() => send(t)}>{t}</button>)}
                  </div>
                  <div className="ai-input">
                    <textarea value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} rows={2}
                      placeholder={code ? '붙인 코드에 대해 질문하세요 (Enter: 보내기 · Shift+Enter: 줄바꿈)' : '궁금한 것을 질문하세요 (Enter: 보내기 · Shift+Enter: 줄바꿈)'} />
                    <button className="btn" onClick={() => send()} disabled={loading || !ai || (!q.trim() && !code)}>{serverAi ? '질문하기' : 'claude.ai에서 묻기 ↗'}</button>
                  </div>
                </div>
              </MaxPanel>
            </Split>
          </main>
        </div>
      </div>
    </div>
  )
}

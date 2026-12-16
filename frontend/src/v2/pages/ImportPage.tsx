// 코드 넣기: 샘플 / 폴더 · 파일 · ZIP 업로드 / GitHub / 붙여넣기
// 분석 서버(FastAPI · Tree-sitter AST)가 있으면 서버에서, 없으면 브라우저 규칙 분석으로 동작한다.
import { useCallback, useEffect, useState, type DragEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, type Health, type ProjectSummary, type SampleInfo } from '../../api/client.ts'
import Topbar from '../../common/Topbar.tsx'
import { analyzeProject, isSupportedPath, SKIP_DIR, type InputFile } from '../analyzer.ts'
import { annotateSample, buildSampleProject, SAMPLE_FILES, SAMPLE_NAME } from '../sample.ts'
import { useV2 } from '../store.ts'
import type { Project } from '../types.ts'

const UPLOAD_EXT = /\.(java|jsp|html?|css|scss|less|xml|sql|jsx?|mjs|cjs|tsx?|mts|cts|prisma|properties|ya?ml|json|zip)$/i
const SKIP_FILE = /(\.min\.js|\.d\.ts|\.map|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i
const MAX_UPLOAD_FILES = 5000

const PASTE_EXAMPLE = `// === server/routes/todo.routes.ts ===
import { Router } from 'express'
import { todoService } from '../services/todo.service'
const router = Router()
router.post('/todos', async (req, res) => {
  if (!req.body.title) {
    return res.status(400).json({ message: '제목은 필수입니다.' })
  }
  const todo = await todoService.create(req.body.title)
  res.status(201).json(todo)
})
export default router
// === server/services/todo.service.ts ===
import { prisma } from '../db'
export const todoService = {
  create: (title: string) => prisma.todo.create({ data: { title } }),
}
// === web/src/TodoForm.tsx ===
import axios from 'axios'
export default function TodoForm() {
  const add = async () => { await axios.post('/todos', { title: '공부하기' }) }
  return <button onClick={add}>추가</button>
}`

function parsePaste(text: string): InputFile[] {
  const re = /^\s*(?:\/\/|#|--|<!--)?\s*={3,}\s*(.+?)\s*={3,}\s*(?:-->)?\s*$/gm
  const marks = [...text.matchAll(re)]
  if (!marks.length) {
    const cls = text.match(/\b(?:class|interface)\s+(\w+)/)?.[1]
    const name = /<%@|<html/i.test(text) ? 'index.jsp' : /<mapper\b/.test(text) ? 'Mapper.xml'
      : /import .* from ['"]react['"]|<[A-Z]\w*[\s/>]/.test(text) ? 'App.tsx'
      : /\bpackage\s+[\w.]+;|\bpublic\s+class\b/.test(text) && cls ? `${cls}.java`
      : /=>|\bfunction\b|\bconst\b/.test(text) ? 'index.ts' : 'Main.java'
    return [{ path: name, content: text }]
  }
  return marks.map((m, i) => ({
    path: m[1].trim(),
    content: text.slice((m.index ?? 0) + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined).replace(/^\n/, ''),
  }))
}

async function readEntry(entry: FileSystemEntry, prefix: string, out: { file: File; path: string }[]) {
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej))
    out.push({ file, path: prefix + file.name })
  } else if (entry.isDirectory) {
    const path = `${prefix}${entry.name}/`
    if (SKIP_DIR.test(path)) return // node_modules 등은 읽지도 않는다
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej))
      if (!batch.length) break
      for (const e of batch) await readEntry(e, path, out)
    }
  }
}

const STATUS_KO: Record<string, string> = { PENDING: '분석 대기', RUNNING: '분석 중', DONE: '완료', FAILED: '실패' }
/** 사용자가 '이 브라우저에 기억'을 켰을 때만 토큰을 저장하는 곳 */
const GH_TOKEN_KEY = 'codeflow.githubToken'

const SOURCE_KO: Record<string, string> = { upload: '폴더 업로드', zip: 'ZIP', paste: '붙여넣기', github: 'GitHub', sample: '샘플' }

export default function ImportPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const nextParam = params.get('next')
  const next = nextParam === 'syntax' || nextParam === 'ai' ? nextParam : 'biz'
  const setProject = useV2((s) => s.setProject)
  const [health, setHealth] = useState<Health | null | 'checking'>('checking')
  const [samples, setSamples] = useState<SampleInfo[]>([])
  const [recent, setRecent] = useState<ProjectSummary[]>([])
  const [paste, setPaste] = useState('')
  const [gh, setGh] = useState(() => {
    const saved = localStorage.getItem(GH_TOKEN_KEY) ?? ''
    return { url: '', branch: '', token: saved, remember: !!saved, showToken: false }
  })
  const runGithub = () => {
    const token = gh.token.trim()
    if (gh.remember && token) localStorage.setItem(GH_TOKEN_KEY, token)
    else localStorage.removeItem(GH_TOKEN_KEY)
    void runServer(() => api.github(gh.url.trim(), gh.branch.trim(), token))
  }
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState<{ phase: string; ratio?: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const online = health !== null && health !== 'checking'

  const load = useCallback(() => Promise.all([api.health(), api.samples(), api.listProjects()]), [])
  const refresh = useCallback(async () => {
    try {
      const [h, s, r] = await load()
      setHealth(h)
      setSamples(s)
      setRecent(r)
    } catch {
      setHealth(null)
    }
  }, [load])
  useEffect(() => {
    let alive = true
    load()
      .then(([h, s, r]) => { if (alive) { setHealth(h); setSamples(s); setRecent(r) } })
      .catch(() => { if (alive) setHealth(null) })
    return () => { alive = false }
  }, [load])

  const open = (p: Project) => {
    setProject(p)
    navigate(next === 'syntax' ? '/v2/syntax' : next === 'ai' ? '/v2/ai' : '/v2/overview')
  }

  /** 서버 작업 공통: 등록 → 분석 대기(폴링) → 결과 */
  const runServer = async (start: () => Promise<ProjectSummary>, post?: (p: Project) => Project) => {
    setError(null)
    try {
      setBusy({ phase: '요청 보내는 중…' })
      const s = await start()
      const p = await api.waitForAnalysis(s.id, (st) => setBusy({ phase: `${STATUS_KO[st.status] ?? st.status}… ${st.stats.files ? `(파일 ${st.stats.files}개)` : ''}` }))
      setBusy({ phase: '결과 불러오는 중…' })
      open(post ? post(p) : p)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      void refresh()
    } finally {
      setBusy(null)
    }
  }

  const uploadFiles = async (list: { file: File; path: string }[], name: string) => {
    const picked = list.filter((x) => UPLOAD_EXT.test(x.path) && !SKIP_DIR.test(x.path) && !SKIP_FILE.test(x.path) && x.file.size <= 50 * 1024 * 1024)
    if (!picked.length) { setError('분석할 수 있는 소스 파일이 없습니다.'); return }
    if (picked.length > MAX_UPLOAD_FILES) { setError(`파일이 너무 많습니다 (${picked.length}개, 최대 ${MAX_UPLOAD_FILES}개). 소스 폴더만 선택하거나 ZIP으로 올려 주세요.`); return }
    if (online) {
      await runServer(() => api.upload(name, picked, (r) => setBusy({ phase: `업로드 중 ${Math.round(r * 100)}% (파일 ${picked.length}개)`, ratio: r })))
      return
    }
    // 서버 없이: 브라우저 규칙 분석 (Spring MVC + JSP + MyBatis 중심)
    const inputs: InputFile[] = []
    for (const x of picked) if (isSupportedPath(x.path) && x.file.size < 512 * 1024) inputs.push({ path: x.path, content: await x.file.text() })
    const p = analyzeProject(name, inputs, 'upload')
    p.engine = 'browser'
    open(p)
  }

  const onInput = (fl: FileList | null) => {
    if (!fl) return
    const list = [...fl].map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name }))
    const name = list[0]?.path.includes('/') ? list[0].path.split('/')[0] : list[0]?.file.name.replace(/\.zip$/i, '') ?? '업로드한 프로젝트'
    void uploadFiles(list, name)
  }

  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const out: { file: File; path: string }[] = []
    for (const it of [...e.dataTransfer.items]) {
      const entry = it.webkitGetAsEntry?.()
      if (entry) await readEntry(entry, '', out)
    }
    const name = out[0]?.path.includes('/') ? out[0].path.split('/')[0] : out[0]?.file.name.replace(/\.zip$/i, '') ?? '업로드한 프로젝트'
    void uploadFiles(out, name)
  }

  const loadSpringSample = () => {
    if (online) void runServer(() => api.paste(SAMPLE_NAME, SAMPLE_FILES), annotateSample)
    else open(buildSampleProject())
  }

  const openRecent = (s: ProjectSummary) => void runServer(async () => s, s.source === 'paste' && s.name === SAMPLE_NAME ? annotateSample : undefined)

  return (
    <div className="app">
      <Topbar tab={next}><span>›</span><b>코드 넣기</b></Topbar>
      <div className="import-scroll" style={{ flex: 1, overflow: 'auto' }}>
        <div className="import">
          <h1>프로젝트를 통째로 넣으면 업무 구조부터 보여드립니다</h1>
          <details className="scope-fold muted">
            <summary>분석할 수 있는 프로젝트 · 찾는 흐름 보기</summary>
            <div className="scope-body">
              <b>Spring MVC · JSP · MyBatis · JPA</b> 와 <b>React · TypeScript · Node.js(Express · NestJS · Next.js API) · Prisma</b> 프로젝트를 분석해
              <br /> 화면 → API 요청 → 서버 라우트 → 서비스 → 데이터 접근 → DB 로 이어지는 업무 흐름을 찾습니다.
            </div>
          </details>

          <div className={`engine ${online ? 'on' : health === 'checking' ? '' : 'off'}`}>
            {health === 'checking' ? '분석 서버 확인 중…'
              : online ? (
                <details className="engine-fold">
                  <summary>● 분석 서버 연결됨</summary>
                  <span className="engine-detail">Tree-sitter AST 분석 ({(health as Health).parsers.join(', ')}) · 저장소 {(health as Health).database}</span>
                </details>
              )
                : <>○ 분석 서버(FastAPI)에 연결할 수 없습니다 — 브라우저 규칙 분석으로 동작합니다 (Spring MVC 중심, React/Node 분석과 GitHub·ZIP 불가). <button className="btn small" onClick={() => void refresh()}>다시 확인</button></>}
          </div>

          {busy && (
            <div className="panel progress">
              <b>{busy.phase}</b>
              <div className="bar"><div style={{ width: `${Math.round((busy.ratio ?? 1) * 100)}%` }} className={busy.ratio === undefined ? 'indeterminate' : ''} /></div>
            </div>
          )}
          {error && <div className="warnbox" style={{ background: 'var(--bad-bg)', color: 'var(--bad)' }}>⚠ {error}</div>}

          <div className="import-grid">
            <div className="panel import-card">
              <span className="badge ok" style={{ alignSelf: 'flex-start' }}>추천</span>
              <h3>샘플로 시작하기</h3>
              <button className="sample-btn" disabled={!!busy} onClick={loadSpringSample}>
                <b>{SAMPLE_NAME}</b>
                <span>회원가입 · 아이디 중복 확인. 학습용 업무 흐름 · 코드 설명 · 모의 실행 시나리오 포함</span>
              </button>
              {samples.map((s) => (
                <button key={s.id} className="sample-btn" disabled={!!busy} onClick={() => void runServer(() => api.fromSample(s.id))}>
                  <b>{s.name}</b>
                  <span>{s.description}</span>
                </button>
              ))}
              {!online && <div className="small muted">React + Node 풀스택 샘플은 분석 서버가 필요합니다.</div>}
            </div>

            <div className="panel import-card">
              <h3>프로젝트 폴더 · 파일 · ZIP 올리기</h3>
              <div className={`dropzone ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
                프로젝트 폴더나 ZIP을 여기로 끌어다 놓으세요
                <div className="small" style={{ marginTop: 4 }}>node_modules · build · dist · target · 테스트 파일은 자동으로 제외합니다</div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <label className="btn">폴더 선택<input type="file" multiple hidden ref={(el) => { el?.setAttribute('webkitdirectory', '') }} onChange={(e) => onInput(e.target.files)} /></label>
                <label className="btn">파일 선택<input type="file" multiple hidden onChange={(e) => onInput(e.target.files)} /></label>
                <label className={`btn ${online ? '' : 'disabled'}`}>ZIP 선택<input type="file" accept=".zip" hidden disabled={!online} onChange={(e) => onInput(e.target.files)} /></label>
              </div>
            </div>

            <div className="panel import-card">
              <h3>GitHub 저장소</h3>
              <input className="text" placeholder="https://github.com/소유자/저장소" value={gh.url} onChange={(e) => setGh({ ...gh, url: e.target.value })} />
              <input className="text" placeholder="브랜치 (비우면 기본 브랜치)" value={gh.branch} onChange={(e) => setGh({ ...gh, branch: e.target.value })} />
              <div className="gh-token">
                <input className="text" type={gh.showToken ? 'text' : 'password'} autoComplete="off" spellCheck={false}
                  placeholder="비공개 저장소 토큰 (공개 저장소는 비워 두세요)" value={gh.token} onChange={(e) => setGh({ ...gh, token: e.target.value })} />
                <button type="button" className="btn small ghost" onClick={() => setGh({ ...gh, showToken: !gh.showToken })}>{gh.showToken ? '숨기기' : '보기'}</button>
              </div>
              <label className="small gh-remember">
                <input type="checkbox" checked={gh.remember} onChange={(e) => setGh({ ...gh, remember: e.target.checked })} /> 이 브라우저에 토큰 기억
              </label>
              <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={!online || !gh.url.trim() || !!busy} onClick={runGithub}>저장소 분석하기 →</button>
              <details className="scope-fold muted small">
                <summary>GitHub 분석 · 비공개 저장소 토큰 안내</summary>
                <div className="scope-body">
                  서버가 GitHub에서 ZIP을 내려받아 분석합니다. 비공개 저장소는{' '}
                  <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">Fine-grained 토큰</a>을
                  만들어 넣으세요 (해당 저장소만 선택, 권한은 <b>Contents: Read-only</b>, 짧은 만료 기간 권장).
                  토큰은 내려받을 때 한 번만 쓰고 서버에 저장하지 않습니다.
                </div>
              </details>
            </div>

            <div className="panel import-card">
              <h3>최근 분석한 프로젝트 <span className="small muted" style={{ fontWeight: 400 }}>· 이 브라우저에서 올린 것</span></h3>
              {!online ? <div className="small muted">분석 서버에 연결되면 표시됩니다.</div>
                : recent.length === 0 ? <div className="small muted">아직 없습니다.</div>
                  : (
                    <div className="recent">
                      {recent.slice(0, 30).map((s) => (
                        <div key={s.id} className="recent-row">
                          <div style={{ minWidth: 0 }}>
                            <div className="rn">{s.name}</div>
                            <div className="small muted">
                              {SOURCE_KO[s.source] ?? s.source} · <span className={`badge ${s.status === 'DONE' ? 'ok' : s.status === 'FAILED' ? 'bad' : 'warn'}`}>{STATUS_KO[s.status]}</span>
                              {s.stats.files ? ` · 파일 ${s.stats.files} · 기능 ${s.stats.features ?? 0}` : ''}
                              {s.stats.stacks?.length ? ` · ${s.stats.stacks.join(', ')}` : ''}
                            </div>
                          </div>
                          <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                            <button className="btn small" disabled={s.status !== 'DONE' || !!busy} onClick={() => openRecent(s)}>열기</button>
                            <button className="btn small ghost" title="다시 분석" disabled={!!busy || s.status === 'RUNNING'} onClick={() => void runServer(() => api.reanalyze(s.id))}>↻</button>
                            <button className="btn small ghost" title="삭제" onClick={async () => { if (confirm(`"${s.name}" 분석 결과를 삭제할까요?`)) { await api.remove(s.id); void refresh() } }}>✕</button>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
            </div>

            <div className="panel import-card wide">
              <h3>코드 붙여넣기</h3>
              <div className="small muted">여러 파일은 <code>// === 파일경로 ===</code> 줄로 구분합니다. 구분선이 없으면 한 파일로 분석합니다.</div>
              <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={PASTE_EXAMPLE} spellCheck={false} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn primary" disabled={!paste.trim() || !!busy} onClick={() => {
                  const files = parsePaste(paste)
                  if (online) void runServer(() => api.paste('붙여넣은 코드', files))
                  else { const p = analyzeProject('붙여넣은 코드', files, 'paste'); p.engine = 'browser'; open(p) }
                }}>분석하기 →</button>
                <button className="btn" onClick={() => setPaste(PASTE_EXAMPLE)}>예시 채우기</button>
              </div>
            </div>
          </div>
          <details className="scope-fold muted privacy-fold">
            <summary>🔒 분석 방식 · 저장 · 개인정보 안내</summary>
            <div className="scope-body">
              <ul className="privacy-list">
                <li>코드는 실행하지 않고 정적으로만 분석합니다.</li>
                <li>분석 서버를 쓰면 업로드한 소스와 분석 결과가 CodeFlow 서버 DB에 저장됩니다.</li>
                <li>프로젝트는 올린 브라우저에서만 보이며, 다른 브라우저에서는 목록 · 조회 · 삭제를 할 수 없습니다.</li>
                <li>최근 목록에서 ✕로 삭제하면 서버 DB에서도 그 프로젝트의 소스 파일 · 분석 결과 · 호출 · 의존 관계 · 업무 흐름이 모두 함께 지워집니다. 삭제는 되돌릴 수 없습니다.</li>
                <li>삭제 직전에 화면에 열어 둔 내용은 새로고침 전까지 브라우저에 남아 보일 수 있지만, 서버에는 남지 않습니다.</li>
                <li>검색창의 "AI 질문"을 쓰면 질문과, AI가 찾아 읽은 코드 일부가 Anthropic API(Claude)로 전송됩니다. 서버에 API 키가 없으면 질문과 검색으로 찾은 관련 코드 조각을 담아 claude.ai 새 탭을 엽니다(본인의 claude.ai 계정으로 전송되며, 프롬프트는 클립보드에도 복사됩니다).</li>
                <li>업무 흐름은 규칙 기반 "추정 초안"이므로 학습 시 검토가 필요합니다.</li>
              </ul>
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}

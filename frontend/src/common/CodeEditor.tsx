import Editor, { type OnMount } from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { useEffect, useRef, useState } from 'react'

export type HighlightKind = 'range' | 'exec' | 'concept'
export interface Highlight { start: number; end: number; kind: HighlightKind }
/** 글자 단위 표시: 변수 정의(def) · 사용(ref) 위치 */
export interface Mark {
  line: number; col: number; len: number; kind: 'def' | 'ref'
  /** 마우스를 올렸을 때 말풍선 (마크다운). {go} 자리에 goLabel이 「누르면 정의로 이동」 링크로 들어간다 */
  hover?: string
  goLabel?: string
}

// 말풍선 링크(command:) → 그 편집기의 onGoDef. 편집기마다 번호를 붙여 구분한다
const GO_CMD = 'codeflow.gotoDef'
const goHandlers = new Map<number, () => void>()
let goRegistered = false
let editorSeq = 0
const goLink = (editorId: number, label: string) =>
  `[${label.replace(/[[]]/g, '')}](command:${GO_CMD}?${encodeURIComponent(JSON.stringify([editorId]))} "누르면 정의로 이동합니다")`

interface Props {
  path: string
  value: string
  language: string
  highlights: Highlight[]
  /** key가 바뀔 때마다 해당 라인으로 스크롤 */
  reveal?: { line: number; key: number } | null
  onLineClick?: (line: number, opts: { ctrl: boolean; column: number }) => void
  marks?: Mark[]
  /** 말풍선의 정의 위치 링크를 눌렀을 때 */
  onGoDef?: () => void
  /** Ctrl(⌘)을 누른 채 마우스를 올린 곳이 이동할 수 있는 글자(파일명 등)면 그 범위 → 밑줄 · 손가락 커서 */
  linkAt?: (line: number, col: number) => { start: number; end: number } | null
  /** 코드 블록을 고르고 우클릭 → 「AI에게 이 코드 묻기」. 돌려준 문구를 잠깐 보여준다 */
  onAskAi?: (start: number, end: number) => string | void
}

const CLASS: Record<HighlightKind, [string, string]> = {
  range: ['hl-range', 'hl-range-gutter'],
  exec: ['hl-exec', 'hl-exec-gutter'],
  concept: ['hl-concept', 'hl-concept-gutter'],
}

export default function CodeEditor({ path, value, language, highlights, reveal, onLineClick, marks, onGoDef, linkAt, onAskAi }: Props) {
  const askRef = useRef(onAskAi)
  useEffect(() => { askRef.current = onAskAi }, [onAskAi])
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(t)
  }, [notice])
  const linkRef = useRef(linkAt)
  useEffect(() => { linkRef.current = linkAt }, [linkAt])
  const linkDecoRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null)
  const idRef = useRef(0)
  if (!idRef.current) idRef.current = ++editorSeq
  const goRef = useRef(onGoDef)
  useEffect(() => { goRef.current = onGoDef }, [onGoDef])
  useEffect(() => {
    const id = idRef.current
    goHandlers.set(id, () => goRef.current?.())
    return () => { goHandlers.delete(id) }
  }, [])
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const decoRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null)
  const markRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null)
  const clickRef = useRef(onLineClick)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    clickRef.current = onLineClick
  }, [onLineClick])

  const handleMount: OnMount = (editor, monaco) => {
    // 휴대폰 키보드 방지 (보조): 편집기 입력란이 키보드를 부르지 않게 한다
    editor.getDomNode()?.querySelectorAll('textarea').forEach((t) => { t.setAttribute('inputmode', 'none'); t.readOnly = true })
    if (!goRegistered) {
      goRegistered = true
      monaco.editor.registerCommand(GO_CMD, (_acc: unknown, id: number) => goHandlers.get(id)?.())
    }
    editorRef.current = editor
    // 우클릭 메뉴: 코드를 고른 상태에서만 보인다
    if (askRef.current) {
      editor.addAction({
        id: 'codeflow.askAi',
        label: '🤖 AI에게 이 코드 묻기',
        precondition: 'editorHasSelection',
        contextMenuGroupId: 'navigation',
        contextMenuOrder: 0,
        run: (ed) => {
          const sel = ed.getSelection()
          if (!sel || sel.isEmpty()) return
          // 다음 줄 첫 칸까지 고른 경우 그 줄은 뺀다
          const end = sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber ? sel.endLineNumber - 1 : sel.endLineNumber
          const msg = askRef.current?.(sel.startLineNumber, end)
          if (msg) setNotice(msg)
        },
      })
    }
    decoRef.current = editor.createDecorationsCollection()
    markRef.current = editor.createDecorationsCollection()
    linkDecoRef.current = editor.createDecorationsCollection()
    // Ctrl + 마우스 올리기 → 이동할 수 있는 파일명에 밑줄 (Ctrl을 나중에 눌러도 · 떼면 지운다)
    let lastPos: { line: number; col: number } | null = null
    const showLink = (ctrl: boolean) => {
      const hit = ctrl && lastPos ? linkRef.current?.(lastPos.line, lastPos.col) ?? null : null
      linkDecoRef.current?.set(hit && lastPos ? [{ range: { startLineNumber: lastPos.line, startColumn: hit.start, endLineNumber: lastPos.line, endColumn: hit.end }, options: { inlineClassName: 'ctrl-link' } }] : [])
    }
    editor.onMouseMove((e) => {
      const pos = e.target.position
      lastPos = pos && e.target.type === 6 /* CONTENT_TEXT */ ? { line: pos.lineNumber, col: pos.column } : null
      showLink(e.event.ctrlKey || e.event.metaKey)
    })
    editor.onMouseLeave(() => { lastPos = null; showLink(false) })
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Control' || ev.key === 'Meta') showLink(ev.type === 'keydown') }
    const onBlur = () => showLink(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('blur', onBlur)
    editor.onDidDispose(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur) })
    editor.onMouseDown((e) => {
      const line = e.target.position?.lineNumber
      if (!line) return
      clickRef.current?.(line, { ctrl: e.event.ctrlKey || e.event.metaKey, column: e.target.position?.column ?? 0 })
    })
    // 엔터 = 커서 위치를 왼쪽 클릭한 것과 같다 (Ctrl+엔터 = Ctrl+클릭: 정의로 이동). 방향키로 커서를 옮긴 뒤 쓴다
    editor.onKeyDown((e) => {
      if (e.keyCode !== monaco.KeyCode.Enter || e.altKey || e.shiftKey) return
      const pos = editor.getPosition()
      if (!pos) return
      e.preventDefault()
      e.stopPropagation()
      clickRef.current?.(pos.lineNumber, { ctrl: e.ctrlKey || e.metaKey, column: pos.column })
    })
    setReady(true)
  }

  useEffect(() => {
    if (!ready || !decoRef.current) return
    decoRef.current.set(
      highlights.map((h) => ({
        range: { startLineNumber: h.start, startColumn: 1, endLineNumber: h.end, endColumn: 1 },
        options: { isWholeLine: true, className: CLASS[h.kind][0], linesDecorationsClassName: CLASS[h.kind][1] },
      })),
    )
  }, [highlights, ready, path, value])

  useEffect(() => {
    if (!ready || !markRef.current) return
    markRef.current.set(
      (marks ?? []).map((m) => ({
        range: { startLineNumber: m.line, startColumn: m.col, endLineNumber: m.line, endColumn: m.col + m.len },
        options: {
          inlineClassName: m.kind === 'def' ? 'id-def' : 'id-ref',
          hoverMessage: m.hover
            ? { value: m.goLabel ? m.hover.replace('{go}', goLink(idRef.current, m.goLabel)) : m.hover, isTrusted: { enabledCommands: [GO_CMD] } }
            : undefined,
          overviewRuler: { color: m.kind === 'def' ? '#16a34a' : '#2f6fd8', position: 4 },
        },
      })),
    )
  }, [marks, ready, path, value])

  useEffect(() => {
    if (!ready || !reveal || !editorRef.current) return
    // 모델 전환 직후에도 정확히 스크롤되도록 다음 프레임에 실행. 선택 범위가 아래로 이어지도록 위쪽에 배치한다.
    const id = requestAnimationFrame(() => editorRef.current?.revealLineNearTop(reveal.line))
    return () => cancelAnimationFrame(id)
  }, [reveal, ready, path])

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
    {notice && <div className="editor-notice" role="status" onClick={() => setNotice(null)}>{notice}</div>}
    <Editor
      path={path}
      value={value}
      language={language}
      theme="vs"
      onMount={handleMount}
      options={{
        readOnly: true,
        // 휴대폰: 코드를 눌러도 키보드가 뜨지 않게. EditContext 대신 textarea를 써야 domReadOnly(입력란 읽기 전용)가 적용된다
        editContext: false,
        minimap: { enabled: false },
        fontSize: 13,
        lineHeight: 20,
        scrollBeyondLastLine: false,
        automaticLayout: true,
        glyphMargin: false,
        folding: true,
        lineDecorationsWidth: 12,
        renderLineHighlight: 'none',
        // 같은 기호 강조는 직접 계산한 정의 · 사용 표시(marks)로 한다
        occurrencesHighlight: 'off',
        selectionHighlight: false,
        domReadOnly: true,
        // 주소(URL) 자동 링크 밑줄 끄기: 밑줄은 이동 가능한 곳에만 (linkAt)
        links: false,
        padding: { top: 6 },
        fontFamily: "'JetBrains Mono', 'D2Coding', Consolas, monospace",
      }}
    />
    </div>
  )
}

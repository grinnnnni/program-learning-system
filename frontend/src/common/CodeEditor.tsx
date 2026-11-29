import Editor, { type OnMount } from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { useEffect, useRef, useState } from 'react'

export type HighlightKind = 'range' | 'exec' | 'concept'
export interface Highlight { start: number; end: number; kind: HighlightKind }

interface Props {
  path: string
  value: string
  language: string
  highlights: Highlight[]
  /** key가 바뀔 때마다 해당 라인으로 스크롤 */
  reveal?: { line: number; key: number } | null
  onLineClick?: (line: number, opts: { ctrl: boolean }) => void
}

const CLASS: Record<HighlightKind, [string, string]> = {
  range: ['hl-range', 'hl-range-gutter'],
  exec: ['hl-exec', 'hl-exec-gutter'],
  concept: ['hl-concept', 'hl-concept-gutter'],
}

export default function CodeEditor({ path, value, language, highlights, reveal, onLineClick }: Props) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const decoRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null)
  const clickRef = useRef(onLineClick)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    clickRef.current = onLineClick
  }, [onLineClick])

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor
    decoRef.current = editor.createDecorationsCollection()
    editor.onMouseDown((e) => {
      const line = e.target.position?.lineNumber
      if (!line) return
      clickRef.current?.(line, { ctrl: e.event.ctrlKey || e.event.metaKey })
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
    if (!ready || !reveal || !editorRef.current) return
    // 모델 전환 직후에도 정확히 스크롤되도록 다음 프레임에 실행. 선택 범위가 아래로 이어지도록 위쪽에 배치한다.
    const id = requestAnimationFrame(() => editorRef.current?.revealLineNearTop(reveal.line))
    return () => cancelAnimationFrame(id)
  }, [reveal, ready, path])

  return (
    <Editor
      path={path}
      value={value}
      language={language}
      theme="vs"
      onMount={handleMount}
      options={{
        readOnly: true,
        minimap: { enabled: false },
        fontSize: 13,
        lineHeight: 20,
        scrollBeyondLastLine: false,
        automaticLayout: true,
        glyphMargin: false,
        folding: true,
        lineDecorationsWidth: 12,
        renderLineHighlight: 'none',
        domReadOnly: true,
        padding: { top: 6 },
        fontFamily: "'JetBrains Mono', 'D2Coding', Consolas, monospace",
      }}
    />
  )
}

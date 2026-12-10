// 코드에서 변수 · 함수 이름을 누르면 정의 위치와 사용 위치를 보여준다 (VS Code의 기호 강조 · 정의로 이동)
// - 정의: 초록 테두리, 사용: 파란 배경 (코드 편집기 오른쪽 스크롤 막대에도 표시)
// - Ctrl+클릭: 정의로 바로 이동
import { useMemo, useState } from 'react'
import type { Mark } from '../../common/CodeEditor.tsx'
import { identAt, type IdentInfo } from '../identRefs.ts'
import { useV2 } from '../store.ts'
import type { Project, SourceFile } from '../types.ts'
import { fileName } from '../views/shared.ts'

export function useIdent(project: Project | null, file: SourceFile | null) {
  const [cur, setCur] = useState<{ file: string; info: IdentInfo } | null>(null)
  const info = cur && file && cur.file === file.path ? cur.info : null

  const marks: Mark[] = useMemo(() => {
    if (!info) return []
    const def = info.def
    return info.refs.map((r) => {
      const isDef = !!def && r.line === def.line && r.col === def.col
      return {
        ...r,
        kind: isDef ? 'def' as const : 'ref' as const,
        hover: isDef ? `**${info.name}** 정의 — ${def!.kind}` : def ? `**${info.name}** — L${def.line}에서 정의 (${def.kind})` : info.ext ? `**${info.name}** — ${fileName(info.ext.file)}:${info.ext.line}에서 정의` : undefined,
      }
    })
  }, [info])

  const goDef = (i: IdentInfo | null = info) => {
    if (!i) return false
    if (i.def) { useV2.setState({ reveal: { line: i.def.line, key: Date.now() } }); return true }
    if (i.ext) { useV2.getState().open(i.ext.file, i.ext.line); useV2.getState().pickLine(i.ext.file, i.ext.line); return true }
    return false
  }

  /** 코드 클릭: 이름 위면 정의 · 사용을 표시한다. ctrl이면 정의로 이동. 이동했으면 true */
  const onClick = (line: number, column: number, ctrl: boolean): boolean => {
    if (!file) return false
    const i = column > 0 ? identAt(file, line, column, project) : null
    setCur(i ? { file: file.path, info: i } : null)
    return ctrl && goDef(i)
  }

  return { info, marks, onClick, goDef: () => goDef(), clear: () => setCur(null) }
}

export default function IdentBar({ info, onGo, onClose }: { info: IdentInfo; onGo: () => void; onClose: () => void }) {
  const { def, ext } = info
  const uses = info.refs.filter((r) => !def || r.line !== def.line || r.col !== def.col)
  const reveal = (line: number) => useV2.setState({ reveal: { line, key: Date.now() } })
  return (
    <div className="ident-bar">
      <div className="ib-row">
        <code className="ib-name">{info.name}</code>
        {def && <span className="badge ok">{def.kind}</span>}
        {ext && <span className="badge gray">{ext.kind}</span>}
        <span className="small muted">{def ? `정의 L${def.line}` : ext ? `정의 ${fileName(ext.file)}:${ext.line}` : '정의 없음'} · 사용 {uses.length}곳</span>
        <span style={{ flex: 1 }} />
        {(def || ext) && <button className="btn small" onClick={onGo} title="Ctrl+클릭으로도 이동합니다">{ext ? `${fileName(ext.file)} 열기 →` : '정의로 이동'}</button>}
        <button className="btn small ghost" onClick={onClose} title="강조 지우기">✕</button>
      </div>
      {(def || ext) && <div className="ib-code" onClick={onGo} title="정의로 이동"><span className="mono small muted">L{def?.line ?? ext!.line}</span> <code>{def?.code ?? ext!.code}</code></div>}
      {info.note && <div className="small muted">{info.note}</div>}
      {uses.length > 0 && (
        <div className="chips">
          {[...new Set(uses.map((u) => u.line))].slice(0, 30).map((l) => <button key={l} className="chip" onClick={() => reveal(l)}>L{l}</button>)}
        </div>
      )}
    </div>
  )
}

// 코드에서 변수 · 함수 이름을 누르면 정의 위치와 사용 위치를 보여준다 (VS Code의 기호 강조 · 정의로 이동)
// - 정의: 초록 테두리, 사용: 파란 배경 (코드 편집기 오른쪽 스크롤 막대에도 표시)
// - Ctrl+클릭: 정의로 바로 이동
import { useMemo, useState } from 'react'
import type { Mark } from '../../common/CodeEditor.tsx'
import Arrow from '../../common/Arrow.tsx'
import { identAt, importTargetFor, linkRangeAt, type IdentInfo } from '../identRefs.ts'
import { traceData } from '../dataFlow.ts'
import { useDataTrace } from './DataFlowPanel.tsx'
import { useV2 } from '../store.ts'
import type { Project, SourceFile } from '../types.ts'
import { fileName } from '../views/shared.ts'

export function useIdent(project: Project | null, file: SourceFile | null) {
  // 누른 이름과 그 위치 (데이터 따라가기는 이 위치에서 시작한다)
  const [cur, setCur] = useState<{ file: string; info: IdentInfo; line: number; col: number } | null>(null)
  const info = cur && file && cur.file === file.path ? cur.info : null

  const marks: Mark[] = useMemo(() => {
    if (!info) return []
    const def = info.def
    return info.refs.map((r) => {
      const isDef = !!def && r.line === def.line && r.col === def.col
      return {
        ...r,
        kind: isDef ? 'def' as const : 'ref' as const,
        hover: isDef ? `**${info.name}** 정의 — ${def!.kind}` : def ? `**${info.name}** — {go}에서 정의 (${def.kind})` : info.ext ? `**${info.name}** — {go}에서 정의` : undefined,
        goLabel: isDef ? undefined : def ? `L${def.line}` : info.ext ? `${fileName(info.ext.file)}:${info.ext.line}` : undefined,
      }
    })
  }, [info])

  const goDef = (i: IdentInfo | null = info) => {
    if (!i) return false
    // 같은 파일 안의 정의도 이동 이력(◀ ▶)에 남긴다
    if (i.def && file) { useV2.getState().jumpTo(file.path, i.def.line); return true }
    if (i.ext) { useV2.getState().jumpTo(i.ext.file, i.ext.line); return true }
    return false
  }

  /** 코드 클릭: 이름 위면 정의 · 사용을 표시한다. ctrl이면 정의로 이동. 이동했으면 true */
  const onClick = (line: number, column: number, ctrl: boolean): boolean => {
    if (!file) return false
    const i = column > 0 ? identAt(file, line, column, project) : null
    setCur(i ? { file: file.path, info: i, line, col: column } : null)
    // Ctrl+클릭: 누른 줄을 「돌아올 위치」로 기록한 뒤 이동한다 (◀ 로 여기로 돌아온다)
    // (화면이 이미 이 줄 · 블록을 골라 두었으면 그대로 둔다)
    const now = useV2.getState().sel.line
    if (ctrl && !(now && now.file === file.path && now.line === line)) useV2.getState().pickLine(file.path, line)
    // 경로 문자열('./FileTree.tsx')을 Ctrl+클릭: 그 파일을 연다
    if (ctrl && !i) {
      const t = importTargetFor(project, file, line, null)
      if (t) { useV2.getState().jumpTo(t.file, t.line); return true }
    }
    return ctrl && goDef(i)
  }

  /** Ctrl+마우스 올리기: 이동할 수 있는 곳(import 경로 · 정의가 다른 곳에 있는 이름)의 범위 → 밑줄 */
  const linkAt = (line: number, col: number) => (file ? linkRangeAt(project, file, line, col) : null)

  /** 누른 이름이 어디서 와서 어디로 가는지 → 데이터 따라가기 패널 */
  const trace = () => {
    if (!cur || !project || !file || cur.file !== file.path) return
    useDataTrace.getState().show(traceData(project, file, cur.line, cur.col))
  }

  return { info, marks, onClick, goDef: () => goDef(), clear: () => setCur(null), linkAt, trace }
}

export default function IdentBar({ info, onGo, onClose, onTrace }: { info: IdentInfo; onGo: () => void; onClose: () => void; onTrace?: () => void }) {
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
        {(def || ext) && <button className="btn small" onClick={onGo} title={ext ? `${fileName(ext.file)} 열기 (Ctrl+클릭으로도 이동합니다)` : 'Ctrl+클릭으로도 이동합니다'}>{ext ? <>파일 열기 <Arrow /></> : <>정의로 이동 <Arrow /></>}</button>}
        {onTrace && <button className="btn small df-open" onClick={onTrace} title="이 값이 어디서 와서 어디로 가는지, 이름이 바뀌는 곳을 따라갑니다">🔗 데이터 따라가기</button>}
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

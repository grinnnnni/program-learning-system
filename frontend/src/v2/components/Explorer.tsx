// 문법 학습 · 업무 학습이 함께 쓰는 Project Explorer (숨기기 / 보이기 상태도 공유)
import type { SourceFile } from '../types.ts'
import { useV2 } from '../store.ts'
import FileTree from './FileTree.tsx'

function SidebarIcon({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
      <path d="M6 2.75v10.5" />
      {open ? <path d="M10.5 6.2 8.8 8l1.7 1.8" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M9 6.2 10.7 8 9 9.8" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

interface Props { files: SourceFile[]; active: string | null; highlight: Set<string>; hint: string; onOpen: (path: string) => void }

export default function Explorer({ files, active, highlight, hint, onOpen }: Props) {
  const toggle = useV2((s) => s.toggleExplorer)
  return (
    <section className="panel col explorer">
      <div className="panel-head exp-head" title={hint}>
        <span>Project Explorer</span>
        <button type="button" className="icon-btn" onClick={toggle} title="탐색기 숨기기" aria-label="Project Explorer 숨기기"><SidebarIcon open /></button>
      </div>
      <FileTree files={files} active={active} highlight={highlight} onOpen={onOpen} />
    </section>
  )
}

/** 탐색기를 숨겼을 때 왼쪽에 남는 얇은 막대 */
export function ExplorerRail() {
  const toggle = useV2((s) => s.toggleExplorer)
  return (
    <div className="exp-rail">
      <button type="button" className="icon-btn" onClick={toggle} title="탐색기 보이기" aria-label="Project Explorer 보이기"><SidebarIcon open={false} /></button>
      <button type="button" className="exp-rail-label" onClick={toggle}>Project Explorer</button>
    </div>
  )
}

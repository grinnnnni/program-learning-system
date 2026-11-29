// Project Explorer: 전체 프로젝트 파일 탐색 (단일 하위 폴더는 VS Code처럼 한 줄로 압축)
import { useMemo, useState } from 'react'
import { LAYER_INFO, type SourceFile } from '../types.ts'

interface Dir { name: string; path: string; dirs: Dir[]; files: SourceFile[] }

function buildTree(files: SourceFile[]): Dir {
  const root: Dir = { name: '', path: '', dirs: [], files: [] }
  for (const f of files) {
    const parts = f.path.split('/')
    let cur = root
    parts.slice(0, -1).forEach((part) => {
      let d = cur.dirs.find((x) => x.name === part)
      if (!d) { d = { name: part, path: cur.path ? `${cur.path}/${part}` : part, dirs: [], files: [] }; cur.dirs.push(d) }
      cur = d
    })
    cur.files.push(f)
  }
  const compact = (d: Dir): Dir => {
    let c = d
    while (c.dirs.length === 1 && c.files.length === 0 && c !== root) {
      const only = c.dirs[0]
      c = { ...only, name: `${c.name}/${only.name}` }
    }
    return { ...c, dirs: c.dirs.map(compact) }
  }
  return { ...root, dirs: root.dirs.map(compact) }
}

interface Props { files: SourceFile[]; active: string | null; highlight: Set<string>; onOpen: (path: string) => void }

export default function FileTree({ files, active, highlight, onOpen }: Props) {
  const tree = useMemo(() => buildTree(files), [files])
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const toggle = (p: string) => setClosed((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n })

  const render = (d: Dir, depth: number) => (
    <div key={d.path}>
      {d.name && (
        <button className="tree-row" style={{ paddingLeft: 6 + depth * 12 }} onClick={() => toggle(d.path)} title={d.path}>
          <span style={{ width: 10, color: 'var(--subtle)' }}>{closed.has(d.path) ? '▸' : '▾'}</span>
          <span style={{ color: '#5b6474' }}>{d.name}</span>
        </button>
      )}
      {!closed.has(d.path) && (
        <>
          {d.dirs.map((x) => render(x, d.name ? depth + 1 : depth))}
          {d.files.map((f) => (
            <button key={f.path} title={`${f.path} · ${LAYER_INFO[f.layer].title}`}
              className={`tree-row ${f.path === active ? 'active' : ''} ${highlight.has(f.path) ? 'inchain' : ''}`}
              style={{ paddingLeft: 18 + (d.name ? depth + 1 : depth) * 12 }} onClick={() => onOpen(f.path)}>
              <span className="dot" style={{ background: LAYER_INFO[f.layer].dark }} />
              {f.name}
            </button>
          ))}
        </>
      )}
    </div>
  )
  return <div className="tree">{render(tree, 0)}</div>
}

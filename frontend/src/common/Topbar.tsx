// 상단 메뉴: [문법 학습 ▾ (문법 학습 · AI 학습)] [업무 학습] — 같은 프로젝트(트리)를 여러 관점으로 본다
// 문법 학습은 하위 메뉴를 가진다: 마우스를 올리거나 누르면 아래로 펼쳐진다. 업무 학습 설명은 말풍선으로 보인다.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useV2 } from '../v2/store.ts'
import { importPath, lastPath, type TabId } from './tabs.ts'

const TABS: Record<TabId, { label: string; tip: string }> = {
  syntax: { label: '문법 학습', tip: '함수 흐름도 · 문법 설명 · 실행 순서 따라가기' },
  ai: { label: 'AI 학습', tip: '코드를 골라 AI에게 질문하고 설명을 받기' },
  biz: { label: '업무 학습', tip: '업무 구조 · 업무 / 실행 / 구조 세 관점 분석' },
}

/** 상단 메뉴 묶음: 문법 학습 아래에 문법 학습 · AI 학습 */
const SYNTAX_GROUP: TabId[] = ['syntax', 'ai']

interface Props { tab: TabId | null; children?: ReactNode; right?: ReactNode }

export default function Topbar({ tab, children, right }: Props) {
  const project = useV2((s) => s.project)
  const href = (t: TabId) => (project ? lastPath(t) : importPath(t))
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const groupRef = useRef<HTMLDivElement>(null)

  // 화면이 바뀌면 닫고, 바깥을 누르거나 Esc를 누르면 닫는다
  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (!groupRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  const inSyntax = tab != null && SYNTAX_GROUP.includes(tab)
  return (
    <header className="topbar">
      <span className="brand">Code<span>Flow</span></span>
      <nav className="vtabs" role="tablist" aria-label="학습 화면">
        <div className={`vgroup ${open ? 'open' : ''}`} ref={groupRef}>
          <button type="button" role="tab" aria-selected={inSyntax} aria-haspopup="menu" aria-expanded={open}
            className={`vtab syntax ${inSyntax ? 'active' : ''}`} onClick={() => setOpen((v) => !v)}>
            문법 학습
            {tab === 'ai' && <span className="vtab-sub">› {TABS.ai.label}</span>}
            <span className="vcaret" aria-hidden="true">▾</span>
          </button>
          <div className="vmenu" role="menu" aria-label="문법 학습 메뉴">
            {SYNTAX_GROUP.map((t) => (
              <Link key={t} role="menuitem" className={`vmenu-item ${tab === t ? 'on' : ''}`} to={href(t)} onClick={() => setOpen(false)}>
                <b>{TABS[t].label}</b>
                <span>{TABS[t].tip}</span>
              </Link>
            ))}
          </div>
        </div>
        <Link role="tab" aria-selected={tab === 'biz'} className={`vtab biz ${tab === 'biz' ? 'active' : ''}`} to={href('biz')}>
          {TABS.biz.label}
          <span className="vtip" role="tooltip">{TABS.biz.tip}</span>
        </Link>
      </nav>
      {project && (
        <Link className="proj-chip" to={importPath(tab ?? 'biz')} title={`${project.name}\n누르면 다른 코드(프로젝트)를 넣습니다`}>
          <span aria-hidden="true">📁</span><b>{project.name}</b>
        </Link>
      )}
      <div className="crumbs">{children}</div>
      <div className="spacer" />
      {right}
    </header>
  )
}

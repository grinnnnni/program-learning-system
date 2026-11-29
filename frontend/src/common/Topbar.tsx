// 상단 탭: [문법 학습] [업무 학습] — 같은 프로젝트(트리)를 두 관점으로 본다 · 오른쪽 끝 [이전판 예제]
// 탭 설명은 마우스를 올리면 아래에 말풍선으로 보인다.
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useV2 } from '../v2/store.ts'
import { importPath, lastPath, type TabId } from './tabs.ts'

const TABS: Record<TabId, { label: string; tip: string }> = {
  syntax: { label: '문법 학습', tip: '함수 흐름도 · 문법 설명 · 실행 순서 따라가기' },
  biz: { label: '업무 학습', tip: '업무 구조 · 업무 / 실행 / 구조 세 관점 분석' },
  v1: { label: '이전판 예제', tip: '설계서 이전판 · 문법 주제별 고정 예제' },
}

interface Props { tab: TabId | null; children?: ReactNode; right?: ReactNode }

export default function Topbar({ tab, children, right }: Props) {
  const project = useV2((s) => s.project)
  const href = (t: TabId) => (t === 'v1' || project ? lastPath(t) : importPath(t))
  const tabLink = (t: TabId) => (
    <Link key={t} role="tab" aria-selected={tab === t} className={`vtab ${t} ${tab === t ? 'active' : ''}`} to={href(t)}>
      {TABS[t].label}
      <span className="vtip" role="tooltip">{TABS[t].tip}</span>
    </Link>
  )

  return (
    <header className="topbar">
      <span className="brand">Code<span>Flow</span></span>
      <nav className="vtabs" role="tablist" aria-label="학습 화면">
        {tabLink('syntax')}
        {tabLink('biz')}
      </nav>
      {project && tab !== 'v1' && (
        <Link className="proj-chip" to={importPath(tab ?? 'biz')} title={`${project.name}\n누르면 다른 코드(프로젝트)를 넣습니다`}>
          <span aria-hidden="true">📁</span><b>{project.name}</b>
        </Link>
      )}
      <div className="crumbs">{children}</div>
      <div className="spacer" />
      {right}
      <nav className="vtabs" aria-label="이전판">{tabLink('v1')}</nav>
    </header>
  )
}

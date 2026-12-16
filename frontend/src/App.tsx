import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useV2 } from './v2/store.ts'
import { importPath, lastPath, lastTab, rememberPath } from './common/tabs.ts'
import ImportPage from './v2/pages/ImportPage.tsx'
import OverviewPage from './v2/pages/OverviewPage.tsx'
import SyntaxPage from './v2/pages/SyntaxPage.tsx'
import AiLearnPage from './v2/pages/AiLearnPage.tsx'
import WorkspacePage from './v2/pages/WorkspacePage.tsx'

function StartTab() {
  const t = lastTab()
  const hasProject = useV2((s) => !!s.project)
  return <Navigate to={hasProject ? lastPath(t) : importPath(t)} replace />
}

export default function App() {
  const { pathname } = useLocation()
  useEffect(() => { rememberPath(pathname) }, [pathname])

  return (
    <Routes>
      <Route path="/" element={<StartTab />} />
      <Route path="/v2" element={<ImportPage />} />
      <Route path="/v2/overview" element={<OverviewPage />} />
      <Route path="/v2/workspace" element={<WorkspacePage />} />
      <Route path="/v2/syntax" element={<SyntaxPage />} />
      <Route path="/v2/ai" element={<AiLearnPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

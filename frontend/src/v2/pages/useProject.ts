import { useEffect } from 'react'
import { buildSampleProject } from '../sample.ts'
import { useV2 } from '../store.ts'
import type { Feature } from '../types.ts'

/** 업무 기능을 찾지 못한 프로젝트에서 구조도만 보여줄 때 쓰는 가상 기능 */
export const PROJECT_ONLY: Feature = { id: '__project__', entry: '', name: '프로젝트 전체', viewSymbols: [], chain: [], tables: [] }

/** 프로젝트가 없으면(새로고침 등) 샘플 프로젝트를 불러온다 */
export function useProjectFeature() {
  const project = useV2((s) => s.project)
  const featureId = useV2((s) => s.featureId)
  const setProject = useV2((s) => s.setProject)
  useEffect(() => {
    if (!project) setProject(buildSampleProject())
  }, [project, setProject])
  const feature = project?.features.find((f) => f.id === featureId) ?? project?.features[0] ?? null
  return { project, feature }
}

// 프로젝트 검색: 파일명 · 소스코드(주석 제외) · 주석(주석 안만)
// 줄 단위로 찾고, 찾은 위치(열)는 원래 줄 기준이라 결과에서 그대로 강조할 수 있다.
import { mask } from './analyzer.ts'
import type { Project, SourceFile } from './types.ts'

export type SearchMode = 'file' | 'code' | 'comment'
export const SEARCH_MODES: { id: SearchMode; label: string; placeholder: string }[] = [
  { id: 'file', label: '파일명', placeholder: '파일 이름 · 경로 검색' },
  { id: 'code', label: '소스코드', placeholder: '코드 검색 (주석 제외)' },
  { id: 'comment', label: '주석', placeholder: '주석 내용 검색' },
]

export interface SearchHit { file: string; line: number; text: string; start: number; end: number }
export interface SearchResult { hits: SearchHit[]; total: number; files: number }

/** 파일 종류별 주석 규칙으로 줄을 "코드만" · "주석만"으로 나눈다 (열 위치는 원래 줄과 같다) */
const splitCache = new WeakMap<string[], { code: string[]; comment: string[] }>()
function split(f: SourceFile): { code: string[]; comment: string[] } {
  const hit = splitCache.get(f.lines)
  if (hit) return hit
  const ext = (f.path.split('.').pop() ?? '').toLowerCase()
  let code: string[]
  if (['java', 'kt', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'c', 'cpp', 'cs', 'go', 'scss', 'less'].includes(ext)) {
    code = mask(f.lines, { backtick: !['java', 'kt', 'c', 'cpp', 'cs', 'go'].includes(ext) }).code
  } else if (ext === 'py') {
    code = mask(f.lines, { python: true }).code
  } else if (['jsp', 'html', 'htm', 'vue'].includes(ext)) {
    code = mask(f.lines, { html: true, backtick: true }).code
  } else if (['xml', 'svg'].includes(ext)) {
    code = mask(f.lines, { html: true, lineComment: false }).code
  } else if (ext === 'css') {
    code = mask(f.lines, { lineComment: false }).code
  } else if (ext === 'sql') {
    code = mask(f.lines, { lineComment: false }).code.map((l) => l.replace(/--.*$/, (x) => ' '.repeat(x.length)))
  } else if (['yml', 'yaml', 'properties', 'sh', 'py', 'rb', 'toml', 'conf', 'env'].includes(ext)) {
    code = f.lines.map((l) => l.replace(/(^|\s)#.*$/, (x) => ' '.repeat(x.length)))
  } else {
    code = f.lines // JSON 등: 주석 없음
  }
  // 주석 = 원래 줄에서 코드 쪽이 지워진(공백이 된) 글자들
  const comment = f.lines.map((orig, i) => {
    const c = code[i] ?? ''
    let out = ''
    for (let k = 0; k < orig.length; k++) out += c[k] === ' ' && orig[k] !== ' ' ? orig[k] : ' '
    return out
  })
  const v = { code, comment }
  splitCache.set(f.lines, v)
  return v
}

export function searchProject(p: Project, mode: SearchMode, query: string, limit = 200): SearchResult {
  const q = query.trim().toLowerCase()
  const hits: SearchHit[] = []
  let total = 0
  const files = new Set<string>()
  if (!q) return { hits, total, files: 0 }
  for (const f of p.files) {
    if (mode === 'file') {
      const idx = f.path.toLowerCase().indexOf(q)
      if (idx < 0) continue
      total++
      files.add(f.path)
      if (hits.length < limit) hits.push({ file: f.path, line: 1, text: f.path, start: idx, end: idx + q.length })
      continue
    }
    const src = mode === 'code' ? split(f).code : split(f).comment
    for (let i = 0; i < src.length; i++) {
      const idx = src[i].toLowerCase().indexOf(q)
      if (idx < 0) continue
      total++
      files.add(f.path)
      if (hits.length < limit) hits.push({ file: f.path, line: i + 1, text: f.lines[i], start: idx, end: idx + q.length })
    }
  }
  return { hits, total, files: files.size }
}

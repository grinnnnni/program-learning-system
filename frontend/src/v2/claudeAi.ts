// claude.ai로 질문하기: 서버에 Anthropic API 키가 없을 때 쓰는 방법.
// 질문 낱말로 프로젝트를 먼저 검색해 관련 코드 조각(줄 번호 포함)을 프롬프트에 담고,
// claude.ai 새 대화(https://claude.ai/new?q=...)를 연다. 사용자의 claude.ai 계정으로 답을 받는다.
import { searchProject } from './search.ts'
import type { Project } from './types.ts'

const CLAUDE_NEW = 'https://claude.ai/new?q='
/** 주소 길이 한도 (인코딩 후). 너무 길면 브라우저 · 서버가 주소를 자른다 */
const MAX_URL = 7500
const CONTEXT = 3 // 찾은 줄 앞뒤로 보여줄 줄 수

// 한국어 조사 · 흔한 질문 낱말은 검색어에서 뺀다
const STOP = new Set(['어디', '어디에', '어디서', '무엇', '뭐', '어떻게', '코드', '처리', '부분', '기능', '있어', '있나요', '하는', '되는', '하나요', '에서', '은', '는', '이', '가', '을', '를', 'the', 'where', 'how', 'what', 'is', 'are', 'and'])
const JOSA = /(은|는|이|가|을|를|에서|에|의|로|으로|와|과|도|만|하는|되는|할|된|하고)$/

function keywords(question: string): string[] {
  const out: string[] = []
  for (let w of question.split(/[^\p{L}\p{N}_]+/u)) {
    if (/[가-힣]/.test(w) && w.length > 2) w = w.replace(JOSA, '')
    if (w.length < 2 || STOP.has(w.toLowerCase())) continue
    if (!out.includes(w)) out.push(w)
  }
  return out.slice(0, 6)
}

interface Snip { file: string; from: number; to: number }

/** 질문과 관련 있어 보이는 코드 위치 (파일 · 줄 범위) */
function relatedSnippets(p: Project, question: string): { snips: Snip[]; files: string[] } {
  const snips: Snip[] = []
  const files = new Set<string>()
  for (const k of keywords(question)) {
    for (const h of searchProject(p, 'file', k, 5).hits) files.add(h.file)
    for (const mode of ['code', 'comment'] as const) {
      for (const h of searchProject(p, mode, k, 8).hits) {
        const from = Math.max(1, h.line - CONTEXT)
        const to = h.line + CONTEXT
        const near = snips.find((s) => s.file === h.file && from <= s.to + 1 && to >= s.from - 1)
        if (near) { near.from = Math.min(near.from, from); near.to = Math.max(near.to, to) }
        else snips.push({ file: h.file, from, to })
      }
    }
  }
  return { snips, files: [...files] }
}

function renderSnip(p: Project, s: Snip): string {
  const f = p.files.find((x) => x.path === s.file)
  if (!f) return ''
  const to = Math.min(s.to, f.lines.length)
  const body = f.lines.slice(s.from - 1, to).map((l, i) => `${String(s.from + i).padStart(4)}| ${l.length > 160 ? l.slice(0, 160) + '…' : l}`).join('\n')
  return `### ${s.file} (L${s.from}-${to})\n\`\`\`\n${body}\n\`\`\``
}

const fits = (text: string) => CLAUDE_NEW.length + encodeURIComponent(text).length <= MAX_URL

/** claude.ai에 보낼 프롬프트. 주소 길이 한도 안에 들어가게 관련 코드를 넣을 수 있는 만큼만 넣는다 */
export function buildClaudePrompt(p: Project, question: string): string {
  const stacks = p.stacks?.length ? p.stacks.join(', ') : '알 수 없음'
  const head = [
    '프로그래밍 학습 중입니다. 아래 프로젝트에서 질문에 해당하는 코드가 어디에 있는지 알려 주세요.',
    '- 아래에 붙인 코드 조각(줄 번호 포함)을 근거로, 관련 위치를 "파일경로:줄" 형식으로 중요한 순서대로 1~8곳 알려 주세요.',
    '- 각 위치가 질문과 어떻게 관련되는지 한 줄로, 한국어로 쉽게 설명해 주세요.',
    '- 조각만으로 알 수 없으면 추측하지 말고, 어떤 파일을 더 보면 되는지 말해 주세요.',
    '',
    `질문: ${question}`,
    '',
    `프로젝트: ${p.name} · 기술: ${stacks} · 파일 ${p.files.length}개`,
  ].join('\n')

  let prompt = head
  const { snips, files } = relatedSnippets(p, question)
  if (files.length) {
    const withFiles = `${prompt}\n\n관련 있어 보이는 파일:\n${files.slice(0, 15).map((f) => `- ${f}`).join('\n')}`
    if (fits(withFiles)) prompt = withFiles
  }
  if (snips.length) {
    let body = `${prompt}\n\n## 관련 코드 조각`
    for (const s of snips) {
      const next = `${body}\n\n${renderSnip(p, s)}`
      if (!fits(next)) continue // 큰 조각은 건너뛰고 더 작은 다음 조각을 시도
      body = next
    }
    if (body !== `${prompt}\n\n## 관련 코드 조각`) prompt = body
  } else {
    const feats = p.features.slice(0, 30).map((f) => `- ${f.name}`).join('\n')
    const withFeats = `${prompt}\n\n(질문 낱말로 찾은 코드가 없습니다.) 업무 기능 목록:\n${feats}`
    if (feats && fits(withFeats)) prompt = withFeats
  }
  return prompt
}

export function claudeUrl(prompt: string): string {
  return CLAUDE_NEW + encodeURIComponent(prompt)
}

/** 편집기에서 고른 코드 블록을 claude.ai에 물어볼 프롬프트. full은 클립보드용(자르지 않음), url은 주소 길이에 맞춘 것 */
export function buildCodePrompt(p: Project, filePath: string, start: number, end: number, question?: string): { full: string; url: string; cut: boolean } {
  const f = p.files.find((x) => x.path === filePath)
  const lines = f ? f.lines : []
  // 고른 범위를 감싸는 가장 안쪽 함수 · 클래스
  const owner = p.symbols
    .filter((s) => s.file === filePath && s.kind !== 'file' && s.start <= start && s.end >= end)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
  const stacks = p.stacks?.length ? p.stacks.join(', ') : '알 수 없음'
  const head = [
    ...(question ? [`질문: ${question}`, '아래 코드를 근거로 초보자도 이해할 수 있게 한국어로 답해 주세요.', ''] : []),
    '프로그래밍 학습 중입니다. 아래에서 고른 코드를 초보자도 이해할 수 있게 한국어로 설명해 주세요.',
    '1. 이 코드가 전체적으로 하는 일 (한두 문장)',
    '2. 줄마다(또는 몇 줄씩 묶어) 무슨 일을 하는지, 줄 번호와 함께',
    '3. 쓰인 문법 · 라이브러리 · 개념 설명',
    '4. 이 코드가 프로젝트의 다른 부분(화면, Controller, Service, DB 등)과 어떻게 이어질지',
    '',
    `프로젝트: ${p.name} · 기술: ${stacks}`,
    `파일: ${filePath} (L${start}-${end})` + (f?.layer ? ` · 계층: ${f.layer}` : ''),
    ...(owner ? [`감싸는 ${owner.kind}: ${owner.name} (L${owner.start}-${owner.end})`] : []),
    '',
  ].join('\n')
  const render = (to: number) =>
    '```' + (f?.language ?? '') + '\n' + lines.slice(start - 1, to).map((l, i) => `${String(start + i).padStart(4)}| ${l}`).join('\n') + '\n```'
  const full = head + render(end)
  if (fits(full)) return { full, url: full, cut: false }
  // 주소에 다 들어가지 않으면 앞부분만 넣는다 (전체는 클립보드에)
  let lo = start, hi = end
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(head + render(mid) + '\n(코드가 길어 여기까지만 붙였습니다)')) lo = mid
    else hi = mid - 1
  }
  return { full, url: head + render(lo) + '\n(코드가 길어 여기까지만 붙였습니다)', cut: true }
}

/** 고른 코드로 claude.ai 새 탭을 열고, 전체 프롬프트는 클립보드에 복사한다. 화면에 보여줄 안내 문구를 돌려준다 */
export function askClaudeAboutCode(p: Project, filePath: string, start: number, end: number, question?: string): string {
  const { full, url, cut } = buildCodePrompt(p, filePath, start, end, question)
  window.open(claudeUrl(url), '_blank', 'noopener')
  void navigator.clipboard?.writeText(full).catch(() => {})
  return cut
    ? `코드가 길어 claude.ai에는 앞부분만 보냈습니다. 전체 프롬프트는 클립보드에 복사했으니 붙여넣기(Ctrl+V)로 바꿔 보내세요.`
    : `L${start}-${end} 코드를 claude.ai 새 탭에서 질문했습니다.`
}

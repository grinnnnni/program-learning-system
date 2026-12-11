// 코드의 { } 블록 찾기: 문법 학습에서 줄을 누르면 그 줄을 감싸는 가장 안쪽 블록을 한 묶음으로 고른다.
// 문자열 · 문자 · 템플릿 문자열 · 주석 안의 중괄호는 세지 않는다.

export interface LineBlock { start: number; end: number }

/** 파일의 여러 줄에 걸친 { } 블록 목록 (줄 번호는 1부터) */
export function braceBlocks(content: string): LineBlock[] {
  const out: LineBlock[] = []
  const stack: number[] = []
  let line = 1
  let i = 0
  const n = content.length
  // 템플릿 문자열 안의 ${ } 는 코드이므로, 그 깊이를 따로 기억했다가 } 에서 템플릿으로 돌아간다
  const tplDepth: number[] = []
  let inTpl = false

  const skipQuoted = (q: string) => {
    i++
    while (i < n && content[i] !== q) {
      if (content[i] === '\\') i++
      else if (content[i] === '\n') { if (q !== '`') return; line++ }
      i++
    }
    i++
  }

  while (i < n) {
    const c = content[i]
    if (inTpl) {
      if (c === '\\') { i += 2; continue }
      if (c === '\n') { line++; i++; continue }
      if (c === '`') { inTpl = false; i++; continue }
      if (c === '$' && content[i + 1] === '{') { inTpl = false; tplDepth.push(stack.length); stack.push(-1); i += 2; continue }
      i++
      continue
    }
    if (c === '\n') { line++; i++; continue }
    if (c === '/' && content[i + 1] === '/') { while (i < n && content[i] !== '\n') i++; continue }
    if (c === '/' && content[i + 1] === '*') {
      i += 2
      while (i < n && !(content[i] === '*' && content[i + 1] === '/')) { if (content[i] === '\n') line++; i++ }
      i += 2
      continue
    }
    // JSP 주석 <%-- --%>
    if (c === '<' && content.startsWith('<%--', i)) {
      const e = content.indexOf('--%>', i + 4)
      const stop = e < 0 ? n : e + 4
      for (; i < stop; i++) if (content[i] === '\n') line++
      continue
    }
    if (c === '"' || c === "'") { skipQuoted(c); continue }
    if (c === '`') { inTpl = true; i++; continue }
    if (c === '{') { stack.push(line); i++; continue }
    if (c === '}') {
      const open = stack.pop()
      if (tplDepth.length && tplDepth[tplDepth.length - 1] === stack.length) { tplDepth.pop(); inTpl = true; i++; continue }
      if (open !== undefined && open > 0 && line > open) out.push({ start: open, end: line })
      i++
      continue
    }
    i++
  }
  return out
}

/**
 * 줄을 감싸는 가장 안쪽 블록. within(함수 범위)을 벗어나는 블록(클래스 본문 등)은 고르지 않는다.
 * `{` 만 홀로 있는 줄(다음 줄에 여는 스타일)이면 바로 윗줄(if · for 머리)부터 묶는다.
 */
export function blockAt(blocks: LineBlock[], lines: string[], line: number, within?: LineBlock): LineBlock | null {
  let best: LineBlock | null = null
  for (const b of blocks) {
    const start = /^\s*\{\s*$/.test(lines[b.start - 1] ?? '') && b.start > 1 ? b.start - 1 : b.start
    if (line < start || line > b.end) continue
    if (within && (start < within.start || b.end > within.end)) continue
    if (!best || b.end - start < best.end - best.start) best = { start, end: b.end }
  }
  return best
}

/**
 * 줄을 눌렀을 때 한 묶음으로 고를 블록. null이면 그 줄만 고른다.
 * - 줄이 속한 가장 안쪽 함수 안에서 가장 안쪽 { } 블록 (if · for · try …)
 * - 함수 본문에 바로 있는 일반 문장이면 그 줄만 (함수 머리 · 닫는 줄은 함수 전체)
 * - 함수 밖(클래스 필드 등) · { } 가 없는 파일이면 그 줄만
 * @param fns 이 파일의 함수 범위. top = 파일 최상위 코드(파일 전체 범위)
 */
export function selectBlock(blocks: LineBlock[], lines: string[], line: number, fns: (LineBlock & { top?: boolean })[]): LineBlock | null {
  const owner = fns.filter((s) => s.end > s.start && line >= s.start && line <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
  if (!owner) return null
  const b = blockAt(blocks, lines, line, owner)
  if (!b || b.end <= b.start) return null
  if (!owner.top) {
    const body = blocks.filter((x) => x.start >= owner.start && x.end <= owner.end).sort((x, y) => (y.end - y.start) - (x.end - x.start))[0]
    if (body && b.end === body.end && b.start <= body.start && line > body.start && line < body.end) return null
  }
  return b
}

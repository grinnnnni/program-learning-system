// 학습 데이터에서 코드 위치를 "라인 번호" 대신 "텍스트 앵커"로 지정하기 위한 도구.
// 코드가 조금 바뀌어도 매핑이 깨지지 않도록 하고, 데이터 작성 시 줄 번호를 세는 실수를 막는다.

export function lineOf(content: string, text: string, fromLine = 1): number {
  const lines = content.split('\n')
  for (let i = Math.max(0, fromLine - 1); i < lines.length; i++) {
    if (lines[i].includes(text)) return i + 1
  }
  throw new Error(`앵커를 찾을 수 없습니다: "${text}"`)
}

/** start 텍스트가 있는 줄부터, 그 이후 end 텍스트가 처음 나오는 줄까지 */
export function rangeOf(content: string, start: string, end?: string): { start: number; end: number } {
  const s = lineOf(content, start)
  const e = end ? lineOf(content, end, s) : s
  return { start: s, end: e }
}

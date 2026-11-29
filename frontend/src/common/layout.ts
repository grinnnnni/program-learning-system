// 외부 라이브러리 없이 쓰는 간단한 계층형(위→아래) 그래프 배치.
// 역방향 엣지(반복문의 되돌아가기 등)는 순위 계산에서 제외한다.

export interface LayoutEdge { source: string; target: string }

export function layeredLayout(
  ids: string[],
  edges: LayoutEdge[],
  opts: { xGap?: number; yGap?: number } = {},
): Record<string, { x: number; y: number }> {
  const xGap = opts.xGap ?? 240
  const yGap = opts.yGap ?? 96
  const out = new Map<string, string[]>()
  ids.forEach((id) => out.set(id, []))
  edges.forEach((e) => out.get(e.source)?.push(e.target))

  // DFS로 역방향 엣지 판별
  const state = new Map<string, number>() // 1: 방문 중, 2: 완료
  const back = new Set<string>()
  const visit = (id: string) => {
    state.set(id, 1)
    for (const t of out.get(id) ?? []) {
      if (state.get(t) === 1) back.add(`${id}->${t}`)
      else if (!state.get(t)) visit(t)
    }
    state.set(id, 2)
  }
  ids.forEach((id) => { if (!state.get(id)) visit(id) })

  // 최장 경로 기준 순위
  const rank = new Map<string, number>()
  ids.forEach((id) => rank.set(id, 0))
  for (let iter = 0; iter < ids.length; iter++) {
    let changed = false
    for (const e of edges) {
      if (back.has(`${e.source}->${e.target}`)) continue
      const r = (rank.get(e.source) ?? 0) + 1
      if (r > (rank.get(e.target) ?? 0)) { rank.set(e.target, r); changed = true }
    }
    if (!changed) break
  }

  const rows = new Map<number, string[]>()
  ids.forEach((id) => {
    const r = rank.get(id) ?? 0
    if (!rows.has(r)) rows.set(r, [])
    rows.get(r)!.push(id)
  })
  const pos: Record<string, { x: number; y: number }> = {}
  rows.forEach((row, r) => {
    row.forEach((id, i) => {
      pos[id] = { x: (i - (row.length - 1) / 2) * xGap, y: r * yGap }
    })
  })
  return pos
}

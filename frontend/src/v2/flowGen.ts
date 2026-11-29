// 규칙 기반 업무 흐름 "초안" 생성기
// 진입 Controller 메서드부터 호출을 따라가며 조건문 → CONDITION, throw → ERROR, Mapper 호출 → DATABASE,
// Service의 일반 처리 → ACTION, 응답 반환 → OUTPUT 노드를 만든다.
// 업무 의도는 코드만으로 확정할 수 없으므로 결과는 항상 "자동 추정(검토 필요)"로 표시한다.

import { blockEnd, mask, type Masked } from './analyzer.ts'
import type { BizEdge, BizFlow, BizNode, CodeRange, CodeSymbol, Feature, Project } from './types.ts'

type Port = { id: string; label?: string; kind: BizEdge['kind'] }

const SQL_KO: Record<string, string> = { SELECT: '데이터 조회', INSERT: '데이터 저장', UPDATE: '데이터 수정', DELETE: '데이터 삭제' }
const short = (s: string, n = 42) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export function generateFlow(p: Project, f: Feature): BizFlow {
  const symById = new Map(p.symbols.map((s) => [s.id, s]))
  const fileByPath = new Map(p.files.map((x) => [x.path, x]))
  const maskCache = new Map<string, Masked>()
  const masked = (path: string) => {
    if (!maskCache.has(path)) maskCache.set(path, mask(fileByPath.get(path)!.lines))
    return maskCache.get(path)!
  }

  const nodes: BizNode[] = []
  const edges: BizEdge[] = []
  let prev: Port[] = []
  const terminals: Port[] = []
  const throwsByType = new Map<string, string[]>()
  const handledThrows = new Set<string>()
  let lastAction: { id: string; method: string } | null = null
  const visiting = new Set<string>()

  const emit = (n: Omit<BizNode, 'id'>): string => {
    const id = `n${nodes.length + 1}`
    nodes.push({ id, ...n })
    for (const pt of prev) edges.push({ id: `e${edges.length + 1}`, source: pt.id, target: id, label: pt.label, kind: pt.kind })
    prev = [{ id, kind: 'normal' }]
    lastAction = null
    return id
  }

  const entry = symById.get(f.entry)!
  const viewRanges: CodeRange[] = f.viewSymbols.map((v) => symById.get(v)!).map((s) => ({ file: s.file, start: s.start, end: s.end }))
  emit({
    type: 'START',
    label: f.http ? `요청: ${f.http.method} ${f.http.path}` : `${entry.name} 요청`,
    ranges: [...viewRanges, { file: entry.file, start: entry.start, end: entry.start }],
    description: viewRanges.length ? '화면에서 사용자가 요청을 보낸다.' : '요청이 Controller에 도착한다.',
  })

  const dbNode = (callee: CodeSymbol, callLine: number, caller: CodeSymbol) => {
    const sqls = callee.kind === 'sql' ? [callee] : p.calls.filter((c) => c.from === callee.id).map((c) => symById.get(c.to)!).filter((s) => s?.kind === 'sql')
    const sql = sqls[0]
    const tables = sql ? p.calls.filter((c) => c.from === sql.id).map((c) => c.to.replace('table:', '')) : []
    const ranges: CodeRange[] = [{ file: caller.file, start: callLine, end: callLine }]
    if (callee.kind === 'method') ranges.push({ file: callee.file, start: callee.start, end: callee.end })
    if (sql) ranges.push({ file: sql.file, start: sql.start, end: sql.end })
    emit({
      type: 'DATABASE',
      label: `${sql ? SQL_KO[sql.sqlType ?? ''] ?? 'DB 접근' : 'DB 접근'}${tables.length ? `: ${tables.join(', ')}` : ''}`,
      description: `${callee.name}()${sql?.sqlText ? ` — ${short(sql.sqlText, 80)}` : ''}`,
      ranges,
    })
  }

  const walkMethod = (sym: CodeSymbol, isEntry: boolean, depth: number) => {
    if (depth > 6 || visiting.has(sym.id) || !fileByPath.has(sym.file)) return
    visiting.add(sym.id)
    const { code, bare } = masked(sym.file)
    let open = sym.start - 1
    while (open < sym.end - 1 && !bare[open].includes('{')) open++
    walkBlock(sym, isEntry, depth, code, bare, open + 1, sym.end - 2)
    visiting.delete(sym.id)
  }

  const processCalls = (sym: CodeSymbol, depth: number, from: number, to: number) => {
    const cs = p.calls.filter((c) => c.from === sym.id && c.line - 1 >= from && c.line - 1 <= to)
    let found = false
    for (const c of cs) {
      const callee = symById.get(c.to)
      if (!callee) continue
      if (callee.layer === 'MAPPER') { dbNode(callee, c.line, sym); found = true }
      else if ((callee.kind === 'method') && callee.end > callee.start && ['SERVICE', 'CONTROLLER', 'OTHER'].includes(callee.layer)) {
        walkMethod(callee, false, depth + 1)
        found = true
      }
    }
    return found
  }

  const walkBlock = (sym: CodeSymbol, isEntry: boolean, depth: number, code: string[], bare: string[], from: number, to: number) => {
    let i = from
    while (i <= to) {
      const b = bare[i].trim()
      if (!b || b === '}' || b.startsWith('@')) { i++; continue }
      if (/^if\s*\(/.test(b)) { i = handleIf(sym, isEntry, depth, code, bare, i, bare[i].indexOf('if')); continue }
      if (/^try\s*\{?/.test(b) && /^try\b/.test(b)) { i = handleTry(sym, isEntry, depth, code, bare, i); continue }
      if (/^(for|while)\s*\(/.test(b)) { i = handleLoop(sym, isEntry, depth, code, bare, i); continue }
      let j = i
      while (j < to && !/[;{}]\s*$/.test(bare[j].trim())) j++
      if (/\{\s*$/.test(bare[j].trim())) {
        j = blockEnd(bare, j)
        while (j < to && !/;\s*$/.test(bare[j].trim())) j++
      }
      handleStatement(sym, isEntry, depth, code, i, j)
      i = j + 1
    }
  }

  const condText = (code: string[], i: number, col: number) => {
    const s = code.slice(i, i + 4).join(' ').slice(col)
    const open = s.indexOf('(')
    let d = 0
    for (let k = open; k < s.length; k++) {
      if (s[k] === '(') d++
      if (s[k] === ')') { d--; if (d === 0) return s.slice(open + 1, k).trim() }
    }
    return s.slice(open + 1).trim()
  }

  const handleIf = (sym: CodeSymbol, isEntry: boolean, depth: number, code: string[], bare: string[], i: number, col: number): number => {
    const cond = condText(code, i, col)
    const hasBrace = bare[i].slice(col).includes('{') || (bare[i + 1]?.trim().startsWith('{') ?? false)
    const thenEnd = hasBrace ? blockEnd(bare, i, col) : i
    processCalls(sym, depth, i, i)
    const condId = emit({ type: 'CONDITION', label: `${short(cond)} ?`, ranges: [{ file: sym.file, start: i + 1, end: thenEnd + 1 }], description: `조건식: ${cond}` })
    prev = [{ id: condId, label: 'TRUE', kind: 'true' }]
    if (hasBrace) walkBlock(sym, isEntry, depth, code, bare, i + 1, thenEnd - 1)
    else {
      const rest = code[i].slice(col).replace(/^if\s*\(.*\)\s*/, '')
      if (rest.trim()) handleText(sym, isEntry, rest.trim(), i, i)
    }
    const afterThen = prev
    prev = [{ id: condId, label: 'FALSE', kind: 'false' }]
    let endIdx = thenEnd
    const tail = hasBrace ? bare[thenEnd].trim() : ''
    if (/^\}\s*else\s+if\s*\(/.test(tail)) {
      endIdx = handleIf(sym, isEntry, depth, code, bare, thenEnd, bare[thenEnd].indexOf('if', bare[thenEnd].indexOf('else'))) - 1
    } else if (/^\}\s*else\s*\{/.test(tail)) {
      const elseEnd = blockEnd(bare, thenEnd, bare[thenEnd].indexOf('else'))
      walkBlock(sym, isEntry, depth, code, bare, thenEnd + 1, elseEnd - 1)
      endIdx = elseEnd
    }
    prev = [...afterThen, ...prev]
    return endIdx + 1
  }

  const handleTry = (sym: CodeSymbol, isEntry: boolean, depth: number, code: string[], bare: string[], i: number): number => {
    const tryEnd = blockEnd(bare, i)
    const before = prev
    walkBlock(sym, isEntry, depth, code, bare, i + 1, tryEnd - 1)
    let merged = prev
    let k = tryEnd
    for (;;) {
      const m = bare[k].trim().match(/^\}\s*catch\s*\(\s*([\w|.\s]+?)\s+\w+\s*\)/)
      if (!m) break
      const types = m[1].split('|').map((t) => t.trim().split('.').pop()!)
      const catchEnd = blockEnd(bare, k, bare[k].indexOf('catch'))
      const catchAll = types.some((t) => t === 'Exception' || t === 'RuntimeException' || t === 'Throwable')
      const incoming: string[] = []
      throwsByType.forEach((ids, t) => { if (catchAll || types.includes(t)) ids.forEach((id) => { incoming.push(id); handledThrows.add(id) }) })
      prev = incoming.length ? incoming.map((id) => ({ id, label: '예외', kind: 'error' as const })) : before.map((b) => ({ ...b, label: '예외 발생 시', kind: 'error' as const }))
      emit({ type: 'ERROR', label: `예외 처리: ${types.join(' | ')}`, ranges: [{ file: sym.file, start: k + 1, end: catchEnd + 1 }], description: 'catch 블록에서 예외를 받아 처리한다.' })
      walkBlock(sym, isEntry, depth, code, bare, k + 1, catchEnd - 1)
      merged = [...merged, ...prev]
      k = catchEnd
    }
    if (/^\}\s*finally\b/.test(bare[k].trim())) {
      prev = merged
      const finEnd = blockEnd(bare, k, bare[k].indexOf('finally'))
      walkBlock(sym, isEntry, depth, code, bare, k + 1, finEnd - 1)
      merged = prev
      k = finEnd
    }
    prev = merged
    return k + 1
  }

  const handleLoop = (sym: CodeSymbol, isEntry: boolean, depth: number, code: string[], bare: string[], i: number): number => {
    const end = blockEnd(bare, i)
    const header = code[i].trim().replace(/\{\s*$/, '').trim()
    const loopId = emit({ type: 'CONDITION', label: `반복: ${short(header, 36)}`, ranges: [{ file: sym.file, start: i + 1, end: end + 1 }], description: '반복 조건을 만족하는 동안 블록을 반복 실행한다.' })
    prev = [{ id: loopId, label: '반복', kind: 'true' }]
    walkBlock(sym, isEntry, depth, code, bare, i + 1, end - 1)
    for (const pt of prev) if (pt.id !== loopId) edges.push({ id: `e${edges.length + 1}`, source: pt.id, target: loopId, label: '다음', kind: 'loop' })
    prev = [{ id: loopId, label: '종료', kind: 'false' }]
    return end + 1
  }

  const handleStatement = (sym: CodeSymbol, isEntry: boolean, depth: number, code: string[], i: number, j: number) => {
    const hadCalls = processCalls(sym, depth, i, j)
    const text = code.slice(i, j + 1).map((l) => l.trim()).join(' ').trim()
    handleText(sym, isEntry, text, i, j, hadCalls)
  }

  const handleText = (sym: CodeSymbol, isEntry: boolean, text: string, i: number, j: number, hadCalls = false) => {
    const range = { file: sym.file, start: i + 1, end: j + 1 }
    const th = text.match(/^throw\s+new\s+(\w+)\s*\((.*)\)\s*;?$/)
    if (th) {
      const msg = th[2].match(/"([^"]*)"/)?.[1]
      const id = emit({ type: 'ERROR', label: msg ? `거절: ${short(msg, 30)}` : `예외 발생: ${th[1]}`, ranges: [range], description: `${th[1]} 예외를 던져 처리를 중단한다.` })
      if (!throwsByType.has(th[1])) throwsByType.set(th[1], [])
      throwsByType.get(th[1])!.push(id)
      prev = []
      return
    }
    if (/^return\b/.test(text) && isEntry) {
      const view = sym.rendersView
      const ranges = [range]
      if (view) ranges.push({ file: view, start: 1, end: fileByPath.get(view)?.lines.length ?? 1 })
      const id = emit({
        type: 'OUTPUT',
        label: view ? `화면 응답: ${view.split('/').pop()}` : `응답 반환`,
        ranges,
        description: short(text, 80),
      })
      terminals.push({ id, kind: 'normal' })
      prev = []
      return
    }
    if (!hadCalls && sym.layer === 'SERVICE' && !/^return\b/.test(text)) {
      const la = lastAction as { id: string; method: string } | null
      if (la && prev.length === 1 && prev[0].id === la.id && la.method === sym.id) {
        const n = nodes.find((x) => x.id === la.id)!
        n.ranges[0].end = j + 1
        n.description = `${n.description}\n${short(text, 80)}`
        return
      }
      emit({ type: 'ACTION', label: `처리: ${short(text.replace(/;$/, ''), 34)}`, ranges: [range], description: short(text, 80) })
      lastAction = { id: prev[0].id, method: sym.id }
    }
  }

  walkMethod(entry, true, 0)

  const unhandled = [...throwsByType.values()].flat().filter((id) => !handledThrows.has(id))
  const endPorts = [...prev, ...terminals, ...unhandled.map((id) => ({ id, kind: 'error' as const }))]
  prev = endPorts
  emit({ type: 'END', label: '업무 종료', ranges: [] })
  return { nodes, edges, generated: true }
}

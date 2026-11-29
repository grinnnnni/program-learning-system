// Call Flow Analyzer: 업무 기능의 호출 순서를 시퀀스 다이어그램 데이터로 만든다. (실행 흐름 관점)
// 화면 쪽 호출자(viewSymbols)가 있으면 가장 바깥 화면 코드부터, 없으면 Client → 진입점 요청부터 시작한다.
import { LAYER_INFO, LAYER_ORDER, type CodeRange, type CodeSymbol, type Feature, type Layer, type Project } from './types.ts'

export interface SeqParticipant { key: string; title: string; name: string; layer: Layer; symbolId?: string; iface?: string }
export interface SeqMessage {
  id: string
  from: string
  to: string
  label: string
  kind: 'call' | 'return' | 'self'
  range: CodeRange
  symbolId?: string // 호출된 심볼
  callerId?: string
}
export interface SeqActivation { participant: string; start: number; end: number; level: number }
export interface Sequence { participants: SeqParticipant[]; messages: SeqMessage[]; activations: SeqActivation[] }

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const CONTAINER_KINDS = new Set(['class', 'interface', 'component'])

function argsAt(text: string, name: string): string {
  const i = text.indexOf(name + '(')
  if (i < 0) return ''
  let d = 0
  for (let k = i + name.length; k < text.length; k++) {
    if (text[k] === '(') d++
    if (text[k] === ')') { d--; if (d === 0) return text.slice(i + name.length + 1, k) }
  }
  return ''
}

export function buildSequence(p: Project, f: Feature, opts: { hideDomain: boolean }): Sequence {
  const byId = new Map(p.symbols.map((s) => [s.id, s]))
  const participants = new Map<string, SeqParticipant>()
  const messages: SeqMessage[] = []
  const activations: SeqActivation[] = []
  const order: string[] = []

  /** 참여자 = 클래스 / 객체 / 컴포넌트 단위. 소속이 없는 함수는 파일(모듈) 단위 */
  const part = (s: CodeSymbol): SeqParticipant => {
    let key: string
    let res: SeqParticipant
    if (s.kind === 'sql' || s.kind === 'table') {
      key = 'db'
      res = { key, title: 'Database', name: f.tables.map((t) => t.replace('table:', '')).join(', ') || 'DB', layer: 'DATABASE' }
    } else if (s.kind === 'route' && !s.file) {
      key = 'external'
      res = { key, title: '외부 API', name: '서버 (프로젝트 밖)', layer: 'CONTROLLER' }
    } else if (s.kind === 'jsfunction' && s.layer === 'VIEW') {
      key = `view:${s.file}`
      res = { key, title: 'Client (View)', name: s.file.split('/').pop()!, layer: 'VIEW', symbolId: `file:${s.file}` }
    } else {
      // 컴포넌트 안의 핸들러는 컴포넌트, 객체/클래스의 메서드는 객체/클래스, 그 외 함수는 파일(모듈)
      const owner: CodeSymbol | undefined = CONTAINER_KINDS.has(s.kind) ? s : byId.get(s.owner ?? '')
      key = owner?.id ?? s.id
      const layer = owner && owner.kind !== 'file' ? owner.layer : s.layer
      res = { key, title: LAYER_INFO[layer].title, name: owner?.name ?? s.name, layer, symbolId: owner?.id }
    }
    if (!participants.has(key)) { participants.set(key, res); order.push(key) }
    return participants.get(key)!
  }
  const msg = (m: Omit<SeqMessage, 'id'>) => { messages.push({ id: `m${messages.length + 1}`, ...m }); return messages.length - 1 }

  const entry = byId.get(f.entry)
  if (!entry) return { participants: [], messages: [], activations: [] }
  const root = f.viewSymbols.map((v) => byId.get(v)).find((s): s is CodeSymbol => !!s) ?? null

  const callLabel = (caller: CodeSymbol, callee: CodeSymbol, text: string): string => {
    if (callee.http && (caller.layer === 'VIEW' || caller.layer === 'CLIENT')) return `HTTP ${callee.http.method} ${callee.http.path}`
    if (text.startsWith('<')) return `render ${text}`
    if (/^on[A-Z]\w*=/.test(text)) return `이벤트 ${text.split('=')[0]} → ${callee.name}()`
    if (/^(handler|middleware):/.test(text)) return `${text.split(':')[0]} ${callee.name}()`
    return `${callee.name}(${short(argsAt(text, callee.name), 22)})`
  }
  const returnLabel = (callee: CodeSymbol, caller: CodeSymbol): string => {
    if (callee.http && (caller.layer === 'VIEW' || caller.layer === 'CLIENT')) {
      if (callee.rendersView) return `HTML (${callee.rendersView.split('/').pop()})`
      return 'JSON 응답'
    }
    const rt = callee.returnType ?? ''
    return rt && rt !== 'void' ? rt.replace(/^:\s*/, '') : 'return'
  }

  const stack = new Set<string>()
  const visit = (s: CodeSymbol, level: number) => {
    stack.add(s.id)
    const calls = p.calls.filter((c) => c.from === s.id).sort((a, b) => a.line - b.line)
    for (const c of calls) {
      const callee = byId.get(c.to)
      if (!callee || callee.kind === 'table') continue
      if (opts.hideDomain && callee.layer === 'DOMAIN') continue
      // 업무 기능과 무관한 화면 쪽 가지(다른 페이지 렌더링 등)는 건너뛴다
      if ((callee.layer === 'VIEW' || callee.layer === 'CLIENT') && !f.chain.includes(callee.id)) continue
      const fromPart = part(s)
      if (callee.kind === 'sql') {
        const db = part(callee)
        const i = msg({ from: fromPart.key, to: db.key, kind: 'call', label: short(callee.sqlText ?? callee.name, 46), range: { file: callee.file, start: callee.start, end: callee.end }, symbolId: callee.id, callerId: s.id })
        msg({ from: db.key, to: fromPart.key, kind: 'return', label: callee.sqlType === 'SELECT' ? '조회 결과 (Raw Data)' : '반영된 행 수', range: { file: callee.file, start: callee.start, end: callee.end }, symbolId: callee.id })
        activations.push({ participant: db.key, start: i, end: i + 1, level: 0 })
        continue
      }
      const toPart = part(callee)
      if (c.via) {
        const iface = byId.get(byId.get(c.via)?.owner ?? '')
        if (iface) toPart.iface = iface.name
      }
      const self = fromPart.key === toPart.key
      const i = msg({ from: fromPart.key, to: toPart.key, kind: self ? 'self' : 'call', label: callLabel(s, callee, c.text), range: { file: s.file, start: c.line, end: c.line }, symbolId: callee.id, callerId: s.id })
      if (!stack.has(callee.id)) visit(callee, self ? level + 1 : 0)
      if (!self) msg({ from: toPart.key, to: fromPart.key, kind: 'return', label: returnLabel(callee, s), range: callee.file ? { file: callee.file, start: callee.start, end: callee.end } : { file: s.file, start: c.line, end: c.line }, symbolId: callee.id })
      activations.push({ participant: toPart.key, start: i, end: messages.length - 1, level: self ? level + 1 : 0 })
    }
    stack.delete(s.id)
  }

  if (root) {
    // 화면 코드부터 시작 (예: SignupPage → handleSubmit → createUser → HTTP POST → 라우트 …)
    const rootPart = part(root)
    const startIdx = messages.length
    visit(root, 0)
    activations.push({ participant: rootPart.key, start: startIdx, end: Math.max(startIdx, messages.length - 1), level: 0 })
  } else {
    participants.set('client', { key: 'client', title: 'Client', name: '브라우저', layer: 'VIEW' })
    order.push('client')
    const entryPart = part(entry)
    const first = msg({
      from: 'client', to: entryPart.key, kind: 'call',
      label: f.http ? `HTTP ${f.http.method} ${f.http.path}` : `${entry.name}()`,
      range: { file: entry.file, start: entry.start, end: entry.start }, symbolId: entry.id,
    })
    visit(entry, 0)
    const rt = entry.returnType ?? ''
    msg({
      from: entryPart.key, to: 'client', kind: 'return',
      label: entry.rendersView ? `HTML (${entry.rendersView.split('/').pop()})` : f.http ? 'JSON 응답' : rt || 'return',
      range: { file: entry.file, start: entry.start, end: entry.end }, symbolId: entry.id,
    })
    activations.push({ participant: entryPart.key, start: first, end: messages.length - 1, level: 0 })
  }

  const ps = order.map((k) => participants.get(k)!)
  const rootKey = order[0]
  // 시작점은 왼쪽, DB · 외부 API는 오른쪽 끝, 나머지는 처음 호출된 순서 (같은 순서면 계층 순)
  const rank = (x: SeqParticipant) => (x.key === rootKey ? -1 : x.key === 'db' ? 99 : x.key === 'external' ? 98 : 0)
  ps.sort((a, b) => rank(a) - rank(b) || order.indexOf(a.key) - order.indexOf(b.key) || LAYER_ORDER.indexOf(a.layer) - LAYER_ORDER.indexOf(b.layer))
  return { participants: ps, messages, activations }
}

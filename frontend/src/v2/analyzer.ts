// 규칙 기반 정적 코드 분석기 (브라우저에서 동작, 코드를 실행하지 않음)
// 초기 MVP용: Spring MVC + JSP + MyBatis 구조를 중심으로 심볼 / 호출 관계 / 의존 관계 / Bean / 업무 기능을 추출한다.
// 추후 AST(Tree-sitter) 기반 분석으로 교체할 수 있도록 결과는 Project 데이터 모델로만 내보낸다.

import type {
  BeanInfo, CallRel, CodeSymbol, DepRel, Feature, Layer, Project, SourceFile,
} from './types.ts'
import { generateFlow } from './flowGen.ts'

export interface InputFile { path: string; content: string }

export const SKIP_DIR = /(^|\/)(node_modules|target|build|dist|out|bin|obj|\.git|\.svn|\.idea|\.vscode|\.gradle|\.next|\.nuxt|\.turbo|\.cache|coverage|vendor|__pycache__|\.venv|venv)\//
const EXT_LANG: Record<string, string> = {
  java: 'java', jsp: 'html', html: 'html', htm: 'html', xml: 'xml', sql: 'sql',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  prisma: 'plaintext', properties: 'ini', yml: 'yaml', yaml: 'yaml', json: 'json',
  css: 'css', scss: 'scss', less: 'less', py: 'python',
}
export const SUPPORTED_EXT = Object.keys(EXT_LANG)

export function isSupportedPath(path: string): boolean {
  const p = path.replace(/\\/g, '/')
  if (SKIP_DIR.test(p)) return false
  // 압축된 라이브러리 파일(….min.css · ….min.js)은 읽을 수 없으니 뺀다
  if (/\.min\.(js|css)$/i.test(p)) return false
  const ext = p.split('.').pop()?.toLowerCase() ?? ''
  return ext in EXT_LANG
}

export function languageOf(path: string): string {
  return EXT_LANG[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'plaintext'
}

// ---------------------------------------------------------------------------
// 텍스트 전처리: 주석 제거(code), 주석+문자열 내용 제거(bare). 라인/컬럼 위치는 유지한다.
// ---------------------------------------------------------------------------
export interface Masked { code: string[]; bare: string[] }

export function mask(lines: string[], opts: { lineComment?: boolean; backtick?: boolean; html?: boolean; python?: boolean } = {}): Masked {
  if (opts.python) return maskPython(lines)
  const lineComment = opts.lineComment ?? true
  const code: string[] = []
  const bare: string[] = []
  let inBlock = false
  let inHtmlComment = false
  for (const line of lines) {
    let c = ''
    let b = ''
    let str: string | null = null
    let i = 0
    while (i < line.length) {
      const ch = line[i]
      const nx = line[i + 1]
      if (inHtmlComment) {
        if (line.startsWith('-->', i)) { inHtmlComment = false; c += '   '; b += '   '; i += 3; continue }
        c += ' '; b += ' '; i++; continue
      }
      if (inBlock) {
        if (ch === '*' && nx === '/') { inBlock = false; c += '  '; b += '  '; i += 2; continue }
        c += ' '; b += ' '; i++; continue
      }
      if (str) {
        if (ch === '\\') { const w = nx === undefined ? 1 : 2; c += line.slice(i, i + w); b += ' '.repeat(w); i += w; continue }
        if (ch === str) { str = null; c += ch; b += ch; i++; continue }
        c += ch; b += ' '; i++; continue
      }
      if (opts.html && line.startsWith('<!--', i)) { inHtmlComment = true; c += '    '; b += '    '; i += 4; continue }
      if (ch === '/' && nx === '*') { inBlock = true; c += '  '; b += '  '; i += 2; continue }
      if (lineComment && ch === '/' && nx === '/' && line[i - 1] !== ':') {
        const rest = line.length - i
        c += ' '.repeat(rest); b += ' '.repeat(rest); break
      }
      if (ch === '"' || ch === "'" || (opts.backtick && ch === '`')) { str = ch; c += ch; b += ch; i++; continue }
      c += ch; b += ch; i++
    }
    code.push(c)
    bare.push(b)
  }
  return { code, bare }
}

/**
 * Python 판: # 주석, '…' "…" 문자열, 여러 줄 문자열 '''…''' """…""" 를 지운다.
 * (// 는 Python에서 나눗셈 연산자라 주석이 아니다)
 */
function maskPython(lines: string[]): Masked {
  const code: string[] = []
  const bare: string[] = []
  let triple: string | null = null // 여러 줄 문자열 안이면 닫는 따옴표 ''' 또는 """
  for (const line of lines) {
    let c = ''
    let b = ''
    let str: string | null = null
    let i = 0
    while (i < line.length) {
      const ch = line[i]
      if (triple || str) {
        // 문자열 안: \ 다음 글자는 건너뛰고, 닫는 따옴표를 만나면 끝
        if (ch === '\\') { const w = Math.min(2, line.length - i); c += line.slice(i, i + w); b += ' '.repeat(w); i += w; continue }
        if (triple && line.startsWith(triple, i)) { c += triple; b += triple; i += 3; triple = null; continue }
        if (str && ch === str) { str = null; c += ch; b += ch; i++; continue }
        c += ch; b += ' '; i++; continue
      }
      if (ch === '#') {
        const rest = line.length - i
        c += ' '.repeat(rest); b += ' '.repeat(rest); break
      }
      if (line.startsWith("'''", i) || line.startsWith('"""', i)) { triple = line.slice(i, i + 3); c += triple; b += triple; i += 3; continue }
      if (ch === '"' || ch === "'") { str = ch; c += ch; b += ch; i++; continue }
      c += ch; b += ch; i++
    }
    code.push(c)
    bare.push(b)
  }
  return { code, bare }
}

/** idx 줄의 col 이후 처음 열리는 '{' 블록이 닫히는 줄(0-based) */
export function blockEnd(bare: string[], idx: number, col = 0): number {
  let depth = 0
  let opened = false
  for (let j = idx; j < bare.length; j++) {
    const s = j === idx ? bare[j].slice(col) : bare[j]
    for (const ch of s) {
      if (ch === '{') { depth++; opened = true }
      else if (ch === '}' && opened) { depth--; if (depth === 0) return j }
    }
  }
  return bare.length - 1
}

function depthTable(bare: string[]): number[] {
  const d: number[] = []
  let depth = 0
  for (const l of bare) {
    d.push(depth)
    for (const ch of l) { if (ch === '{') depth++; else if (ch === '}') depth = Math.max(0, depth - 1) }
  }
  return d
}

function annotationsAbove(code: string[], idx: number): string[] {
  const out: string[] = []
  for (let j = idx - 1; j >= 0; j--) {
    const t = code[j].trim()
    if (t.startsWith('@')) out.unshift(t)
    else break
  }
  return out
}

const annName = (a: string) => a.match(/^@([\w.]+)/)?.[1].split('.').pop() ?? ''
const baseType = (t: string) => t.replace(/<.*>/, '').replace(/\[\]/g, '').trim().split('.').pop() ?? t
const JAVA_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'throw', 'else', 'try', 'do', 'synchronized', 'super', 'this', 'case', 'assert'])
const STD_TYPES = new Set(['String', 'Integer', 'Long', 'Double', 'Float', 'Boolean', 'Object', 'Map', 'HashMap', 'List', 'ArrayList', 'Set', 'HashSet', 'Optional', 'LocalDate', 'LocalDateTime', 'Date', 'BigDecimal', 'Logger', 'Model', 'HttpServletRequest', 'HttpServletResponse', 'HttpSession'])
const STEREOTYPES = ['Controller', 'RestController', 'Service', 'Repository', 'Component', 'Mapper', 'Configuration']

function parseMapping(anns: string[]): { method: string; path: string } | null {
  for (const a of anns) {
    const m = a.match(/^@(Get|Post|Put|Delete|Patch|Request)Mapping\b(?:\s*\((.*)\))?/)
    if (!m) continue
    const args = m[2] ?? ''
    const p = args.match(/"([^"]*)"/)
    const method = m[1] === 'Request' ? (args.match(/RequestMethod\.(\w+)/)?.[1] ?? 'GET') : m[1].toUpperCase()
    return { method, path: p?.[1] ?? '' }
  }
  return null
}

const joinPath = (a: string, b: string) => ('/' + [a, b].join('/')).replace(/\/+/g, '/').replace(/(.)\/$/, '$1')

// ---------------------------------------------------------------------------
// 계층 분류
// ---------------------------------------------------------------------------
function classifyLayer(path: string, content: string): Layer {
  const lang = languageOf(path)
  const name = path.split('/').pop() ?? path
  if (/\.(jsp|html?|vue|css|scss|less)$/i.test(path)) return 'VIEW'
  if (lang === 'javascript' || lang === 'typescript') return /webapp|static|public|resources\/static/.test(path) ? 'VIEW' : 'OTHER'
  if (lang === 'sql') return 'DATABASE'
  if (lang === 'xml') return /<mapper[\s>]/.test(content) ? 'MAPPER' : 'CONFIG'
  if (lang !== 'java') return 'CONFIG'
  if (/@(Rest)?Controller\b/.test(content)) return 'CONTROLLER'
  if (/@Configuration\b|@SpringBootApplication\b/.test(content)) return 'CONFIG'
  if (/@Service\b/.test(content) || /Service(Impl)?\.java$/.test(name)) return 'SERVICE'
  if (/@(Mapper|Repository)\b/.test(content) || /(Mapper|Dao|DAO|Repository)\.java$/.test(name)) return 'MAPPER'
  if (/(VO|DTO|Dto|Entity|Exception)\.java$/.test(name) || /\/(vo|dto|domain|entity|model|exception)\//.test(path)) return 'DOMAIN'
  return 'OTHER'
}

// ---------------------------------------------------------------------------
// Java 파싱
// ---------------------------------------------------------------------------
interface JField { name: string; type: string; line: number; anns: string[]; isFinal: boolean }
interface JClass {
  sym: CodeSymbol
  file: SourceFile
  masked: Masked
  pkg: string
  fields: JField[]
  ext?: string
  impls: string[]
  ctorParams: { type: string; name: string }[]
  methods: CodeSymbol[]
  stereotype?: string
}
interface MethodCtx { sym: CodeSymbol; cls: JClass; varTypes: Record<string, string> }

function parseParams(s: string): { type: string; name: string }[] {
  const out: { type: string; name: string }[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '<') depth++
    if (ch === '>') depth--
    if (ch === ',' && depth === 0) { out.push(parseParam(cur)); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(parseParam(cur))
  return out.filter((p) => p.name)
}
function parseParam(s: string) {
  const t = s.replace(/@\w+(\([^)]*\))?/g, '').replace(/\bfinal\b/g, '').trim()
  const m = t.match(/^(.*\S)\s+(\w+)$/)
  return m ? { type: baseType(m[1]), name: m[2] } : { type: '', name: '' }
}

function parseJava(file: SourceFile, symbols: CodeSymbol[]): JClass[] {
  const masked = mask(file.lines)
  const { code, bare } = masked
  const depth = depthTable(bare)
  const pkg = code.map((l) => l.match(/^\s*package\s+([\w.]+)\s*;/)?.[1]).find(Boolean) ?? ''
  const classes: JClass[] = []

  for (let i = 0; i < bare.length; i++) {
    if (depth[i] !== 0) continue
    const m = bare[i].match(/\b(class|interface|enum|record)\s+([A-Z]\w*)/)
    if (!m) continue
    let header = ''
    for (let k = i; k < Math.min(bare.length, i + 6); k++) { header += ' ' + bare[k]; if (bare[k].includes('{')) break }
    const end = blockEnd(bare, i)
    const anns = annotationsAbove(code, i)
    const inline = (code[i].match(/@\w+(\([^)]*\))?/g) ?? [])
    const allAnns = [...anns, ...inline]
    const name = m[2]
    const kind = m[1] === 'interface' ? 'interface' : 'class'
    const sym: CodeSymbol = {
      id: symbols.some((s) => s.id === name) ? `${pkg}.${name}` : name,
      kind, name, file: file.path, start: i + 1 - anns.length, end: end + 1, layer: file.layer,
      annotations: allAnns.map(annName), fqn: pkg ? `${pkg}.${name}` : name,
    }
    const cls: JClass = {
      sym, file, masked, pkg, fields: [], impls: [], ctorParams: [], methods: [],
      ext: header.match(/\bextends\s+([\w.]+)/)?.[1]?.split('.').pop(),
      stereotype: sym.annotations.find((a) => STEREOTYPES.includes(a)),
    }
    const implM = header.match(/\bimplements\s+([\w.,<>\s]+?)\s*\{/)
    if (implM) cls.impls = implM[1].split(',').map((x) => baseType(x)).filter(Boolean)
    if (kind === 'interface') {
      const ext = header.match(/\bextends\s+([\w.,<>\s]+?)\s*\{/)
      if (ext) cls.impls = ext[1].split(',').map((x) => baseType(x)).filter(Boolean)
      cls.ext = undefined
    }
    symbols.push(sym)
    const classMapping = parseMapping(anns)
    const basePath = classMapping?.path ?? ''
    const isRest = sym.annotations.includes('RestController')

    // 멤버 (클래스 바로 아래 깊이)
    for (let j = i + 1; j < end; j++) {
      if (depth[j] !== 1) continue
      const t = code[j].trim()
      if (!t || t.startsWith('}')) continue
      if (t.startsWith('@') && t.replace(/^(@\w+(\([^)]*\))?\s*)+/, '').trim() === '') continue
      let h = ''
      let last = j
      for (let k = j; k < Math.min(end, j + 8); k++) {
        h += ' ' + code[k].trim()
        last = k
        if (/[{;]/.test(bare[k])) break
      }
      h = h.trim()
      const inlineAnns = h.match(/^(@\w+(\([^)]*\))?\s+)+/)?.[0] ?? ''
      h = h.slice(inlineAnns.length)
      const beforeParen = h.split('(')[0]
      const mAnns = [...annotationsAbove(code, j), ...(inlineAnns.match(/@\w+(\([^)]*\))?/g) ?? [])]

      const ctor = h.match(/^(?:(?:public|protected|private)\s+)?(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w.,\s]+)?\s*\{/)
      if (ctor && ctor[1] === name) {
        const mEnd = blockEnd(bare, j)
        const params = parseParams(ctor[2])
        cls.ctorParams = params
        const s: CodeSymbol = {
          id: `${sym.id}.<init>`, kind: 'constructor', name, file: file.path, start: j + 1, end: mEnd + 1,
          layer: file.layer, owner: sym.id, annotations: mAnns.map(annName), params: ctor[2].trim(),
        }
        symbols.push(s)
        cls.methods.push(s)
        j = mEnd
        continue
      }

      const mm = !beforeParen.includes('=') && h.match(/^((?:(?:public|protected|private|static|final|abstract|synchronized|default|native)\s+)*)(?:<[^>]+>\s+)?([\w.$<>[\]?, ]+?)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w.,\s]+)?\s*([{;])/)
      if (mm && !JAVA_KEYWORDS.has(mm[3]) && !JAVA_KEYWORDS.has(mm[2].trim())) {
        const mEnd = mm[5] === '{' ? blockEnd(bare, j) : last
        let id = `${sym.id}.${mm[3]}`
        let n = 2
        while (symbols.some((s) => s.id === id)) id = `${sym.id}.${mm[3]}#${n++}`
        const s: CodeSymbol = {
          id, kind: 'method', name: mm[3], file: file.path, start: j + 1, end: mEnd + 1,
          layer: file.layer, owner: sym.id, annotations: mAnns.map(annName),
          returnType: mm[2].trim(), params: mm[4].trim(),
        }
        const mp = parseMapping(mAnns)
        if (mp) s.http = { method: mp.method, path: joinPath(basePath, mp.path) }
        if (s.http && !isRest && !s.annotations.includes('ResponseBody')) {
          for (let k = j; k <= mEnd; k++) {
            const r = code[k].match(/return\s+"([\w/.-]+)"/)
            if (r && !r[1].startsWith('redirect:')) { s.rendersView = r[1]; break }
          }
        }
        symbols.push(s)
        cls.methods.push(s)
        j = mEnd
        continue
      }

      const fm = h.match(/^((?:(?:private|protected|public|static|final|transient|volatile)\s+)*)([\w.<>[\]?, ]+?)\s+(\w+)\s*(?:=[^;]*)?;$/)
      if (fm) {
        cls.fields.push({ name: fm[3], type: baseType(fm[2]), line: j + 1, anns: mAnns.map(annName), isFinal: /\bfinal\b/.test(fm[1]) })
      }
    }
    classes.push(cls)
    i = end
  }
  return classes
}

// ---------------------------------------------------------------------------
// 메인 분석
// ---------------------------------------------------------------------------
export function analyzeProject(name: string, inputs: InputFile[], source: Project['source']): Project {
  const warnings: string[] = []
  const files: SourceFile[] = inputs
    .map((f) => ({ ...f, path: f.path.replace(/\\/g, '/').replace(/^\.?\//, '') }))
    .filter((f) => isSupportedPath(f.path))
    .map((f) => {
      const content = f.content.replace(/\r\n?/g, '\n')
      return {
        path: f.path, name: f.path.split('/').pop() ?? f.path, language: languageOf(f.path),
        content, lines: content.split('\n'), layer: classifyLayer(f.path, content),
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))

  const symbols: CodeSymbol[] = []
  const calls: CallRel[] = []
  const deps: DepRel[] = []
  const classes: JClass[] = []

  // 파일 심볼
  for (const f of files) {
    symbols.push({ id: `file:${f.path}`, kind: 'file', name: f.name, file: f.path, start: 1, end: f.lines.length, layer: f.layer, annotations: [] })
  }

  for (const f of files.filter((x) => x.language === 'java')) classes.push(...parseJava(f, symbols))

  const clsByName = new Map(classes.map((c) => [c.sym.name, c]))
  const implsOf = (iface: string) => classes.filter((c) => c.impls.includes(iface))
  const methodsOf = (cls: JClass | undefined, mname: string): CodeSymbol | undefined => {
    let c = cls
    for (let guard = 0; c && guard < 5; guard++) {
      const m = c.methods.find((x) => x.name === mname && x.kind === 'method')
      if (m) return m
      c = c.ext ? clsByName.get(c.ext) : undefined
    }
    return undefined
  }

  // --- MyBatis XML ---
  const sqlSyms: CodeSymbol[] = []
  for (const f of files.filter((x) => x.language === 'xml' && x.layer === 'MAPPER')) {
    const ns = f.content.match(/<mapper[^>]*namespace\s*=\s*"([\w.]+)"/)?.[1] ?? ''
    const nsSimple = ns.split('.').pop() ?? ''
    f.lines.forEach((line, i) => {
      const m = line.match(/<(select|insert|update|delete)\b[^>]*\bid\s*=\s*"(\w+)"/)
      if (!m) return
      let end = i
      if (!/\/>\s*$/.test(line)) {
        for (let k = i; k < f.lines.length; k++) { if (f.lines[k].includes(`</${m[1]}>`)) { end = k; break } }
      }
      const sqlText = f.lines.slice(i + 1, end).join(' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      const s: CodeSymbol = {
        id: `sql:${nsSimple}.${m[2]}`, kind: 'sql', name: m[2], file: f.path, start: i + 1, end: end + 1,
        layer: 'MAPPER', owner: `file:${f.path}`, annotations: [], sqlType: m[1].toUpperCase(), sqlText, fqn: ns,
      }
      symbols.push(s)
      sqlSyms.push(s)
      const iface = clsByName.get(nsSimple)
      const im = iface?.methods.find((x) => x.name === m[2])
      if (iface && im) calls.push({ from: im.id, to: s.id, line: im.start, text: `MyBatis: ${ns}.${m[2]}` })
    })
    const iface = clsByName.get(nsSimple)
    if (iface) deps.push({ from: iface.sym.id, to: `file:${f.path}`, type: 'MAPS', file: iface.file.path, line: iface.sym.start })
  }

  // --- 테이블 ---
  const tableSyms = new Map<string, CodeSymbol>()
  for (const f of files.filter((x) => x.language === 'sql')) {
    f.lines.forEach((line, i) => {
      const m = line.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w.]+)/i)
      if (!m) return
      let end = i
      for (let k = i; k < f.lines.length; k++) { if (/\)\s*;/.test(f.lines[k])) { end = k; break } }
      const tname = m[1].split('.').pop()!.toUpperCase()
      const s: CodeSymbol = { id: `table:${tname}`, kind: 'table', name: tname, file: f.path, start: i + 1, end: end + 1, layer: 'DATABASE', owner: `file:${f.path}`, annotations: [] }
      tableSyms.set(tname, s)
      symbols.push(s)
    })
  }
  for (const s of sqlSyms) {
    const names = new Set([...(s.sqlText ?? '').matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+([A-Za-z_][\w.]*)/gi)].map((m) => m[1].split('.').pop()!.toUpperCase()))
    for (const t of names) {
      if (!tableSyms.has(t)) {
        const v: CodeSymbol = { id: `table:${t}`, kind: 'table', name: t, file: '', start: 0, end: 0, layer: 'DATABASE', annotations: [] }
        tableSyms.set(t, v)
        symbols.push(v)
      }
      calls.push({ from: s.id, to: `table:${t}`, line: s.start, text: s.sqlText ?? '' })
    }
  }

  // --- Java 호출 관계 / 의존 관계 ---
  const resolveCall = (cls: JClass | undefined, mname: string): { to?: CodeSymbol; via?: CodeSymbol } => {
    if (!cls) return {}
    const direct = methodsOf(cls, mname)
    if (cls.sym.kind === 'interface') {
      const impls = implsOf(cls.sym.name)
      if (impls.length === 1) {
        const im = methodsOf(impls[0], mname)
        if (im) return { to: im, via: direct }
      }
    }
    return { to: direct }
  }

  for (const cls of classes) {
    const { code, bare } = cls.masked
    const fieldTypes: Record<string, string> = Object.fromEntries(cls.fields.map((f) => [f.name, f.type]))
    for (const m of cls.methods) {
      if (m.end <= m.start && m.kind === 'method') continue
      const ctx: MethodCtx = { sym: m, cls, varTypes: { ...fieldTypes } }
      parseParams(m.params ?? '').forEach((p) => { ctx.varTypes[p.name] = p.type })
      for (let k = m.start - 1; k < m.end; k++) {
        for (const lm of bare[k].matchAll(/\b([A-Z]\w*)(?:<[^>]*>)?\s+([a-z_]\w*)\s*[=:;]/g)) ctx.varTypes[lm[2]] = lm[1]
        for (const lm of bare[k].matchAll(/\bcatch\s*\(\s*([A-Z]\w*)\s+(\w+)/g)) ctx.varTypes[lm[2]] = lm[1]
      }
      const seen = new Set<string>()
      const add = (to: CodeSymbol | undefined, via: CodeSymbol | undefined, k: number) => {
        if (!to || to.id === m.id) return
        const key = `${to.id}@${k}`
        if (seen.has(key)) return
        seen.add(key)
        calls.push({ from: m.id, to: to.id, via: via?.id, line: k + 1, text: code[k].trim() })
      }
      for (let k = m.start; k < m.end; k++) {
        const line = bare[k]
        const hits: { col: number; to?: CodeSymbol; via?: CodeSymbol }[] = []
        for (const cm of line.matchAll(/(?:\bthis\s*\.\s*)?\b([a-z_]\w*)\s*\.\s*(\w+)\s*\(/g)) {
          const t = ctx.varTypes[cm[1]]
          if (t && clsByName.has(t)) hits.push({ col: cm.index ?? 0, ...resolveCall(clsByName.get(t), cm[2]) })
        }
        for (const cm of line.matchAll(/\b([A-Z]\w*)\s*\.\s*(\w+)\s*\(/g)) {
          if (clsByName.has(cm[1])) hits.push({ col: cm.index ?? 0, ...resolveCall(clsByName.get(cm[1]), cm[2]) })
        }
        for (const cm of line.matchAll(/(?<![\w.$])([a-z_]\w*)\s*\(/g)) {
          if (JAVA_KEYWORDS.has(cm[1])) continue
          const target = methodsOf(cls, cm[1])
          if (target) hits.push({ col: cm.index ?? 0, to: target })
        }
        hits.sort((a, b) => a.col - b.col).forEach((h) => add(h.to, h.via, k))
        for (const nm of line.matchAll(/\bnew\s+([A-Z]\w*)\s*[(<]/g)) {
          if (clsByName.has(nm[1]) && nm[1] !== cls.sym.name) deps.push({ from: cls.sym.id, to: clsByName.get(nm[1])!.sym.id, type: 'USES', file: cls.file.path, line: k + 1 })
        }
      }
    }

    // 구조적 관계
    if (cls.ext && clsByName.has(cls.ext)) deps.push({ from: cls.sym.id, to: clsByName.get(cls.ext)!.sym.id, type: 'EXTENDS', file: cls.file.path, line: cls.sym.start })
    for (const it of cls.impls) {
      if (clsByName.has(it)) deps.push({ from: cls.sym.id, to: clsByName.get(it)!.sym.id, type: cls.sym.kind === 'interface' ? 'EXTENDS' : 'IMPLEMENTS', file: cls.file.path, line: cls.sym.start })
    }
    const lombokCtor = cls.sym.annotations.some((a) => a === 'RequiredArgsConstructor' || a === 'AllArgsConstructor')
    for (const f of cls.fields) {
      if (STD_TYPES.has(f.type) || !/^[A-Z]/.test(f.type)) continue
      const isProject = clsByName.has(f.type)
      let injection: DepRel['injection'] | undefined
      if (f.anns.some((a) => ['Autowired', 'Inject', 'Resource'].includes(a))) injection = 'field'
      else if (cls.ctorParams.some((p) => p.type === f.type) || (lombokCtor && f.isFinal)) injection = 'constructor'
      else {
        const setter = cls.methods.find((mm) => mm.name === `set${f.name[0].toUpperCase()}${f.name.slice(1)}` && mm.annotations.includes('Autowired'))
        if (setter) injection = 'setter'
      }
      const to = isProject ? clsByName.get(f.type)!.sym.id : `ext:${f.type}`
      if (injection && cls.stereotype) deps.push({ from: cls.sym.id, to, type: 'INJECTS', injection, file: cls.file.path, line: f.line })
      else if (isProject) deps.push({ from: cls.sym.id, to, type: 'USES', file: cls.file.path, line: f.line })
    }
    // 시그니처에 등장하는 프로젝트 타입(VO, 예외 등)
    for (const m of cls.methods) {
      const types = [baseType(m.returnType ?? ''), ...parseParams(m.params ?? '').map((p) => p.type)]
      for (const t of types) {
        const c = clsByName.get(t)
        if (c && c !== cls && (c.sym.layer === 'DOMAIN' || c.sym.layer === 'OTHER')) deps.push({ from: cls.sym.id, to: c.sym.id, type: 'USES', file: cls.file.path, line: m.start })
      }
    }
  }

  // --- 화면(View) → Controller 요청 ---
  const endpoints = symbols.filter((s) => s.http)
  for (const f of files.filter((x) => x.layer === 'VIEW')) {
    const { code, bare } = mask(f.lines, { backtick: true, html: true })
    const viewSyms: CodeSymbol[] = []
    bare.forEach((line, i) => {
      const m = line.match(/\bfunction\s+(\w+)\s*\(/) ?? line.match(/\b(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/)
      if (!m) return
      const end = blockEnd(bare, i)
      const s: CodeSymbol = { id: `${f.path}#${m[1]}`, kind: 'jsfunction', name: m[1], file: f.path, start: i + 1, end: end + 1, layer: 'VIEW', owner: `file:${f.path}`, annotations: [] }
      viewSyms.push(s)
      symbols.push(s)
    })
    code.forEach((line, i) => {
      const fm = line.match(/<form\b[^>]*\baction\s*=\s*"([^"]+)"[^>]*>/i)
      if (!fm) return
      const method = (line.match(/\bmethod\s*=\s*"(\w+)"/i)?.[1] ?? 'GET').toUpperCase()
      let end = i
      for (let k = i; k < code.length; k++) { if (/<\/form>/i.test(code[k])) { end = k; break } }
      const s: CodeSymbol = { id: `${f.path}#form${i + 1}`, kind: 'jsfunction', name: `<form ${method}>`, file: f.path, start: i + 1, end: end + 1, layer: 'VIEW', owner: `file:${f.path}`, annotations: [] }
      viewSyms.push(s)
      symbols.push(s)
    })
    const ownerAt = (line: number) => viewSyms.filter((s) => line >= s.start && line <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]
    code.forEach((line, i) => {
      for (const lm of line.matchAll(/(['"`])([^'"`]*\/[^'"`]*)\1/g)) {
        const raw = lm[2].replace(/\$\{[^}]*\}/g, '').split('?')[0].trim()
        if (!raw.startsWith('/') && !/^\w/.test(raw)) continue
        const owner = ownerAt(i + 1)
        const body = owner ? code.slice(owner.start - 1, owner.end).join('\n') : line
        const reqMethod = (owner?.name.match(/<form (\w+)>/)?.[1]
          ?? body.match(/\b(?:method|type)\s*:\s*['"](\w+)['"]/i)?.[1] ?? 'GET').toUpperCase()
        const cands = endpoints.filter((e) => e.http!.path.length > 1 && (raw === e.http!.path || raw.endsWith(e.http!.path)))
        const target = cands.find((c) => c.http!.method === reqMethod) ?? (cands.length === 1 ? cands[0] : undefined)
        if (!target) continue
        const from = owner?.id ?? `file:${f.path}`
        if (!calls.some((c) => c.from === from && c.to === target.id)) {
          calls.push({ from, to: target.id, line: i + 1, text: `${reqMethod} ${target.http!.path}` })
          const ctrl = symbols.find((s) => s.id === target.owner)
          if (ctrl) deps.push({ from: `file:${f.path}`, to: ctrl.id, type: 'REQUESTS', file: f.path, line: i + 1 })
        }
      }
    })
  }
  // Controller → 뷰 파일
  for (const s of symbols.filter((x) => x.rendersView)) {
    const vf = files.find((f) => f.layer === 'VIEW' && f.path.replace(/\.\w+$/, '').endsWith('/' + s.rendersView))
    s.rendersView = vf?.path
  }

  // --- Bean / IoC 등록 정보 ---
  const beans: BeanInfo[] = []
  const registrations: Project['registrations'] = []
  const mapperNamespaces = new Set(sqlSyms.map((s) => s.fqn?.split('.').pop()))
  for (const c of classes) {
    let stereotype = c.stereotype ? `@${c.stereotype}` : undefined
    if (!stereotype && c.sym.kind === 'interface' && mapperNamespaces.has(c.sym.name)) stereotype = 'MyBatis Mapper (XML)'
    if (!stereotype) continue
    if (c.sym.kind === 'interface' && stereotype !== '@Mapper' && stereotype !== 'MyBatis Mapper (XML)' && stereotype !== '@Repository') continue
    beans.push({
      id: c.sym.id, name: c.sym.name[0].toLowerCase() + c.sym.name.slice(1), type: c.sym.name, stereotype,
      layer: c.sym.layer, external: false, registeredAt: { file: c.file.path, start: c.sym.start, end: c.sym.start },
      implementsIds: c.impls.filter((i) => clsByName.has(i)).map((i) => clsByName.get(i)!.sym.id),
    })
    registrations.push({ kind: stereotype.startsWith('@') ? `${stereotype} 애너테이션` : stereotype, detail: c.sym.name, file: c.file.path, line: c.sym.start })
    // @Bean 메서드
    for (const m of c.methods.filter((mm) => mm.annotations.includes('Bean'))) {
      const t = baseType(m.returnType ?? '')
      beans.push({
        id: `bean:${m.name}`, name: m.name, type: t, stereotype: '@Bean', layer: 'CONFIG',
        external: false, registeredAt: { file: c.file.path, start: m.start, end: m.end }, implementsIds: [],
      })
      registrations.push({ kind: '@Bean 메서드', detail: `${c.sym.name}.${m.name}() → ${t}`, file: c.file.path, line: m.start })
    }
  }
  for (const f of files.filter((x) => x.language === 'xml' || x.language === 'java')) {
    f.lines.forEach((line, i) => {
      const scan = line.match(/<context:component-scan[^>]*base-package\s*=\s*"([^"]+)"/)
      if (scan) registrations.push({ kind: 'XML component-scan', detail: scan[1], file: f.path, line: i + 1 })
      const xb = line.match(/<bean\b[^>]*\bid\s*=\s*"(\w+)"[^>]*\bclass\s*=\s*"([\w.]+)"/)
      if (xb) {
        const t = xb[2].split('.').pop()!
        beans.push({ id: `bean:${xb[1]}`, name: xb[1], type: t, stereotype: 'XML <bean>', layer: 'CONFIG', external: false, registeredAt: { file: f.path, start: i + 1, end: i + 1 }, implementsIds: [] })
        registrations.push({ kind: 'XML <bean>', detail: `${xb[1]} : ${t}`, file: f.path, line: i + 1 })
      }
      const ann = line.match(/@(ComponentScan|MapperScan|SpringBootApplication)\b(?:\(([^)]*)\))?/)
      if (ann) registrations.push({ kind: `@${ann[1]}`, detail: ann[2]?.replace(/"/g, '') ?? '', file: f.path, line: i + 1 })
    })
  }
  // 주입 대상 중 Bean 정의를 찾지 못한 외부 타입
  for (const d of deps.filter((x) => x.type === 'INJECTS' && x.to.startsWith('ext:'))) {
    const t = d.to.slice(4)
    const def = beans.find((b) => b.type === t && b.stereotype === '@Bean')
    if (def) d.to = def.id
    else if (!beans.some((b) => b.id === d.to)) {
      beans.push({ id: d.to, name: t[0].toLowerCase() + t.slice(1), type: t, stereotype: '외부 라이브러리', layer: 'OTHER', external: true, implementsIds: [] })
    }
  }

  // --- 업무 기능(Feature) ---
  const symById = new Map(symbols.map((s) => [s.id, s]))
  const callsFrom = (id: string) => calls.filter((c) => c.from === id).sort((a, b) => a.line - b.line)
  const features: Feature[] = []
  for (const ep of endpoints.filter((e) => e.layer === 'CONTROLLER')) {
    const chain: string[] = []
    const seen = new Set<string>()
    const visit = (id: string) => {
      if (seen.has(id)) return
      seen.add(id)
      chain.push(id)
      for (const c of callsFrom(id)) visit(c.to)
    }
    const viewSymbols = calls.filter((c) => c.to === ep.id && symById.get(c.from)?.layer === 'VIEW').map((c) => c.from)
    viewSymbols.forEach((v) => { seen.add(v); chain.push(v) })
    visit(ep.id)
    if (ep.rendersView) chain.push(`file:${ep.rendersView}`)
    features.push({
      id: ep.id, entry: ep.id, name: ep.name, http: ep.http, viewSymbols, chain,
      tables: chain.filter((id) => id.startsWith('table:')),
    })
  }
  if (files.length === 0) warnings.push('분석 가능한 파일이 없습니다. (지원 확장자: ' + SUPPORTED_EXT.join(', ') + ')')
  else if (features.length === 0) warnings.push('Controller의 요청 매핑(@GetMapping, @PostMapping 등)을 찾지 못했습니다. 업무 기능 대신 전체 구조만 표시합니다.')

  const project: Project = {
    name, source, files, symbols, calls, deps: dedupeDeps(deps), features, flows: {}, autoFlows: {}, explanations: [], scenarios: {},
    beans, registrations, warnings,
  }
  for (const f of features) {
    project.autoFlows[f.id] = generateFlow(project, f)
    project.flows[f.id] = project.autoFlows[f.id]
  }
  return project
}

function dedupeDeps(deps: DepRel[]): DepRel[] {
  const m = new Map<string, DepRel>()
  for (const d of deps) {
    const k = `${d.from}|${d.to}|${d.type}`
    if (!m.has(k)) m.set(k, d)
  }
  return [...m.values()]
}

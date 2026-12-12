// 개정판(v2) 데이터 모델
// 업무 흐름 / 실행 흐름 / 구조적 관계를 서로 다른 데이터로 관리하고, 코드 위치(CodeRange)와 심볼로만 연결한다.

export type Layer = 'VIEW' | 'CLIENT' | 'CONTROLLER' | 'SERVICE' | 'MAPPER' | 'DATABASE' | 'DOMAIN' | 'CONFIG' | 'OTHER'

/** 업무 기능 흐름에 등장하는 핵심 계층 순서 (아키텍처 뷰). CLIENT는 React 등의 API 요청 모듈 */
export const MAIN_LAYERS: Layer[] = ['VIEW', 'CLIENT', 'CONTROLLER', 'SERVICE', 'MAPPER', 'DATABASE']
export const LAYER_ORDER: Layer[] = ['VIEW', 'CLIENT', 'CONTROLLER', 'SERVICE', 'MAPPER', 'DATABASE', 'DOMAIN', 'CONFIG', 'OTHER']

// 계층 색: bg = 배경, color = 글씨, dark = 선 · 테두리 · 아이콘
// View #66ccff 계열 · Controller #cc33ff 계열 · Service #3333ff 계열 · Mapper #ff6633 계열 · Database #99ccff 계열
export const LAYER_INFO: Record<Layer, { title: string; desc: string; icon: string; color: string; bg: string; dark: string; /** 선택 강조용 형광색: 같은 계열의 연하고 쨍한 색 */ neon: string }> = {
  VIEW: { title: 'View', desc: '화면 / 사용자 입력', icon: '🖥', color: '#0b6e9e', bg: '#e0f5ff', dark: '#66ccff', neon: '#6ff3ff' },
  CLIENT: { title: 'API Client', desc: '서버 요청 전송 (fetch / axios)', icon: '📡', color: '#0e7490', bg: '#e0f4f8', dark: '#0891b2', neon: '#5cffd6' },
  CONTROLLER: { title: 'Controller', desc: '요청 수신 및 응답 처리', icon: '🔀', color: '#8a00b8', bg: '#f6e0ff', dark: '#cc33ff', neon: '#e47dff' },
  SERVICE: { title: 'Service', desc: '업무 규칙 및 처리 순서', icon: '⚙', color: '#1f1fb8', bg: '#e3e3ff', dark: '#3333ff', neon: '#8a8aff' },
  MAPPER: { title: 'Mapper / DAO', desc: 'SQL · ORM 데이터 접근 요청', icon: '🗂', color: '#b83a0f', bg: '#ffe8de', dark: '#ff6633', neon: '#ff9a5c' },
  DATABASE: { title: 'Database', desc: '테이블에 데이터 저장/조회', icon: '🛢', color: '#1d5f9e', bg: '#e3f1ff', dark: '#99ccff', neon: '#7dd8ff' },
  DOMAIN: { title: 'Domain / VO', desc: '데이터를 담는 객체', icon: '📦', color: '#475569', bg: '#eef1f5', dark: '#64748b', neon: '#a9b6ff' },
  CONFIG: { title: 'Config', desc: '설정 / Bean 등록', icon: '🔧', color: '#0f766e', bg: '#e0f5f3', dark: '#14a39a', neon: '#5cffc4' },
  OTHER: { title: 'Other', desc: '기타', icon: '📄', color: '#475569', bg: '#f1f3f6', dark: '#7b8494', neon: '#c9d4e6' },
}

export interface SourceFile {
  path: string
  name: string
  language: string
  content: string
  lines: string[]
  layer: Layer
}

export type SymbolKind =
  | 'file' | 'class' | 'interface' | 'method' | 'constructor' | 'sql' | 'jsfunction' | 'table'
  | 'function' | 'component' | 'hook' | 'route'

export interface CodeSymbol {
  id: string
  kind: SymbolKind
  name: string
  file: string // 가상 심볼(정의 위치 없는 테이블 등)은 ''
  start: number
  end: number
  layer: Layer
  owner?: string // 메서드 → 클래스 심볼 id, jsfunction/sql → 파일 심볼 id
  annotations: string[]
  returnType?: string
  params?: string
  http?: { method: string; path: string }
  sqlType?: string // SELECT / INSERT / UPDATE / DELETE
  sqlText?: string
  rendersView?: string // Controller가 반환하는 뷰 파일 경로
  fqn?: string
}

/** 실행 흐름: A 메서드가 B를 호출한다 (호출 위치 line은 A가 있는 파일 기준) */
export interface CallRel { from: string; to: string; line: number; text: string; via?: string }

/** 구조적 관계: 클래스/객체 간 관계 */
export type DepType = 'INJECTS' | 'IMPLEMENTS' | 'EXTENDS' | 'USES' | 'MAPS' | 'REQUESTS' | 'IMPORTS' | 'RENDERS'
export interface DepRel {
  from: string
  to: string // 프로젝트 외부 타입은 'ext:타입명'
  type: DepType
  injection?: 'constructor' | 'field' | 'setter'
  file: string
  line: number
}

export interface CodeRange { file: string; start: number; end: number }

/** 업무 흐름 */
export type BizNodeType = 'START' | 'END' | 'ACTION' | 'CONDITION' | 'INPUT' | 'OUTPUT' | 'DATABASE' | 'ERROR'
export interface BizNode { id: string; type: BizNodeType; label: string; description?: string; ranges: CodeRange[]; rule?: string }
export interface BizEdge { id: string; source: string; target: string; label?: string; kind: 'normal' | 'true' | 'false' | 'error' | 'loop' }
export interface BizFlow { nodes: BizNode[]; edges: BizEdge[]; generated: boolean }

export interface Feature {
  id: string // 진입 Controller 메서드 심볼 id
  entry: string
  name: string
  description?: string
  http?: { method: string; path: string }
  viewSymbols: string[] // 이 기능을 호출하는 화면 함수/폼
  chain: string[] // 실행 순서(DFS)로 방문한 심볼 id
  tables: string[]
}

export interface Explanation {
  file: string
  start: number
  end: number
  title: string
  syntax?: string
  role?: string
  reason?: string
  result?: string
  alternative?: string
  caution?: string
  concepts?: string[]
  auto?: boolean
}

export interface ExecStep {
  file: string
  line: number
  nodeId?: string // 업무 흐름 노드
  symbolId?: string // 실행 중인 메서드
  vars: Record<string, string>
  stack: string[]
  note: string
  cond?: { expr: string; result: boolean }
}
export interface ExecScenario { id: string; name: string; description: string; steps: ExecStep[]; /** 코드 구조로 자동 생성 (작성된 시나리오가 없을 때) */ auto?: boolean }

export interface Project {
  /** 서버(FastAPI)에 저장된 프로젝트 id. 브라우저에서만 분석한 경우 없음 */
  id?: number
  name: string
  source: 'sample' | 'upload' | 'paste' | 'zip' | 'github' | string
  /** 감지된 기술 스택 (React, Express, Spring ...) */
  stacks?: string[]
  /** 분석 엔진: server = Tree-sitter AST(서버), browser = 규칙 기반(브라우저) */
  engine?: 'server' | 'browser'
  files: SourceFile[]
  symbols: CodeSymbol[]
  calls: CallRel[]
  deps: DepRel[]
  features: Feature[]
  /** 학습용으로 작성된 업무 흐름(없으면 자동 추정 초안과 동일) */
  flows: Record<string, BizFlow>
  /** 코드에서 규칙 기반으로 추정한 업무 흐름 초안 */
  autoFlows: Record<string, BizFlow>
  explanations: Explanation[]
  scenarios: Record<string, ExecScenario[]>
  beans: BeanInfo[]
  registrations: { kind: string; detail: string; file: string; line: number }[]
  warnings: string[]
}

/** IoC 컨테이너가 관리하는 Bean */
export interface BeanInfo {
  id: string // 심볼 id 또는 ext:이름
  name: string
  type: string
  stereotype: string // @Controller, @Service, @Mapper, @Bean, 외부 등
  layer: Layer
  external: boolean
  registeredAt?: CodeRange
  implementsIds: string[] // 인터페이스 심볼 id
}

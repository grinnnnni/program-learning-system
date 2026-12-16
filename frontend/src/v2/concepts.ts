// Concept Mapping: 코드 위치 ↔ 설계 개념(MVC, IoC, DI, 트랜잭션 ...) 연결
import type { CodeRange, Layer, Project } from './types.ts'

export type ViewId = 'business' | 'sequence' | 'timeline' | 'arch' | 'di' | 'project'
export type Perspective = 'business' | 'execution' | 'structure'

export interface ConceptDef {
  id: string
  name: string
  perspective: Perspective
  summary: string
  detail: string
  view: ViewId
  rules: { re: RegExp; lang?: string[]; layer?: Layer[] }[]
}

const JS = ['javascript', 'typescript']
const PY = ['python']

export const PERSPECTIVE_LABEL: Record<Perspective, string> = { business: '업무 흐름', execution: '실행 흐름', structure: '구조적 관계' }

export const CONCEPTS: ConceptDef[] = [
  {
    id: 'mvc', name: 'MVC 패턴', perspective: 'structure', view: 'arch',
    summary: '화면(View) · 요청 처리(Controller) · 업무 처리(Model/Service)를 분리한다.',
    detail: 'View는 보여주기만, Controller는 요청을 받아 위임하고 응답만, Service는 업무 규칙을 담당한다. 계층마다 책임이 분리되어 변경이 다른 계층으로 번지지 않는다.',
    rules: [{ re: /@(Rest)?Controller\b/ }, { re: /@(Get|Post|Put|Delete|Patch|Request)Mapping\b/ }, { re: /return\s+"[\w/]+"\s*;/, layer: ['CONTROLLER'] },
      { re: /^\s*@\w+\.(get|post|put|delete|patch|route|api_route)\s*\(/, lang: PY }],
  },
  {
    id: 'ioc', name: 'IoC (제어의 역전)', perspective: 'structure', view: 'di',
    summary: '객체 생성과 관리의 제어권이 개발자 코드에서 스프링 컨테이너로 넘어간다.',
    detail: '개발자는 new로 객체를 만들지 않고 @Service, @Controller, @Bean 등으로 "등록"만 한다. 컨테이너가 객체(Bean)를 만들고, 생명주기를 관리하고, 필요한 곳에 연결한다.',
    rules: [{ re: /@(Service|Controller|RestController|Repository|Component|Mapper|Configuration|Bean|SpringBootApplication|MapperScan|ComponentScan)\b/ }, { re: /<bean\b|component-scan/, lang: ['xml'] }],
  },
  {
    id: 'di', name: 'DI (의존성 주입)', perspective: 'structure', view: 'di',
    summary: '필요한 객체를 직접 만들지 않고 외부(컨테이너)에서 전달받는다.',
    detail: 'IoC를 구현하는 방법이다. 생성자 주입(권장), 필드 주입(@Autowired), 세터 주입이 있다. FastAPI에서는 매개변수 = Depends(함수)로 요청마다 필요한 객체(DB 세션 · 로그인 사용자)를 주입받는다. "주입받는다"는 구조적 관계이고, 주입받은 객체의 메서드를 "호출"하는 것은 실행 흐름이다.',
    rules: [{ re: /@Autowired\b|@Inject\b|@Resource\b|@RequiredArgsConstructor\b/ }, { re: /\bDepends\s*\(/, lang: PY }],
  },
  {
    id: 'interface', name: '인터페이스와 다형성', perspective: 'structure', view: 'di',
    summary: '인터페이스 타입에 의존하고, 실제 실행되는 구현체는 실행 시점에 결정된다.',
    detail: 'Controller는 MemberService(인터페이스)만 알고, 컨테이너가 MemberServiceImpl을 주입한다. 구현체를 바꿔도 사용하는 쪽 코드는 바뀌지 않는다.',
    rules: [{ re: /\binterface\s+\w+/, lang: ['java'] }, { re: /\bimplements\b/, lang: ['java'] }],
  },
  {
    id: 'transaction', name: '트랜잭션', perspective: 'execution', view: 'timeline',
    summary: '여러 DB 작업을 하나의 단위로 묶어 모두 성공하거나 모두 취소(롤백)한다.',
    detail: '@Transactional 메서드에서 RuntimeException이 발생하면 그 안의 DB 변경이 롤백된다. 실행 타임라인에서 BEGIN → COMMIT/ROLLBACK 시점을 확인할 수 있다.',
    rules: [{ re: /@Transactional\b/ }, { re: /\b(commit|rollback)\s*\(/i }],
  },
  {
    id: 'exception', name: '예외 처리', perspective: 'execution', view: 'business',
    summary: '업무 규칙 위반이나 오류를 예외로 던지고, 호출한 쪽에서 받아 처리한다.',
    detail: 'throw(Python은 raise)된 예외는 호출 스택을 거슬러 올라가 가장 가까운 catch(except)에서 처리된다. 업무 흐름도에서는 "거절/오류" 경로로 나타난다.',
    rules: [{ re: /\bthrow\s+new\b/ }, { re: /\bcatch\s*\(/ }, { re: /extends\s+\w*(Exception|Error)\b/ },
      { re: /\braise\b|^\s*except\b|^\s*class\s+\w+\s*\(\s*\w*(Exception|Error)\s*\)/, lang: PY }],
  },
  {
    id: 'ajax', name: '비동기 요청 (AJAX)', perspective: 'execution', view: 'sequence',
    summary: '페이지를 새로고침하지 않고 서버에 요청을 보내고 응답을 받는다.',
    detail: 'fetch / $.ajax / axios 등으로 요청을 보내면 응답이 올 때까지 화면은 계속 동작하고, 응답이 오면 then(콜백)이 실행된다.',
    rules: [{ re: /\bfetch\s*\(|\$\.ajax\s*\(|\baxios\.|XMLHttpRequest|\b(api|http|client)\.(get|post|put|delete|patch)\s*\(/ },
      { re: /\b(requests|httpx)\.(get|post|put|delete|patch)\s*\(/, lang: PY }],
  },
  {
    id: 'json', name: 'JSON 변환 (직렬화)', perspective: 'execution', view: 'sequence',
    summary: '객체 ↔ JSON 문자열 변환. 화면과 서버가 데이터를 주고받는 형식이다.',
    detail: '@RequestBody는 JSON → 객체(역직렬화), @ResponseBody는 객체 → JSON(직렬화). 화면에서는 JSON.stringify / res.json()을 사용한다.',
    rules: [{ re: /@RequestBody\b|@ResponseBody\b|@RestController\b|JSON\.stringify|\.json\(\)/ },
      { re: /\bjsonify\s*\(|\bjson\.(dumps|loads)\s*\(|\.model_dump(_json)?\s*\(|\bJSONResponse\s*\(/, lang: PY }],
  },
  {
    id: 'mybatis', name: 'MyBatis SQL 매핑', perspective: 'structure', view: 'project',
    summary: 'Mapper 인터페이스 메서드와 XML의 SQL을 namespace + id로 연결한다.',
    detail: 'Mapper 인터페이스에는 구현 클래스가 없다. MyBatis가 프록시 객체를 만들어 호출 시 XML의 같은 id SQL을 실행한다.',
    rules: [{ re: /<mapper\b|<(select|insert|update|delete)\b/, lang: ['xml'] }, { re: /@Mapper\b|@MapperScan\b/ }],
  },
  {
    id: 'binding', name: '파라미터 바인딩 / SQL Injection', perspective: 'execution', view: 'sequence',
    summary: '#{ }는 값을 안전하게 바인딩하고, ${ }는 문자열을 그대로 이어 붙인다.',
    detail: '#{userId}는 PreparedStatement의 ?로 처리되어 SQL Injection을 막는다. ${ }는 정렬 컬럼명처럼 꼭 필요한 경우에만 검증 후 사용한다.',
    rules: [{ re: /#\{\w+\}/, lang: ['xml'] }, { re: /\$\{\w+\}/, lang: ['xml'] }],
  },
  {
    id: 'encrypt', name: '비밀번호 암호화', perspective: 'business', view: 'business',
    summary: '비밀번호는 단방향 해시로 저장해 원문을 알 수 없게 한다.',
    detail: 'BCrypt는 같은 값이라도 매번 다른 해시를 만들고(솔트), 로그인 시 matches()로 비교한다.',
    rules: [{ re: /PasswordEncoder|BCrypt|\.encode\(/ }],
  },
  {
    id: 'validation', name: '입력값 · 업무 규칙 검증', perspective: 'business', view: 'business',
    summary: '처리 전에 입력값과 업무 규칙을 검사하고, 위반 시 거절 경로로 보낸다.',
    detail: '필수값 검사, 중복 검사 같은 업무 규칙은 업무 흐름도의 조건(CONDITION) 노드가 된다. DB 제약조건(PK, UNIQUE)은 마지막 방어선이다.',
    rules: [{ re: /@Valid\b|@NotBlank\b|@NotNull\b|isBlank\(\)|isEmpty\(\)|==\s*null/ }, { re: /PRIMARY KEY|UNIQUE|@unique/i, lang: ['sql', 'prisma'] },
      { re: /status\(4\d\d\)|throw new \w*(Validation|BadRequest|Conflict)\w*/, lang: JS },
      { re: /\bclass\s+\w+\s*\(\s*BaseModel\s*\)|\bField\s*\(|_validator\b|\bis None\b|HTTPException\s*\(\s*(status_code\s*=\s*)?4\d\d|\babort\s*\(\s*4\d\d/, lang: PY }],
  },
  // ---------------- React · Node.js ----------------
  {
    id: 'component', name: 'React 컴포넌트와 props', perspective: 'structure', view: 'arch',
    summary: '화면을 컴포넌트 단위로 나누고, 부모가 자식에게 props로 데이터를 내려준다.',
    detail: '컴포넌트는 props를 받아 JSX(화면)를 반환하는 함수다. <UserTable users={users} />처럼 다른 컴포넌트를 렌더링하는 관계는 구조적 관계(렌더링 트리)이고, 사용자의 클릭으로 핸들러가 실행되는 것은 실행 흐름이다.',
    rules: [{ re: /<[A-Z]\w*[\s/>]/, lang: JS }],
  },
  {
    id: 'state', name: '상태(state)와 훅', perspective: 'execution', view: 'timeline',
    summary: 'useState로 만든 상태가 바뀌면 컴포넌트가 다시 렌더링된다.',
    detail: 'const [form, setForm] = useState(...)처럼 값과 변경 함수를 함께 만든다. 상태를 직접 수정하지 않고 setForm으로 새 값을 넣어야 화면이 갱신된다.',
    rules: [{ re: /\buse(State|Reducer|Context|Ref|Memo|Callback)\b/, lang: JS }],
  },
  {
    id: 'effect', name: 'useEffect (부수효과)', perspective: 'execution', view: 'sequence',
    summary: '화면이 그려진 뒤 데이터 조회 같은 외부 작업을 실행한다.',
    detail: '의존성 배열([])이 비어 있으면 처음 한 번만 실행된다. 서버 요청 → 응답 → setState → 다시 렌더링 순서로 화면이 바뀐다.',
    rules: [{ re: /\buseEffect\s*\(/, lang: JS }],
  },
  {
    id: 'async', name: 'async / await', perspective: 'execution', view: 'sequence',
    summary: '비동기 작업(Promise)이 끝날 때까지 기다렸다가 다음 줄을 실행한다.',
    detail: 'await는 서버 응답이나 DB 결과를 기다리는 동안 다른 작업을 막지 않는다. 실패는 try/catch로 받는다.',
    rules: [{ re: /\bawait\b|\basync\b/, lang: JS }, { re: /\bawait\b|\basync\s+(def|with|for)\b/, lang: PY }],
  },
  {
    id: 'routing', name: 'REST 라우팅', perspective: 'execution', view: 'sequence',
    summary: 'HTTP 메서드 + URL 경로를 처리 함수(핸들러)에 연결한다.',
    detail: 'Express는 router.post("/", handler), NestJS는 @Post() 데코레이터, Spring은 @PostMapping, FastAPI는 @router.post("/"), Flask는 @bp.route("/", methods=["POST"])로 연결한다. app.use("/api/users", router)처럼 경로 앞부분(prefix)을 붙여 묶을 수 있다.',
    rules: [{ re: /\b(router|app)\.(get|post|put|delete|patch)\s*\(|@(Get|Post|Put|Delete|Patch)\(/, lang: JS },
      { re: /^\s*@\w+\.(get|post|put|delete|patch|route|api_route)\s*\(|\.(include_router|register_blueprint)\s*\(/, lang: PY }],
  },
  {
    id: 'middleware', name: '미들웨어', perspective: 'execution', view: 'business',
    summary: '요청이 핸들러에 도착하기 전/후에 공통 처리(검증, 인증, 오류 처리)를 끼워 넣는다.',
    detail: 'next()를 호출하면 다음 단계로, 응답을 보내면 거기서 끝난다. next(err)는 에러 처리 미들웨어로 넘긴다.',
    rules: [{ re: /\bnext\s*\(|\b(app|router)\.use\s*\(/, lang: JS },
      { re: /\badd_middleware\s*\(|@\w+\.middleware\s*\(|@\w+\.(before|after)_request\b/, lang: PY }],
  },
  {
    id: 'orm', name: 'ORM (Prisma · TypeORM · JPA · SQLAlchemy)', perspective: 'structure', view: 'project',
    summary: 'SQL 대신 객체 메서드로 DB를 조회/저장하고, 모델(엔티티)이 테이블과 연결된다.',
    detail: 'prisma.user.findMany(), repository.save(), JpaRepository 메서드, SQLAlchemy의 db.query(User) · db.add(user)는 실행 시 SQL로 바뀐다. 모델 정의(schema.prisma, @Entity, __tablename__이 있는 클래스)가 테이블 구조다.',
    rules: [{ re: /\bprisma\.\w+\.\w+\(|\.(findOneBy|findUnique|findMany)\(|@Entity\b|extends\s+(Jpa|Crud)Repository/ }, { re: /^\s*model\s+\w+\s*\{/, lang: ['prisma'] },
      { re: /\.query\s*\(|\.query\.\w+\s*\(|\.objects\.\w+\s*\(|__tablename__|\bColumn\s*\(|\bselect\s*\(\s*[A-Z]|\b(db|session)\.(add|add_all|delete|merge)\s*\(/, lang: PY }],
  },
  {
    id: 'module', name: '모듈 import / export', perspective: 'structure', view: 'project',
    summary: '필요한 함수·객체를 다른 파일에서 직접 가져와 연결한다.',
    detail: 'IoC 컨테이너가 없는 Express/React · Python에서는 import가 곧 의존 관계다. 사용하는 쪽이 의존 대상을 직접 선택한다는 점이 DI와 다르다.',
    rules: [{ re: /^\s*import\s.+\sfrom\s|^\s*export\s(default\s)?(function|const|class|async)/, lang: JS },
      { re: /^\s*from\s+\S+\s+import\s|^import\s/, lang: PY }],
  },
]

const cache = new WeakMap<Project, Record<string, CodeRange[]>>()

/** 개념별 코드 위치 목록 */
export function conceptOccurrences(p: Project): Record<string, CodeRange[]> {
  const hit = cache.get(p)
  if (hit) return hit
  const out: Record<string, CodeRange[]> = Object.fromEntries(CONCEPTS.map((c) => [c.id, []]))
  const push = (id: string, r: CodeRange) => {
    if (!out[id].some((x) => x.file === r.file && x.start === r.start)) out[id].push(r)
  }
  for (const f of p.files) {
    f.lines.forEach((line, i) => {
      const t = line.trim()
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('<!--') || t.startsWith('--')) return
      if (f.language === 'java' && t.startsWith('import ')) return
      if (f.language === 'python' && t.startsWith('#')) return
      for (const c of CONCEPTS) {
        if (c.rules.some((r) => (!r.lang || r.lang.includes(f.language)) && (!r.layer || r.layer.includes(f.layer)) && r.re.test(line))) {
          push(c.id, { file: f.path, start: i + 1, end: i + 1 })
        }
      }
    })
  }
  // 분석 결과 기반 개념 위치
  for (const d of p.deps) {
    if (d.type === 'INJECTS') push('di', { file: d.file, start: d.line, end: d.line })
    if (d.type === 'IMPLEMENTS') push('interface', { file: d.file, start: d.line, end: d.line })
  }
  for (const s of p.symbols) {
    if (s.kind === 'constructor' && p.deps.some((d) => d.from === s.owner && d.injection === 'constructor')) {
      push('di', { file: s.file, start: s.start, end: s.end })
    }
  }
  for (const c of p.calls) {
    if (c.via) {
      const from = p.symbols.find((s) => s.id === c.from)
      if (from) push('interface', { file: from.file, start: c.line, end: c.line })
    }
  }
  Object.values(out).forEach((rs) => rs.sort((a, b) => a.file.localeCompare(b.file) || a.start - b.start))
  cache.set(p, out)
  return out
}

export function conceptsAt(p: Project, file: string, line: number): string[] {
  const occ = conceptOccurrences(p)
  return CONCEPTS.filter((c) => occ[c.id].some((r) => r.file === file && line >= r.start && line <= r.end)).map((c) => c.id)
}

export const conceptById = (id: string) => CONCEPTS.find((c) => c.id === id)

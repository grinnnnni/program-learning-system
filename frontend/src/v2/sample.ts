// 샘플 프로젝트(회원 관리) + 학습용으로 작성한 업무 흐름 / 설명 / 실행 시나리오
// 코드 위치는 라인 번호 대신 텍스트 앵커로 지정한다.

import { lineOf } from '../common/anchors.ts'
import { analyzeProject } from './analyzer.ts'
import type { BizFlow, CodeRange, ExecScenario, ExecStep, Explanation, Project } from './types.ts'

const raw = import.meta.glob('./sample-project/**/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
export const SAMPLE_FILES = Object.entries(raw).map(([k, v]) => ({ path: k.replace('./sample-project/', ''), content: v }))

const JSP = 'src/main/webapp/WEB-INF/views/member/join.jsp'
const CTRL = 'src/main/java/com/codeflow/member/controller/MemberController.java'
const IMPL = 'src/main/java/com/codeflow/member/service/MemberServiceImpl.java'
const MAPPER = 'src/main/java/com/codeflow/member/mapper/MemberMapper.java'
const XML = 'src/main/resources/mapper/MemberMapper.xml'
const SQL = 'src/main/resources/db/schema.sql'
const SEC = 'src/main/java/com/codeflow/config/SecurityConfig.java'
const EXC = 'src/main/java/com/codeflow/member/exception/DuplicateMemberException.java'
const VO = 'src/main/java/com/codeflow/member/vo/MemberVO.java'
const APP = 'src/main/java/com/codeflow/CodeflowApplication.java'

export const SAMPLE_NAME = '회원 관리 샘플 (Spring MVC + JSP + MyBatis)'

/** 브라우저 분석기로 샘플을 분석 (서버가 꺼져 있을 때) */
export function buildSampleProject(): Project {
  const p = analyzeProject(SAMPLE_NAME, SAMPLE_FILES, 'sample')
  p.engine = 'browser'
  return annotateSample(p)
}

/** 분석 결과(서버 · 브라우저 공통)에 학습용으로 작성한 업무 흐름 · 설명 · 실행 시나리오를 덧씌운다 */
export function annotateSample(p: Project): Project {
  p.source = 'sample'
  const text = (path: string) => p.files.find((f) => f.path === path)!.content
  /** start 앵커 줄 ~ end 앵커 줄. after가 있으면 그 줄 이후에서 start를 찾는다 */
  const R = (file: string, start: string, end?: string, after?: string): CodeRange => {
    const from = after ? lineOf(text(file), after) : 1
    const s = lineOf(text(file), start, from)
    return { file, start: s, end: end ? lineOf(text(file), end, s) : s }
  }
  const SYM = (id: string): CodeRange => {
    const s = p.symbols.find((x) => x.id === id)!
    return { file: s.file, start: s.start, end: s.end }
  }

  // ---- 업무 기능 이름 ----
  const meta: Record<string, [string, string]> = {
    'MemberController.join': ['회원가입', '가입 정보를 입력받아 아이디 중복을 확인하고, 비밀번호를 암호화해 회원 정보를 저장한다.'],
    'MemberController.checkId': ['아이디 중복 확인', '입력한 아이디가 이미 사용 중인지 조회해 알려준다.'],
    'MemberController.joinForm': ['회원가입 화면 열기', '회원가입 입력 화면(JSP)을 응답한다.'],
  }
  p.features.forEach((f) => { if (meta[f.id]) { f.name = meta[f.id][0]; f.description = meta[f.id][1] } })
  const order = ['MemberController.join', 'MemberController.checkId', 'MemberController.joinForm']
  p.features.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))

  // ---- 회원가입 업무 흐름 (사람이 작성) ----
  const joinFlow: BizFlow = {
    generated: false,
    nodes: [
      { id: 'b1', type: 'START', label: '회원가입 요청', rule: '사용자가 가입 정보를 입력하고 [가입하기]를 누른다.',
        ranges: [R(JSP, 'function join()', 'body: JSON.stringify(member)'), R(CTRL, '@PostMapping("/join")', 'public Map<String, Object> join(')] },
      { id: 'b2', type: 'CONDITION', label: '아이디가 비어 있는가?', rule: '아이디는 필수 입력값이다.',
        ranges: [R(CTRL, 'if (member.getUserId() == null', '}')] },
      { id: 'b3', type: 'ERROR', label: '입력 오류 응답', rule: '"아이디를 입력하세요." 안내 후 종료',
        ranges: [R(CTRL, 'result.put("success", false);', 'return result;')] },
      { id: 'b4', type: 'DATABASE', label: '같은 아이디 회원 수 조회', rule: 'MEMBER 테이블에서 USER_ID로 COUNT 조회',
        ranges: [R(IMPL, 'return memberMapper.countByUserId'), R(MAPPER, 'int countByUserId'), R(XML, '<select id="countByUserId"', '</select>')] },
      { id: 'b5', type: 'CONDITION', label: '이미 사용 중인 아이디인가?', rule: '아이디는 중복될 수 없다.',
        ranges: [R(IMPL, 'if (isDuplicateId(', '}'), R(IMPL, 'public boolean isDuplicateId', '}')] },
      { id: 'b6', type: 'ERROR', label: '가입 거절 (중복 아이디)', rule: '예외로 처리를 중단하고 트랜잭션을 롤백한다.',
        ranges: [R(IMPL, 'throw new DuplicateMemberException'), R(CTRL, '} catch (DuplicateMemberException e)', 'result.put("message", e.getMessage());'), R(EXC, 'public class DuplicateMemberException')] },
      { id: 'b7', type: 'ACTION', label: '비밀번호 암호화', rule: '비밀번호는 원문이 아닌 암호화된 값으로 저장한다.',
        ranges: [R(IMPL, 'String encodedPassword', 'member.setPassword(encodedPassword);'), R(SEC, '@Bean', 'return new BCryptPasswordEncoder();')] },
      { id: 'b8', type: 'DATABASE', label: '회원 정보 저장', rule: 'MEMBER 테이블에 INSERT',
        ranges: [R(IMPL, 'memberMapper.insertMember(member);'), R(MAPPER, 'int insertMember'), R(XML, '<insert id="insertMember"', '</insert>'), R(SQL, 'CREATE TABLE MEMBER', ');')] },
      { id: 'b9', type: 'OUTPUT', label: '가입 결과 응답', rule: '성공 여부와 안내 메시지를 JSON으로 응답하고 화면에서 알린다.',
        ranges: [R(CTRL, 'result.put("success", true);', 'result.put("message", "회원가입이 완료되었습니다.");'), R(CTRL, 'return result;', undefined, '} catch (DuplicateMemberException e)'), R(JSP, '.then(data => {', 'location.href', 'function join()')] },
      { id: 'b10', type: 'END', label: '업무 종료', ranges: [] },
    ],
    edges: [
      { id: 'j1', source: 'b1', target: 'b2', kind: 'normal' },
      { id: 'j2', source: 'b2', target: 'b3', label: 'TRUE', kind: 'true' },
      { id: 'j3', source: 'b2', target: 'b4', label: 'FALSE', kind: 'false' },
      { id: 'j4', source: 'b4', target: 'b5', kind: 'normal' },
      { id: 'j5', source: 'b5', target: 'b6', label: 'TRUE', kind: 'true' },
      { id: 'j6', source: 'b5', target: 'b7', label: 'FALSE', kind: 'false' },
      { id: 'j7', source: 'b7', target: 'b8', kind: 'normal' },
      { id: 'j8', source: 'b8', target: 'b9', kind: 'normal' },
      { id: 'j9', source: 'b6', target: 'b9', label: '실패 응답', kind: 'error' },
      { id: 'j10', source: 'b3', target: 'b10', kind: 'normal' },
      { id: 'j11', source: 'b9', target: 'b10', kind: 'normal' },
    ],
  }
  p.flows['MemberController.join'] = joinFlow

  // ---- 코드 설명 (사람이 작성) ----
  const E = (r: CodeRange, e: Omit<Explanation, 'file' | 'start' | 'end'>): Explanation => ({ ...r, ...e })
  p.explanations = [
    // View
    E(R(JSP, 'const ctx ='), { title: 'JSP EL 표현식 ${...}', syntax: '${pageContext.request.contextPath}는 서버에서 JSP가 HTML로 변환될 때 애플리케이션 경로로 치환된다.', role: '배포 경로가 바뀌어도 요청 URL이 깨지지 않게 한다.', concepts: ['mvc'] }),
    E(SYM(`${JSP}#checkId`), { title: '아이디 중복 확인 함수', syntax: 'function 선언 + fetch(GET)', role: '[중복 확인] 버튼 클릭 시 서버에 아이디 사용 여부를 묻는다.', result: 'GET /member/check-id → MemberController.checkId()', concepts: ['ajax'] }),
    E(R(JSP, "fetch(ctx + '/member/check-id"), { title: 'fetch (GET 요청)', syntax: "fetch(url) — 브라우저가 서버에 HTTP 요청을 보내고 Promise를 돌려준다. 쿼리스트링(?userId=)으로 값을 전달한다.", role: '페이지 이동 없이 중복 여부만 확인한다.', caution: 'encodeURIComponent로 특수문자를 인코딩해야 URL이 깨지지 않는다.', concepts: ['ajax'] }),
    E(R(JSP, 'function join()', '};'), { title: '회원가입 요청 함수 · 입력값 수집', syntax: '객체 리터럴 { key: value }로 입력 필드 값을 모은다.', role: '화면 입력값을 하나의 회원 객체(JSON)로 만든다. 필드 이름은 MemberVO의 필드와 같아야 한다.', reason: '서버의 @RequestBody MemberVO와 이름이 일치해야 자동으로 매핑된다.', concepts: ['json'] }),
    E(R(JSP, "fetch(ctx + '/member/join'", '})'), { title: 'fetch (POST + JSON 본문)', syntax: "method: 'POST', headers: Content-Type: application/json, body: JSON.stringify(객체)", role: '회원가입 요청을 Controller로 보낸다.', result: 'POST /member/join → MemberController.join()', caution: 'Content-Type이 없으면 서버가 JSON으로 해석하지 못해 415 오류가 난다.', concepts: ['ajax', 'json'] }),
    E(R(JSP, '.then(data => {', 'location.href', 'function join()'), { title: 'Promise then · 응답 처리', syntax: '.then(res => res.json())로 JSON을 객체로 바꾸고 다음 then에서 사용한다.', role: '서버 응답(success, message)에 따라 안내하고 성공 시 메인으로 이동한다.', concepts: ['ajax', 'json'] }),
    // Controller
    E(R(CTRL, '@Controller'), { title: '@Controller', syntax: '스프링 MVC의 Controller임을 표시하는 애너테이션', role: '사용자 요청을 받아 Service에 업무 처리를 맡기고 결과를 응답한다.', reason: '애너테이션이 붙은 클래스를 IoC 컨테이너가 찾아 Bean으로 등록한다(컴포넌트 스캔).', concepts: ['mvc', 'ioc'] }),
    E(R(CTRL, '@RequestMapping("/member")'), { title: '@RequestMapping (클래스 레벨)', syntax: '이 Controller의 모든 요청 URL 앞에 /member가 붙는다.', role: '회원 관련 요청을 한 Controller로 묶는다.', concepts: ['mvc'] }),
    E(R(CTRL, 'private final MemberService memberService;'), { title: '인터페이스 타입 의존성 필드', syntax: 'private final 인터페이스타입 필드;', role: 'Controller는 MemberServiceImpl을 직접 알지 못하고 MemberService 인터페이스에만 의존한다.', reason: '구현체를 바꿔도 Controller 코드는 수정하지 않아도 된다(느슨한 결합).', caution: '이것은 "구조적 관계(의존)"이다. 실제로 언제 호출되는지는 "실행 흐름"에서 본다.', concepts: ['di', 'interface'] }),
    E(R(CTRL, 'public MemberController(MemberService memberService)', '}'), { title: '생성자 주입 (Constructor Injection)', syntax: '생성자 매개변수로 필요한 객체를 받는다.', role: 'IoC 컨테이너가 MemberController를 만들 때 MemberService 타입 Bean(MemberServiceImpl)을 찾아 넣어 준다.', reason: 'final 필드로 불변성을 보장하고, 테스트 시 가짜 객체를 쉽게 넣을 수 있다.', alternative: '필드 주입(@Autowired private MemberService memberService) — 간단하지만 테스트와 불변성에 불리하다.', concepts: ['di', 'ioc'] }),
    E(R(CTRL, '@GetMapping("/join")', '}'), { title: '뷰 이름 반환 (화면 열기)', syntax: '@GetMapping + String 반환 → ViewResolver가 /WEB-INF/views/member/join.jsp를 찾는다.', role: '회원가입 입력 화면을 사용자에게 보여 준다.', concepts: ['mvc'] }),
    E(R(CTRL, '@GetMapping("/check-id")', '}'), { title: '@ResponseBody · @RequestParam', syntax: '@RequestParam: 쿼리스트링 userId를 매개변수로 받는다. @ResponseBody: 반환한 Map을 JSON으로 응답한다.', role: '중복 여부만 JSON으로 돌려준다. (화면 이동 없음)', concepts: ['json', 'mvc'] }),
    E(R(CTRL, '@PostMapping("/join")', 'public Map<String, Object> join('), { title: '@PostMapping · @RequestBody', syntax: '@RequestBody: 요청 본문의 JSON을 MemberVO 객체로 변환(역직렬화)한다.', role: '회원가입 처리 요청의 진입점이다.', concepts: ['mvc', 'json'] }),
    E(R(CTRL, 'if (member.getUserId() == null', '}'), { title: '입력값 검증 (조건문 · 단락 평가)', syntax: 'A == null || A.isBlank() — 왼쪽이 true면 오른쪽은 실행하지 않는다.', role: '업무 규칙 "아이디는 필수"를 Controller에서 먼저 검사한다.', reason: 'null 검사를 먼저 해야 isBlank() 호출 시 NullPointerException이 나지 않는다.', alternative: 'MemberVO 필드에 @NotBlank + 매개변수에 @Valid (Bean Validation)', concepts: ['validation'] }),
    E(R(CTRL, 'try {', undefined, 'public Map<String, Object> join('), { title: 'try 블록', syntax: 'try { ... } catch (예외타입 e) { ... }', role: 'Service에서 업무 규칙 위반 예외가 발생하면 실패 응답으로 바꾼다.', concepts: ['exception'] }),
    E(R(CTRL, 'memberService.join(member);'), { title: 'Service 호출 (실행 흐름)', syntax: '인터페이스 타입 변수로 메서드를 호출한다.', role: '실제로는 컨테이너가 주입한 MemberServiceImpl.join()이 실행된다.', reason: '어떤 구현체가 실행될지는 실행 시점에 결정된다(다형성).', caution: '"호출"은 실행 흐름, "주입"은 구조적 관계 — 서로 다른 관점이다.', concepts: ['interface', 'mvc'] }),
    E(R(CTRL, '} catch (DuplicateMemberException e)', 'result.put("message", e.getMessage());'), { title: 'catch · 업무 예외 처리', syntax: 'catch (DuplicateMemberException e) — 해당 타입의 예외만 잡는다.', role: '아이디 중복 시 success=false와 예외 메시지를 응답한다.', concepts: ['exception'] }),
    E(R(CTRL, 'return result;', undefined, '} catch (DuplicateMemberException e)'), { title: 'Map 반환 → JSON 응답', syntax: '@ResponseBody 메서드가 반환한 Map은 Jackson이 JSON으로 직렬화한다.', role: '화면의 .then(data => ...)이 이 JSON을 받는다.', result: '{"success": true, "message": "회원가입이 완료되었습니다."}', concepts: ['json'] }),
    // Service
    E(R(IMPL, '@Service'), { title: '@Service', syntax: '업무 로직 계층의 Bean임을 표시한다.', role: '업무 규칙과 처리 순서를 담당한다.', concepts: ['ioc', 'mvc'] }),
    E(R(IMPL, 'public class MemberServiceImpl implements MemberService'), { title: '인터페이스 구현 (implements)', syntax: 'class 구현체 implements 인터페이스', role: 'MemberService 계약을 실제로 구현한다. 컨테이너는 MemberService 타입 주입 요청에 이 Bean을 넣는다.', concepts: ['interface', 'di'] }),
    E(R(IMPL, 'public MemberServiceImpl(MemberMapper memberMapper, PasswordEncoder passwordEncoder)', '}'), { title: '생성자 주입 (2개 의존성)', syntax: '생성자 매개변수 = 이 클래스가 일하기 위해 필요한 협력 객체', role: 'MemberMapper(@Mapper Bean)와 PasswordEncoder(@Bean으로 등록)를 컨테이너가 주입한다.', concepts: ['di', 'ioc'] }),
    E(R(IMPL, '@Transactional'), { title: '@Transactional', syntax: '메서드 전체를 하나의 트랜잭션으로 묶는다.', role: '회원가입 도중 예외가 발생하면 DB 변경을 모두 되돌린다(롤백).', caution: 'RuntimeException은 기본적으로 롤백 대상이다. Checked Exception은 rollbackFor 설정이 필요하다.', concepts: ['transaction'] }),
    E(R(IMPL, 'if (isDuplicateId(', '}'), { title: '업무 규칙 1 · 중복 아이디 검사', syntax: 'if (메서드호출()) — boolean을 반환하는 메서드를 조건으로 사용한다.', role: '"아이디는 중복될 수 없다"는 업무 규칙을 코드로 구현한 부분이다.', reason: '조건을 의미 있는 이름의 메서드로 분리하면 업무 규칙이 코드에서 그대로 읽힌다.', concepts: ['validation'] }),
    E(R(IMPL, 'throw new DuplicateMemberException'), { title: '업무 예외 발생 (throw)', syntax: 'throw new 예외클래스(메시지)', role: '중복 아이디이면 가입을 중단한다. 호출한 Controller의 catch가 받는다.', result: '@Transactional에 의해 롤백되고 Controller의 catch 블록이 실행된다.', concepts: ['exception', 'transaction'] }),
    E(R(IMPL, 'String encodedPassword', 'member.setPassword(encodedPassword);'), { title: '업무 규칙 2 · 비밀번호 암호화', syntax: 'passwordEncoder.encode(원문) → 해시 문자열', role: '비밀번호 원문을 DB에 저장하지 않는다.', reason: 'BCrypt는 단방향 해시라 DB가 유출되어도 원문을 알 수 없다. 로그인 시에는 matches()로 비교한다.', concepts: ['encrypt', 'di'] }),
    E(R(IMPL, 'memberMapper.insertMember(member);'), { title: '업무 규칙 3 · 회원 저장 (Mapper 호출)', syntax: 'Mapper 인터페이스 메서드 호출 → MyBatis가 XML의 같은 id SQL을 실행', role: '검증과 암호화가 끝난 회원 정보를 DB에 저장한다.', concepts: ['mybatis'] }),
    E(R(IMPL, 'return memberMapper.countByUserId(userId) > 0;'), { title: '비교 결과를 boolean으로 반환', syntax: 'return 숫자 > 0; — 비교식 자체가 true/false 값이다.', role: '같은 아이디가 1건 이상이면 중복으로 판단한다.', concepts: ['mybatis'] }),
    // Mapper
    E(R(MAPPER, '@Mapper'), { title: '@Mapper (MyBatis)', syntax: '구현 클래스 없이 인터페이스만 선언한다.', role: 'MyBatis가 실행 시점에 이 인터페이스의 구현 객체(프록시)를 만들어 Bean으로 등록한다.', reason: 'SQL은 XML에, 호출 규약은 인터페이스에 두어 역할을 분리한다.', concepts: ['mybatis', 'ioc'] }),
    E(R(MAPPER, 'int countByUserId'), { title: 'Mapper 메서드 ↔ XML id', syntax: '메서드 이름 = XML의 <select id="countByUserId">', role: 'Service가 호출하면 연결된 SQL이 실행된다.', concepts: ['mybatis'] }),
    E(R(MAPPER, 'int insertMember'), { title: 'Mapper 메서드 ↔ XML id', syntax: '메서드 이름 = XML의 <insert id="insertMember">', role: '반환값 int는 INSERT된 행 수다.', concepts: ['mybatis'] }),
    E(R(XML, '<mapper namespace='), { title: 'namespace', syntax: 'namespace = Mapper 인터페이스의 전체 이름(FQN)', role: 'XML과 Java 인터페이스를 연결하는 열쇠다.', caution: '오타가 나면 실행 시 "Invalid bound statement" 오류가 난다.', concepts: ['mybatis'] }),
    E(R(XML, '<select id="countByUserId"', '</select>'), { title: '<select> · COUNT 조회', syntax: 'resultType="int" — 조회 결과 한 값을 int로 받는다.', role: '같은 아이디를 가진 회원 수를 센다.', concepts: ['mybatis', 'binding'] }),
    E(R(XML, 'WHERE USER_ID = #{userId}'), { title: '#{} 파라미터 바인딩', syntax: '#{userId} → PreparedStatement의 ? 자리에 값이 안전하게 들어간다.', role: '사용자 입력을 SQL에 넣는 부분이다.', caution: '${}는 문자열을 그대로 이어 붙여 SQL Injection 위험이 있다. 값에는 항상 #{}를 쓴다.', concepts: ['binding'] }),
    E(R(XML, '<insert id="insertMember"', '</insert>'), { title: '<insert> · 회원 저장', syntax: 'parameterType의 VO 필드 이름을 #{필드}로 사용한다.', role: 'MEMBER 테이블에 회원 한 건을 저장한다.', concepts: ['mybatis', 'binding'] }),
    // 기타
    E(R(SEC, '@Configuration'), { title: '@Configuration', syntax: 'Bean 설정 클래스임을 표시한다.', role: '라이브러리 객체처럼 직접 애너테이션을 붙일 수 없는 클래스를 Bean으로 등록할 때 사용한다.', concepts: ['ioc'] }),
    E(R(SEC, '@Bean', 'return new BCryptPasswordEncoder();'), { title: '@Bean 메서드', syntax: '@Bean이 붙은 메서드의 반환 객체를 컨테이너가 Bean으로 관리한다.', role: 'PasswordEncoder 타입 Bean을 등록한다. MemberServiceImpl 생성자에 주입된다.', reason: '구현체(BCrypt)를 설정에서 한 번만 정하면, 사용하는 쪽은 인터페이스만 안다.', concepts: ['ioc', 'di', 'encrypt'] }),
    E(R(EXC, 'public class DuplicateMemberException extends RuntimeException'), { title: '사용자 정의 예외 (extends RuntimeException)', syntax: 'class 이름 extends RuntimeException', role: '"아이디 중복"이라는 업무 규칙 위반을 타입으로 표현한다.', reason: 'catch에서 업무 예외만 골라 처리할 수 있고, @Transactional 롤백 대상이 된다.', concepts: ['exception', 'transaction'] }),
    E(R(VO, 'public class MemberVO'), { title: 'VO (Value Object)', syntax: '필드 + getter/setter', role: '화면 → Controller → Service → Mapper로 회원 데이터를 실어 나르는 객체다.', caution: '필드 이름이 JSON 키, #{필드} 이름과 일치해야 자동 매핑된다.', concepts: ['json', 'binding'] }),
    E(R(SQL, 'CREATE TABLE MEMBER', ');'), { title: 'CREATE TABLE', syntax: '테이블과 컬럼, 제약조건을 정의한다.', role: '회원 정보가 최종적으로 저장되는 곳이다.', concepts: ['mybatis'] }),
    E(R(SQL, 'USER_ID    VARCHAR(50)  PRIMARY KEY'), { title: 'PRIMARY KEY', syntax: '중복과 NULL을 허용하지 않는 식별 컬럼', role: 'DB 수준에서도 "아이디 중복 불가" 업무 규칙을 보장한다.', reason: '애플리케이션 검사(isDuplicateId)와 DB 제약을 함께 두면 동시 가입 상황에서도 안전하다.', concepts: ['validation'] }),
    E(R(APP, '@SpringBootApplication'), { title: '@SpringBootApplication', syntax: '자동 설정 + 컴포넌트 스캔 + 설정 클래스', role: '이 패키지 하위의 @Controller, @Service 등을 찾아 IoC 컨테이너에 등록하는 출발점이다.', concepts: ['ioc'] }),
    E(R(APP, '@MapperScan'), { title: '@MapperScan', syntax: '지정 패키지의 Mapper 인터페이스를 찾아 Bean으로 등록한다.', role: 'MemberMapper 프록시 Bean이 만들어지는 근거다.', concepts: ['mybatis', 'ioc'] }),
  ]

  // ---- 실행 시나리오 (모의 실행) ----
  const step = (r: CodeRange, s: Omit<ExecStep, 'file' | 'line'>): ExecStep => ({ file: r.file, line: r.start, ...s })
  const ST = {
    view: 'join.jsp › join()',
    ctrl: 'MemberController.join()',
    impl: 'MemberServiceImpl.join()',
    dup: 'MemberServiceImpl.isDuplicateId()',
    cnt: 'MemberMapper.countByUserId() [MyBatis]',
    ins: 'MemberMapper.insertMember() [MyBatis]',
  }
  const common = (userId: string, count: number): ExecStep[] => [
    step(R(JSP, 'function join()'), { nodeId: 'b1', symbolId: `${JSP}#join`, stack: [ST.view], vars: { userId, password: '••••••', userName: '홍길동', email: 'hong@test.com' }, note: '사용자가 [가입하기]를 클릭하여 join() 함수가 실행된다.' }),
    step(R(JSP, "fetch(ctx + '/member/join'"), { nodeId: 'b1', symbolId: `${JSP}#join`, stack: [ST.view], vars: { method: 'POST', url: '/member/join', body: `{"userId":"${userId}", ...}` }, note: 'AJAX(fetch)로 JSON 본문을 담아 POST 요청을 보낸다.' }),
    step(R(CTRL, 'public Map<String, Object> join('), { nodeId: 'b1', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { member: `MemberVO{userId=${userId}}` }, note: 'DispatcherServlet이 URL과 HTTP 메서드로 Controller 메서드를 찾고, @RequestBody가 JSON을 MemberVO로 변환한다.' }),
    step(R(CTRL, 'if (member.getUserId() == null'), { nodeId: 'b2', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { 'member.getUserId()': `"${userId}"` }, cond: { expr: `"${userId}" == null || isBlank()`, result: false }, note: '아이디가 입력되어 있으므로 검증을 통과한다.' }),
    step(R(CTRL, 'memberService.join(member);'), { symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { memberService: 'MemberServiceImpl@1a2b (주입된 Bean)' }, note: 'Service를 호출한다. 변수 타입은 인터페이스지만 실제 객체는 컨테이너가 주입한 MemberServiceImpl이다.' }),
    step(R(IMPL, 'public void join(MemberVO member)'), { symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { member: `MemberVO{userId=${userId}}`, transaction: 'BEGIN' }, note: '@Transactional 프록시가 트랜잭션을 시작한 뒤 메서드를 실행한다.' }),
    step(R(IMPL, 'if (isDuplicateId('), { nodeId: 'b5', symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { userId }, note: '조건식을 계산하기 위해 먼저 isDuplicateId()를 호출한다.' }),
    step(R(IMPL, 'return memberMapper.countByUserId'), { nodeId: 'b4', symbolId: 'MemberServiceImpl.isDuplicateId', stack: [ST.view, ST.ctrl, ST.impl, ST.dup], vars: { userId }, note: 'Mapper 인터페이스 메서드를 호출한다.' }),
    step(R(XML, 'SELECT COUNT(*)'), { nodeId: 'b4', symbolId: 'sql:MemberMapper.countByUserId', stack: [ST.view, ST.ctrl, ST.impl, ST.dup, ST.cnt], vars: { '#{userId}': `'${userId}'`, 'SQL 결과 COUNT(*)': String(count) }, note: 'MyBatis가 namespace + id로 SQL을 찾아 PreparedStatement로 실행한다.' }),
    step(R(IMPL, 'return memberMapper.countByUserId'), { nodeId: 'b4', symbolId: 'MemberServiceImpl.isDuplicateId', stack: [ST.view, ST.ctrl, ST.impl, ST.dup], vars: { count: String(count), '반환값': String(count > 0) }, cond: { expr: `${count} > 0`, result: count > 0 }, note: `조회 결과 ${count}건 → ${count > 0 ? '중복' : '사용 가능'}` }),
    step(R(IMPL, 'if (isDuplicateId('), { nodeId: 'b5', symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { 'isDuplicateId()': String(count > 0) }, cond: { expr: `isDuplicateId("${userId}")`, result: count > 0 }, note: count > 0 ? '이미 사용 중인 아이디이므로 블록 안으로 들어간다.' : '사용 가능한 아이디이므로 다음 업무 규칙으로 진행한다.' }),
  ]
  const ok: ExecScenario = {
    id: 'ok', name: '정상 가입', description: '새 아이디(newuser)로 가입 → 저장 성공',
    steps: [
      ...common('newuser', 0),
      step(R(IMPL, 'String encodedPassword'), { nodeId: 'b7', symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { 'member.getPassword()': '"pass1234"', encodedPassword: '"$2a$10$Xk3...9fQ"' }, note: '주입받은 PasswordEncoder(BCrypt)로 비밀번호를 해시한다.' }),
      step(R(IMPL, 'member.setPassword(encodedPassword);'), { nodeId: 'b7', symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { 'member.password': '"$2a$10$Xk3...9fQ"' }, note: 'VO의 비밀번호를 암호화된 값으로 바꾼다.' }),
      step(R(IMPL, 'memberMapper.insertMember(member);'), { nodeId: 'b8', symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { member: 'MemberVO{userId=newuser, password=$2a$10$...}' }, note: '회원 저장 Mapper를 호출한다.' }),
      step(R(XML, 'INSERT INTO MEMBER'), { nodeId: 'b8', symbolId: 'sql:MemberMapper.insertMember', stack: [ST.view, ST.ctrl, ST.impl, ST.ins], vars: { '#{userId}': "'newuser'", '반영 행 수': '1' }, note: 'INSERT SQL이 실행되어 1행이 저장된다.' }),
      step(R(CTRL, 'result.put("success", true);'), { nodeId: 'b9', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { transaction: 'COMMIT', success: 'true' }, note: 'Service가 정상 종료되어 트랜잭션이 커밋되고 Controller로 돌아온다.' }),
      step(R(CTRL, 'return result;', undefined, '} catch (DuplicateMemberException e)'), { nodeId: 'b9', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { result: '{success=true, message=회원가입이 완료되었습니다.}' }, note: 'Map이 JSON으로 변환되어 응답된다.' }),
      step(R(JSP, 'alert(data.message);'), { nodeId: 'b9', symbolId: `${JSP}#join`, stack: [ST.view], vars: { 'data.success': 'true', 'data.message': '"회원가입이 완료되었습니다."' }, note: '화면이 응답을 받아 안내하고 메인으로 이동한다.' }),
    ],
  }
  const dup: ExecScenario = {
    id: 'dup', name: '중복 아이디', description: '이미 있는 아이디(hong)로 가입 → 예외 · 롤백 · 실패 응답',
    steps: [
      ...common('hong', 1),
      step(R(IMPL, 'throw new DuplicateMemberException'), { nodeId: 'b6', symbolId: 'MemberServiceImpl.join', stack: [ST.view, ST.ctrl, ST.impl], vars: { exception: 'DuplicateMemberException("이미 사용 중인 아이디입니다.")', transaction: 'ROLLBACK' }, note: '업무 예외를 던진다. RuntimeException이므로 @Transactional이 롤백한다.' }),
      step(R(CTRL, '} catch (DuplicateMemberException e)'), { nodeId: 'b6', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { 'e.getMessage()': '"이미 사용 중인 아이디입니다."' }, note: '호출 스택을 거슬러 올라온 예외를 Controller의 catch가 받는다.' }),
      step(R(CTRL, 'result.put("message", e.getMessage());'), { nodeId: 'b6', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { success: 'false', message: '"이미 사용 중인 아이디입니다."' }, note: '실패 응답을 만든다.' }),
      step(R(CTRL, 'return result;', undefined, '} catch (DuplicateMemberException e)'), { nodeId: 'b9', symbolId: 'MemberController.join', stack: [ST.view, ST.ctrl], vars: { result: '{success=false, message=이미 사용 중인 아이디입니다.}' }, note: 'JSON으로 응답한다.' }),
      step(R(JSP, 'alert(data.message);'), { nodeId: 'b9', symbolId: `${JSP}#join`, stack: [ST.view], vars: { 'data.success': 'false' }, note: '화면에 실패 메시지를 보여주고 페이지를 유지한다.' }),
    ],
  }
  p.scenarios['MemberController.join'] = [ok, dup]

  // 아이디 중복 확인 시나리오
  const ck = 'join.jsp › checkId()'
  p.scenarios['MemberController.checkId'] = [{
    id: 'check', name: '중복 확인', description: '아이디 hong 중복 확인 요청',
    steps: [
      step(R(JSP, 'function checkId()'), { symbolId: `${JSP}#checkId`, nodeId: 'n1', stack: [ck], vars: { userId: '"hong"' }, note: '[중복 확인] 버튼 클릭' }),
      step(R(JSP, "fetch(ctx + '/member/check-id"), { symbolId: `${JSP}#checkId`, nodeId: 'n1', stack: [ck], vars: { url: '/member/check-id?userId=hong' }, note: 'GET 요청을 보낸다.' }),
      step(R(CTRL, 'public Map<String, Object> checkId('), { symbolId: 'MemberController.checkId', nodeId: 'n1', stack: [ck, 'MemberController.checkId()'], vars: { userId: '"hong"' }, note: '@RequestParam이 쿼리스트링 값을 매개변수로 넣는다.' }),
      step(R(CTRL, 'result.put("duplicate", memberService.isDuplicateId(userId));'), { symbolId: 'MemberController.checkId', stack: [ck, 'MemberController.checkId()'], vars: {}, note: 'Service의 중복 확인 메서드를 호출한다.' }),
      step(R(IMPL, 'return memberMapper.countByUserId'), { symbolId: 'MemberServiceImpl.isDuplicateId', nodeId: 'n2', stack: [ck, 'MemberController.checkId()', ST.dup], vars: { userId: '"hong"' }, note: 'Mapper 호출' }),
      step(R(XML, 'SELECT COUNT(*)'), { symbolId: 'sql:MemberMapper.countByUserId', nodeId: 'n2', stack: [ck, 'MemberController.checkId()', ST.dup, ST.cnt], vars: { 'COUNT(*)': '1' }, note: 'SQL 실행 결과 1건' }),
      step(R(CTRL, 'return result;'), { symbolId: 'MemberController.checkId', nodeId: 'n3', stack: [ck, 'MemberController.checkId()'], vars: { result: '{duplicate=true}' }, note: 'JSON 응답' }),
      step(R(JSP, 'alert(data.duplicate'), { symbolId: `${JSP}#checkId`, stack: [ck], vars: { 'data.duplicate': 'true' }, note: '"이미 사용 중인 아이디입니다." 안내' }),
    ],
  }]

  return p
}

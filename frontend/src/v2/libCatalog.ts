// 문법 학습 ③: 파일이 쓰는 외부 라이브러리 · API
// 1) import(Java import · JS import/require · Python import/from)로 어떤 라이브러리의 무엇을 쓰는지 찾는다 (프로젝트 안의 코드는 제외)
// 2) 자주 쓰는 라이브러리는 설명 사전(LIBS)으로 설명한다. 사전에 없는 것은 "어디서 온 무엇인지" + 문서 링크만 보여준다.
// ※ 사전 설명은 일반적인 지식으로 작성한 학습용 설명이다. 버전별 차이는 다루지 않는다.
import { mask } from './analyzer.ts'
import type { SyntaxDoc } from './syntaxCatalog.ts'
import type { Project, SourceFile } from './types.ts'
import { PY_LIBS, PY_PKG_NAME, PY_STDLIB, pyImports } from './libCatalogPy.ts'

export const LIB_GROUP = '라이브러리 · API'

export interface LibEntry {
  id: string
  name: string
  lib: string
  /** Java: 이 FQN을 import하면 해당 (끝이 .*면 패키지 전체) */
  java?: string[]
  /** Java: import 없이 쓰는 java.lang 이름 */
  javaGlobal?: string[]
  /** JS: 모듈 이름 (정확히 같거나, 정규식) */
  js?: string | RegExp
  /** JS: 그 모듈에서 가져오는 이름 중 이 항목에 해당하는 것 (없으면 모듈 전체) */
  jsNames?: string[]
  /** JS: import 없이 쓰는 전역 이름 */
  jsGlobal?: string[]
  /** Python: 모듈 이름 (정확히 같거나, 정규식) */
  py?: string | RegExp
  /** Python: from 모듈 import 이름 중 이 항목에 해당하는 것 (없으면 모듈 전체) */
  pyNames?: string[]
  desc: string
  role: string
  caution?: string
  methods?: Record<string, string>
  docs: string
}

const JDK = 'https://docs.oracle.com/en/java/javase/17/docs/api/'
const SPRING = 'https://docs.spring.io/spring-framework/docs/current/javadoc-api/'
const MDN = 'https://developer.mozilla.org/ko/docs/Web/JavaScript/Reference/Global_Objects/'

export const LIBS: LibEntry[] = [
  // ---------------- Java 표준 ----------------
  { id: 'j-paths', name: 'Paths · Path', lib: 'Java 표준 (java.nio.file)', java: ['java.nio.file.Paths', 'java.nio.file.Path'],
    desc: '파일 · 폴더의 경로를 나타내는 객체(Path)와, 문자열로 경로를 만드는 도구(Paths)다. Paths.get("a", "b")는 운영체제에 맞는 구분자(/ 또는 \\)로 경로를 만든다.',
    role: '업로드 파일 저장 위치, 설정 파일 위치처럼 서버의 파일 경로를 다룰 때 쓴다. Files와 함께 실제 읽기 · 쓰기를 한다.',
    caution: '사용자가 보낸 파일 이름을 그대로 경로에 붙이면 "../" 로 다른 폴더에 접근하는 경로 조작 공격이 가능하다. normalize()로 정리하고 허용한 폴더 안인지 확인한다. Java 11부터는 Path.of(...)도 같은 일을 한다.',
    methods: { get: '문자열 조각들로 Path를 만든다', of: '문자열 조각들로 Path를 만든다 (Java 11+)', resolve: '하위 경로를 이어 붙인다', normalize: '. 과 .. 을 정리한 경로를 돌려준다', toAbsolutePath: '절대 경로로 바꾼다', getFileName: '마지막 이름(파일명)을 꺼낸다', getParent: '상위 폴더 경로를 돌려준다', toFile: '옛 방식 File 객체로 바꾼다' },
    docs: JDK + 'java.base/java/nio/file/Paths.html' },
  { id: 'j-files', name: 'Files', lib: 'Java 표준 (java.nio.file)', java: ['java.nio.file.Files'],
    desc: 'Path가 가리키는 파일 · 폴더를 실제로 읽고 · 쓰고 · 복사 · 삭제하는 정적 메서드 모음이다.',
    role: '업로드한 파일 저장, 템플릿 · 설정 파일 읽기, 임시 파일 만들기에 쓴다.',
    caution: '파일 입출력은 IOException을 던진다. 큰 파일은 readAllBytes 대신 스트림(newInputStream)으로 나눠 읽는다.',
    methods: { exists: '파일이 있는지 확인한다', createDirectories: '중간 폴더까지 만든다', copy: '파일 · 입력 스트림을 복사한다', delete: '파일을 지운다', deleteIfExists: '있으면 지운다', readAllBytes: '파일 전체를 바이트로 읽는다', readString: '파일 전체를 문자열로 읽는다 (Java 11+)', write: '바이트 · 문자열을 파일에 쓴다', newInputStream: '파일을 읽는 스트림을 연다', size: '파일 크기를 돌려준다' },
    docs: JDK + 'java.base/java/nio/file/Files.html' },
  { id: 'j-list', name: 'List · ArrayList', lib: 'Java 표준 (java.util)', java: ['java.util.List', 'java.util.ArrayList', 'java.util.LinkedList'],
    desc: '순서가 있고 중복을 허용하는 목록이다. List는 규약(인터페이스), ArrayList는 가장 많이 쓰는 구현이다.',
    role: '조회 결과 여러 건(회원 목록, 주문 목록)을 담아 화면 · 응답으로 넘긴다.',
    caution: 'List.of(...)로 만든 목록은 수정할 수 없다(add 시 예외). 반복 중에 remove하면 예외가 난다.',
    methods: { of: '수정할 수 없는 목록을 만든다', add: '항목을 끝에 추가한다', get: '순번(0부터)으로 항목을 꺼낸다', size: '항목 개수', isEmpty: '비어 있는지', contains: '포함 여부', remove: '항목을 지운다', stream: '스트림으로 바꿔 map · filter를 쓴다' },
    docs: JDK + 'java.base/java/util/List.html' },
  { id: 'j-map', name: 'Map · HashMap', lib: 'Java 표준 (java.util)', java: ['java.util.Map', 'java.util.HashMap', 'java.util.LinkedHashMap', 'java.util.TreeMap'],
    desc: '키(key)로 값(value)을 저장하고 찾는 자료구조다. 같은 키에 다시 put하면 값이 바뀐다.',
    role: '응답 JSON 만들기(result.put("success", true)), 코드 → 이름 매핑, 집계에 쓴다.',
    caution: '없는 키를 get하면 null이 나온다(getOrDefault로 기본값 지정). HashMap은 순서를 보장하지 않는다(순서가 필요하면 LinkedHashMap).',
    methods: { put: '키에 값을 저장한다', get: '키로 값을 꺼낸다', getOrDefault: '없으면 기본값을 돌려준다', containsKey: '키가 있는지', remove: '키를 지운다', of: '수정할 수 없는 Map을 만든다', entrySet: '(키, 값) 쌍들을 꺼낸다', keySet: '키들만 꺼낸다' },
    docs: JDK + 'java.base/java/util/Map.html' },
  { id: 'j-set', name: 'Set · HashSet', lib: 'Java 표준 (java.util)', java: ['java.util.Set', 'java.util.HashSet', 'java.util.TreeSet'],
    desc: '중복 없는 값들의 모음이다. 같은 값을 여러 번 add해도 하나만 남는다.',
    role: '중복 제거, 권한 · 태그 목록, "이미 처리했는지" 확인에 쓴다.',
    docs: JDK + 'java.base/java/util/Set.html' },
  { id: 'j-optional', name: 'Optional', lib: 'Java 표준 (java.util)', java: ['java.util.Optional'],
    desc: '값이 있을 수도, 없을 수도 있음을 나타내는 상자다. null 대신 돌려주어 "없음" 처리를 강제한다.',
    role: 'findById처럼 결과가 없을 수 있는 조회의 반환형으로 쓰고, 없으면 예외 · 기본값으로 처리한다.',
    caution: 'get()을 바로 부르면 값이 없을 때 예외가 난다. orElseThrow / orElse / map으로 꺼낸다.',
    methods: { of: '값이 반드시 있는 Optional', ofNullable: 'null일 수도 있는 값으로 만든다', empty: '빈 Optional', isPresent: '값이 있는지', orElse: '없으면 기본값', orElseThrow: '없으면 예외를 던진다', map: '값이 있으면 바꾼다', ifPresent: '값이 있으면 실행한다' },
    docs: JDK + 'java.base/java/util/Optional.html' },
  { id: 'j-stream', name: 'Stream · Collectors', lib: 'Java 표준 (java.util.stream)', java: ['java.util.stream.*'],
    desc: '컬렉션을 "걸러내고(filter) · 바꾸고(map) · 모으는(collect)" 연산을 이어서 쓰는 도구다.',
    role: '엔티티 목록 → DTO 목록 변환, 조건에 맞는 항목만 고르기, 합계 · 그룹 집계에 쓴다.',
    caution: '스트림은 한 번만 쓸 수 있다. 중간 연산(map 등)은 collect · forEach 같은 최종 연산을 불러야 실행된다.',
    methods: { toList: '결과를 List로 모은다', groupingBy: '기준별로 묶어 Map으로 모은다', joining: '문자열로 이어 붙인다', toMap: 'Map으로 모은다', toSet: 'Set으로 모은다' },
    docs: JDK + 'java.base/java/util/stream/Stream.html' },
  { id: 'j-collutil', name: 'Arrays · Collections · Objects', lib: 'Java 표준 (java.util)', java: ['java.util.Arrays', 'java.util.Collections', 'java.util.Objects'],
    desc: '배열 · 컬렉션 · 객체를 다루는 정적 도우미 메서드 모음이다.',
    role: '배열 → 목록 변환(Arrays.asList), 빈 목록(Collections.emptyList), null 검사(Objects.requireNonNull, Objects.equals)에 쓴다.',
    methods: { asList: '배열을 목록으로 본다', sort: '정렬한다', emptyList: '빈 목록', unmodifiableList: '수정할 수 없게 감싼다', equals: 'null 안전 비교', isNull: 'null인지', requireNonNull: 'null이면 예외를 던진다', hash: '해시값 계산' },
    docs: JDK + 'java.base/java/util/Objects.html' },
  { id: 'j-time', name: 'LocalDate · LocalDateTime', lib: 'Java 표준 (java.time)', java: ['java.time.*'],
    desc: '시간대 없는 날짜(LocalDate) · 날짜와 시각(LocalDateTime)을 나타낸다. 한 번 만든 값은 바뀌지 않는다(불변).',
    role: '가입일 · 주문일 · 기간 계산(plusDays, isBefore)에 쓴다.',
    caution: 'plusDays 등은 새 객체를 돌려준다(원래 값은 그대로). 서버 시간대와 사용자 시간대가 다르면 ZonedDateTime을 검토한다.',
    methods: { now: '현재 날짜 · 시각', of: '연 · 월 · 일로 만든다', parse: '문자열을 날짜로 바꾼다', plusDays: 'n일 뒤', minusDays: 'n일 전', isBefore: '이전인지', isAfter: '이후인지', format: '문자열로 바꾼다' },
    docs: JDK + 'java.base/java/time/LocalDate.html' },
  { id: 'j-bigdecimal', name: 'BigDecimal', lib: 'Java 표준 (java.math)', java: ['java.math.BigDecimal'],
    desc: '소수점 오차 없이 정확하게 계산하는 숫자 타입이다. double은 0.1 + 0.2가 정확히 0.3이 되지 않는다.',
    role: '금액 · 예산 · 수량처럼 오차가 있으면 안 되는 계산에 쓴다.',
    caution: '+ - 연산자 대신 add · subtract · multiply를 쓴다. 비교는 equals 대신 compareTo(0.0과 0.00을 다르게 보지 않도록).',
    methods: { add: '더한다', subtract: '뺀다', multiply: '곱한다', divide: '나눈다 (자릿수 · 반올림 지정 필요)', compareTo: '크기를 비교한다 (-1 · 0 · 1)', valueOf: '숫자로 만든다', ZERO: '0' },
    docs: JDK + 'java.base/java/math/BigDecimal.html' },
  { id: 'j-wrapper', name: 'Integer · Long · Math', lib: 'Java 표준 (java.lang, import 없이 사용)', javaGlobal: ['Integer', 'Long', 'Double', 'Math'],
    desc: '기본형(int · long · double)을 객체로 다루는 래퍼 클래스와, 수학 계산 도구(Math)다.',
    role: '문자열 → 숫자 변환(Integer.parseInt), 최대 · 최소 · 반올림 계산에 쓴다.',
    caution: 'Integer끼리 == 로 비교하면 값이 아니라 객체를 비교할 수 있다. equals를 쓴다. parseInt는 숫자가 아니면 NumberFormatException.',
    methods: { parseInt: '문자열을 int로', parseLong: '문자열을 long으로', valueOf: '값으로 객체를 만든다', max: '큰 값', min: '작은 값', round: '반올림', abs: '절댓값' },
    docs: JDK + 'java.base/java/lang/Integer.html' },
  // ---------------- Spring ----------------
  { id: 's-response', name: 'ResponseEntity · HttpStatus', lib: 'Spring Web', java: ['org.springframework.http.ResponseEntity', 'org.springframework.http.HttpStatus'],
    desc: 'HTTP 응답 전체(상태 코드 + 헤더 + 본문)를 직접 만드는 객체다.',
    role: '생성은 201, 없음은 404, 잘못된 요청은 400처럼 상황에 맞는 상태 코드로 응답할 때 쓴다.',
    methods: { ok: '200 OK 응답', status: '상태 코드를 지정한다', created: '201 Created 응답', badRequest: '400 응답', notFound: '404 응답', noContent: '204 응답', body: '본문을 넣는다', build: '본문 없이 만든다' },
    docs: SPRING + 'org/springframework/http/ResponseEntity.html' },
  { id: 's-web', name: '@RestController · @RequestMapping 계열', lib: 'Spring Web (org.springframework.web.bind.annotation)', java: ['org.springframework.web.bind.annotation.*'],
    desc: 'URL 요청을 메서드에 연결하고(@GetMapping · @PostMapping), 요청 값을 매개변수로 받는(@RequestBody · @PathVariable · @RequestParam) 애너테이션 모음이다.',
    role: 'Controller 계층에서 "어떤 주소 · 방식의 요청을 어떤 메서드가 처리하는지"를 선언한다.',
    docs: SPRING + 'org/springframework/web/bind/annotation/package-summary.html' },
  { id: 's-stereo', name: '@Service · @Component · @Autowired', lib: 'Spring Core', java: ['org.springframework.stereotype.*', 'org.springframework.beans.factory.annotation.*', 'org.springframework.context.annotation.*'],
    desc: '클래스를 스프링이 관리하는 객체(Bean)로 등록하고(@Service · @Component · @Configuration · @Bean), 필요한 Bean을 주입받는(@Autowired) 애너테이션이다.',
    role: '계층(Controller → Service → Mapper)을 직접 new 하지 않고 스프링이 만들어 연결하게 한다 (IoC · DI).',
    docs: SPRING + 'org/springframework/stereotype/package-summary.html' },
  { id: 's-tx', name: '@Transactional', lib: 'Spring 트랜잭션', java: ['org.springframework.transaction.annotation.Transactional'],
    desc: '메서드 안의 DB 작업을 하나의 트랜잭션으로 묶는다. 중간에 RuntimeException이 나면 모두 되돌린다(롤백).',
    role: '회원 저장 + 포인트 적립처럼 "모두 성공하거나 모두 실패해야 하는" 업무에 쓴다.',
    caution: '같은 클래스 안에서 this로 부르면 트랜잭션이 적용되지 않는다. checked 예외는 기본적으로 롤백하지 않는다.',
    docs: SPRING + 'org/springframework/transaction/annotation/Transactional.html' },
  { id: 's-password', name: 'PasswordEncoder · BCrypt', lib: 'Spring Security', java: ['org.springframework.security.crypto.*'],
    desc: '비밀번호를 되돌릴 수 없게 암호화(해시)하고, 입력값이 맞는지 비교하는 도구다.',
    role: '회원가입 때 encode로 저장하고, 로그인 때 matches로 확인한다.',
    caution: '같은 비밀번호도 encode할 때마다 결과가 다르다(솔트). 그래서 비교는 반드시 matches로 한다.',
    methods: { encode: '비밀번호를 해시한다', matches: '입력값과 저장된 해시가 맞는지 확인한다' },
    docs: 'https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html' },
  { id: 's-multipart', name: 'MultipartFile', lib: 'Spring Web', java: ['org.springframework.web.multipart.MultipartFile'],
    desc: '폼으로 업로드된 파일을 받는 객체다.',
    role: '첨부파일 · 이미지 업로드를 받아 Paths · Files로 저장한다.',
    caution: '원래 파일 이름(getOriginalFilename)을 그대로 저장 경로에 쓰지 않는다. 크기 · 확장자를 검사한다.',
    methods: { getOriginalFilename: '사용자 PC의 원래 파일 이름', getSize: '크기(바이트)', transferTo: '지정한 위치에 저장한다', getInputStream: '내용을 읽는 스트림', isEmpty: '빈 파일인지' },
    docs: SPRING + 'org/springframework/web/multipart/MultipartFile.html' },
  { id: 's-page', name: 'Pageable · Page', lib: 'Spring Data', java: ['org.springframework.data.domain.*'],
    desc: '목록을 페이지 단위로 나눠 조회하기 위한 요청(Pageable: 몇 번째 페이지, 몇 개씩)과 결과(Page: 내용 + 전체 개수)다.',
    role: '게시판 · 주문 목록처럼 많은 데이터를 나눠 보여줄 때 쓴다.',
    docs: 'https://docs.spring.io/spring-data/commons/docs/current/api/org/springframework/data/domain/Pageable.html' },
  { id: 's-jpa', name: 'JpaRepository', lib: 'Spring Data JPA', java: ['org.springframework.data.jpa.repository.*'],
    desc: '인터페이스만 선언하면 저장 · 조회 · 삭제 메서드를 스프링이 자동으로 만들어 주는 저장소다. findByEmail처럼 이름으로 쿼리도 만든다.',
    role: 'Service가 SQL 없이 엔티티를 저장(save) · 조회(findById)한다.',
    methods: { save: '저장 · 수정', findById: 'id로 조회 (Optional)', findAll: '전체 조회', deleteById: 'id로 삭제', existsById: '있는지 확인', count: '개수' },
    docs: 'https://docs.spring.io/spring-data/jpa/reference/repositories/core-concepts.html' },
  { id: 'j-jpa-anno', name: '@Entity · @Id · @Column', lib: 'JPA (jakarta.persistence / javax.persistence)', java: ['jakarta.persistence.*', 'javax.persistence.*'],
    desc: '자바 클래스를 DB 테이블과 연결하는(매핑) 애너테이션이다.',
    role: '@Entity 클래스 하나가 테이블 하나, 필드가 컬럼이 된다.',
    docs: 'https://jakarta.ee/specifications/persistence/' },
  { id: 'j-validation', name: '@Valid · @NotBlank 등 검증', lib: 'Bean Validation (jakarta.validation / javax.validation)', java: ['jakarta.validation.*', 'javax.validation.*'],
    desc: '요청 값의 규칙(@NotBlank: 비어 있으면 안 됨, @Email, @Size 등)을 필드에 선언하고, @Valid로 검사를 실행한다.',
    role: 'Controller에 들어오는 요청을 Service 전에 걸러 400 오류로 돌려준다.',
    docs: 'https://jakarta.ee/specifications/bean-validation/' },
  { id: 'j-mybatis', name: '@Mapper · @Param', lib: 'MyBatis', java: ['org.apache.ibatis.annotations.*'],
    desc: 'MyBatis가 구현 객체를 만들어 주는 Mapper 인터페이스(@Mapper)와, SQL에 넘길 매개변수 이름(@Param)이다.',
    role: '인터페이스 메서드 ↔ XML의 같은 id SQL이 연결된다.',
    docs: 'https://mybatis.org/mybatis-3/java-api.html' },
  { id: 'j-lombok', name: 'Lombok (@Getter · @Setter · @RequiredArgsConstructor …)', lib: 'Lombok', java: ['lombok.*'],
    desc: '컴파일할 때 getter · setter · 생성자 · toString 같은 반복 코드를 자동으로 만들어 주는 애너테이션이다.',
    role: '@RequiredArgsConstructor + private final 필드로 생성자 주입을 짧게 쓴다.',
    caution: '@Data는 setter · equals까지 모두 만들므로 엔티티에는 신중히 쓴다.',
    docs: 'https://projectlombok.org/features/' },
  { id: 'j-slf4j', name: 'Logger (SLF4J)', lib: 'SLF4J', java: ['org.slf4j.*'],
    desc: '로그를 남기는 도구다. 레벨(debug · info · warn · error)에 따라 기록 여부를 설정으로 바꾼다.',
    role: '오류 원인 추적, 주요 업무 이력 기록에 쓴다 (System.out 대신).',
    methods: { getLogger: '이 클래스용 로거를 얻는다', info: '일반 정보 로그', warn: '경고 로그', error: '오류 로그', debug: '개발용 상세 로그' },
    docs: 'https://www.slf4j.org/manual.html' },
  { id: 'j-jackson', name: 'ObjectMapper (Jackson)', lib: 'Jackson', java: ['com.fasterxml.jackson.*'],
    desc: '자바 객체 ↔ JSON 문자열을 서로 바꾸는 도구다. 스프링이 요청 · 응답 JSON 변환에 기본으로 쓴다.',
    role: '외부 API 응답(JSON) 읽기, 객체를 JSON으로 저장하기에 쓴다.',
    methods: { readValue: 'JSON → 객체', writeValueAsString: '객체 → JSON 문자열' },
    docs: 'https://github.com/FasterXML/jackson-databind' },
  // ---------------- JavaScript · 브라우저 · Node ----------------
  { id: 'js-fetch', name: 'fetch', lib: '브라우저 기본 (import 없이 사용)', jsGlobal: ['fetch'],
    desc: '서버에 HTTP 요청을 보내고 Promise로 응답을 받는 브라우저 기본 함수다.',
    role: '화면에서 API 서버로 조회 · 저장 요청을 보낸다.',
    caution: '404 · 500이어도 오류로 처리되지 않는다(response.ok로 확인). 응답 본문은 res.json()으로 한 번 더 기다려 꺼낸다.',
    docs: 'https://developer.mozilla.org/ko/docs/Web/API/Fetch_API' },
  { id: 'js-promise', name: 'Promise', lib: 'JavaScript 기본', jsGlobal: ['Promise'],
    desc: '나중에 끝나는 작업(서버 요청 등)의 결과를 담는 객체다. then · catch 또는 await로 결과를 받는다.',
    role: '여러 요청을 동시에 보내고 모두 기다릴 때(Promise.all) 쓴다.',
    methods: { all: '모두 끝날 때까지 기다린다 (하나라도 실패하면 실패)', allSettled: '성공 · 실패와 상관없이 모두 기다린다', resolve: '바로 성공한 Promise', reject: '바로 실패한 Promise', race: '가장 먼저 끝난 것' },
    docs: MDN + 'Promise' },
  { id: 'js-json', name: 'JSON', lib: 'JavaScript 기본', jsGlobal: ['JSON'],
    desc: '객체 ↔ JSON 문자열을 바꾸는 도구다.',
    role: '요청 본문 만들기(JSON.stringify), 저장된 문자열 읽기(JSON.parse)에 쓴다.',
    caution: 'JSON.parse는 형식이 틀리면 예외를 던진다.',
    methods: { stringify: '객체 → 문자열', parse: '문자열 → 객체' },
    docs: MDN + 'JSON' },
  { id: 'js-storage', name: 'localStorage · sessionStorage', lib: '브라우저 기본', jsGlobal: ['localStorage', 'sessionStorage'],
    desc: '브라우저에 문자열을 키-값으로 저장한다. localStorage는 창을 닫아도 남고, sessionStorage는 탭을 닫으면 사라진다.',
    role: '로그인 토큰 · 화면 설정 같은 작은 값을 기억한다.',
    caution: '같은 사이트의 스크립트는 모두 읽을 수 있으므로 민감한 정보는 넣지 않는다.',
    methods: { getItem: '값 읽기', setItem: '값 저장', removeItem: '값 지우기' },
    docs: 'https://developer.mozilla.org/ko/docs/Web/API/Window/localStorage' },
  { id: 'js-axios', name: 'axios', lib: 'axios', js: 'axios',
    desc: '서버에 HTTP 요청을 보내는 라이브러리다. 응답 JSON을 자동으로 객체로 바꾸고, 4xx · 5xx를 오류로 처리한다.',
    role: 'API Client 계층에서 서버 주소(baseURL) · 공통 헤더를 정해 두고 요청한다.',
    caution: '응답 본문은 res.data에 있다.',
    methods: { create: '공통 설정을 가진 인스턴스를 만든다', get: 'GET 요청 (조회)', post: 'POST 요청 (생성)', put: 'PUT 요청 (수정)', delete: 'DELETE 요청 (삭제)', patch: 'PATCH 요청 (일부 수정)' },
    docs: 'https://axios-http.com/kr/docs/intro' },
  { id: 'js-react-state', name: 'useState', lib: 'React', js: 'react', jsNames: ['useState', 'useReducer'],
    desc: '컴포넌트가 기억하는 값(상태)과 그 값을 바꾸는 함수를 만든다. 값을 바꾸면 화면이 다시 그려진다.',
    role: '입력값 · 조회 결과 · 로딩 여부를 화면에 반영한다.',
    caution: '상태 객체를 직접 고치지 말고 새 객체로 바꿔 넣는다(setForm({ ...form, email })).',
    docs: 'https://ko.react.dev/reference/react/useState' },
  { id: 'js-react-effect', name: 'useEffect', lib: 'React', js: 'react', jsNames: ['useEffect', 'useLayoutEffect'],
    desc: '화면이 그려진 뒤 실행할 일(서버 조회, 이벤트 등록)을 등록한다. 의존성 배열의 값이 바뀔 때만 다시 실행된다.',
    role: '화면이 열릴 때 목록을 불러오는 데 쓴다.',
    caution: '의존성 배열을 빠뜨리면 매번 실행된다. 정리(clean-up) 함수로 등록한 것을 해제한다.',
    docs: 'https://ko.react.dev/reference/react/useEffect' },
  { id: 'js-react-memo', name: 'useMemo · useCallback · useRef', lib: 'React', js: 'react', jsNames: ['useMemo', 'useCallback', 'useRef', 'useContext'],
    desc: '계산 결과를 기억(useMemo)하거나, 함수를 기억(useCallback)하거나, 다시 그려도 유지되는 값 · 화면 요소 참조(useRef)를 만든다.',
    role: '무거운 계산을 줄이고, 입력창 포커스 같은 화면 요소를 직접 다룰 때 쓴다.',
    docs: 'https://ko.react.dev/reference/react/hooks' },
  { id: 'js-router', name: 'React Router', lib: 'react-router-dom', js: /^react-router(-dom)?$/,
    desc: '주소(URL)에 따라 다른 화면 컴포넌트를 보여주고(Routes · Route), 화면을 이동시키는(useNavigate · Link) 라이브러리다.',
    role: '가입 완료 후 목록 화면으로 이동하는 것처럼 화면 전환을 처리한다.',
    methods: { useNavigate: '코드에서 화면을 이동하는 함수를 얻는다', useParams: '주소의 :id 같은 값을 꺼낸다', Link: '눌러서 이동하는 링크', Routes: '주소별 화면 목록', Route: '주소 하나와 화면 하나' },
    docs: 'https://reactrouter.com/' },
  { id: 'js-express', name: 'Express', lib: 'express', js: 'express',
    desc: 'Node.js 웹 서버 프레임워크다. 주소 · 방식별로 처리 함수(라우트)와 미들웨어를 연결한다.',
    role: 'Controller 계층: 요청(req)을 받아 서비스를 부르고 응답(res)을 보낸다.',
    caution: '비동기 함수의 오류는 next(err)로 넘겨야 에러 처리 미들웨어가 받는다.',
    methods: { Router: '라우트를 묶는 라우터를 만든다', json: 'JSON 본문을 읽는 미들웨어', get: 'GET 라우트', post: 'POST 라우트', use: '미들웨어 · 하위 라우터 연결', listen: '서버를 시작한다' },
    docs: 'https://expressjs.com/ko/4x/api.html' },
  { id: 'js-prisma', name: 'Prisma Client', lib: 'Prisma (@prisma/client)', js: '@prisma/client',
    desc: '스키마(schema.prisma)로부터 만들어진 DB 접근 객체다. prisma.user.findMany()처럼 SQL 없이 조회 · 저장한다.',
    role: 'Repository 계층에서 DB 테이블을 다룬다.',
    methods: { findMany: '여러 건 조회', findUnique: '고유 값으로 한 건 조회', create: '저장', update: '수정', delete: '삭제', count: '개수' },
    docs: 'https://www.prisma.io/docs/orm/prisma-client' },
  { id: 'js-bcrypt', name: 'bcrypt', lib: 'bcrypt / bcryptjs', js: /^bcrypt(js)?$/,
    desc: '비밀번호를 되돌릴 수 없게 해시하고, 입력값과 비교하는 라이브러리다.',
    role: '가입 때 hash로 저장하고, 로그인 때 compare로 확인한다.',
    methods: { hash: '비밀번호를 해시한다', compare: '입력값과 해시가 맞는지 확인한다' },
    docs: 'https://www.npmjs.com/package/bcrypt' },
  { id: 'js-jwt', name: 'jsonwebtoken (JWT)', lib: 'jsonwebtoken', js: 'jsonwebtoken',
    desc: '로그인 정보를 서명된 토큰(JWT)으로 만들고(sign), 위조 여부를 검사한다(verify).',
    role: '로그인 후 토큰을 발급하고, 요청마다 토큰으로 사용자를 확인한다.',
    caution: '토큰 안의 내용은 누구나 읽을 수 있다(암호화가 아님). 비밀번호 같은 정보는 넣지 않는다.',
    methods: { sign: '토큰을 만든다', verify: '토큰을 검사해 내용을 꺼낸다', decode: '검사 없이 내용만 읽는다' },
    docs: 'https://www.npmjs.com/package/jsonwebtoken' },
  { id: 'js-zustand', name: 'zustand', lib: 'zustand', js: 'zustand',
    desc: '여러 컴포넌트가 함께 쓰는 상태 저장소를 만드는 라이브러리다.',
    role: '로그인 사용자 · 선택한 항목처럼 화면 여러 곳이 공유하는 값을 둔다.',
    docs: 'https://zustand.docs.pmnd.rs/' },
  { id: 'js-node-fs', name: 'fs · path (Node 파일)', lib: 'Node.js 기본', js: /^(node:)?(fs|fs\/promises|path)$/,
    desc: '서버에서 파일을 읽고 쓰는(fs) 기능과, 운영체제에 맞게 경로를 만드는(path) 기능이다.',
    role: '업로드 파일 저장, 설정 파일 읽기에 쓴다. Java의 Files · Paths와 같은 역할이다.',
    caution: '사용자 입력을 경로에 그대로 붙이지 않는다(path.resolve 후 허용 폴더 안인지 확인).',
    methods: { readFile: '파일 읽기', writeFile: '파일 쓰기', join: '경로 조각을 이어 붙인다', resolve: '절대 경로로 만든다', basename: '파일 이름만 꺼낸다' },
    docs: 'https://nodejs.org/api/path.html' },
]

// ---------------------------------------------------------------------------
// import 읽기
// ---------------------------------------------------------------------------
interface JavaImport { fqn: string; simple: string; line: number; wildcard: boolean; isStatic: boolean }
interface JsImport { module: string; locals: { local: string; imported: string }[]; line: number }

function javaImports(lines: string[]): JavaImport[] {
  const out: JavaImport[] = []
  lines.forEach((l, i) => {
    const m = l.match(/^\s*import\s+(static\s+)?([\w.]+)(\.\*)?\s*;/)
    if (!m) return
    const fqn = m[2]
    out.push({ fqn, simple: m[3] ? '' : fqn.split('.').pop()!, line: i + 1, wildcard: !!m[3], isStatic: !!m[1] })
  })
  return out
}

function jsImports(text: string, lineOf: (pos: number) => number): JsImport[] {
  const out: JsImport[] = []
  const re = /\bimport\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]|\bimport\s+['"]([^'"]+)['"]|\b(?:const|let|var)\s+([\w${}\s,:]+?)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const line = lineOf(m.index)
    if (m[4]) { out.push({ module: m[4], locals: [], line }); continue }
    const clause = (m[2] ?? m[5] ?? '').trim()
    const module = m[3] ?? m[6]
    const locals: { local: string; imported: string }[] = []
    const named = clause.match(/\{([\s\S]*?)\}/)
    if (named) {
      named[1].split(',').map((x) => x.trim()).filter(Boolean).forEach((part) => {
        const p = part.replace(/^type\s+/, '').split(/\s+as\s+|\s*:\s*/)
        locals.push({ imported: p[0].trim(), local: (p[1] ?? p[0]).trim() })
      })
    }
    const rest = clause.replace(/\{[\s\S]*?\}/, '').replace(/,/g, ' ').trim()
    const ns = rest.match(/\*\s+as\s+([\w$]+)/)
    if (ns) locals.push({ imported: '*', local: ns[1] })
    else if (rest && /^[\w$]+$/.test(rest)) locals.push({ imported: 'default', local: rest })
    out.push({ module, locals, line })
  }
  return out
}

const isInternalJs = (mod: string) => /^(\.|\/|@\/|~\/|src\/|#)/.test(mod)
const pkgOf = (mod: string) => (mod.startsWith('@') ? mod.split('/').slice(0, 2).join('/') : mod.split('/')[0])

/** 프로젝트 안의 Java 패키지 (package 선언) — 이 패키지들의 import는 외부 라이브러리가 아니다 */
const projPkgCache = new WeakMap<Project, string[]>()
function projectPackages(p: Project): string[] {
  let v = projPkgCache.get(p)
  if (!v) {
    const set = new Set<string>()
    for (const f of p.files) {
      if (f.language !== 'java') continue
      const m = f.content.match(/^\s*package\s+([\w.]+)\s*;/m)
      if (m) set.add(m[1])
    }
    // 공통 뿌리 (예: com.erp.backend)도 내부로 본다
    const list = [...set]
    if (list.length) {
      let root = list[0].split('.')
      for (const x of list.slice(1)) {
        const s = x.split('.')
        let k = 0
        while (k < root.length && k < s.length && root[k] === s[k]) k++
        root = root.slice(0, k)
      }
      if (root.length >= 2) set.add(root.join('.'))
    }
    v = [...set]
    projPkgCache.set(p, v)
  }
  return v
}

LIBS.push(...PY_LIBS)

/** 프로젝트 안의 파이썬 모듈 최상위 이름 (폴더 · 파일 이름) — 이 이름으로 시작하는 import는 외부 라이브러리가 아니다 */
const projPyCache = new WeakMap<Project, Set<string>>()
function projectPyNames(p: Project): Set<string> {
  let v = projPyCache.get(p)
  if (!v) {
    v = new Set()
    for (const f of p.files) {
      if (f.language !== 'python') continue
      const segs = f.path.replace(/\\/g, '/').split('/')
      segs[segs.length - 1] = segs[segs.length - 1].replace(/\.py$/, '')
      for (const sg of segs) if (sg && sg !== '__init__') v.add(sg)
    }
    projPyCache.set(p, v)
  }
  return v
}

const matchJava = (fqn: string, pattern: string) =>
  pattern.endsWith('.*') ? fqn.startsWith(pattern.slice(0, -1)) : fqn === pattern

// ---------------------------------------------------------------------------
// 파일에서 쓰는 라이브러리 → ③ 문법 설명 항목
// ---------------------------------------------------------------------------
const cache = new WeakMap<string[], { doc: SyntaxDoc; lines: number[] }[]>()

export function libUsage(file: SourceFile, p: Project | null): { doc: SyntaxDoc; lines: number[] }[] {
  const hit = cache.get(file.lines)
  if (hit) return hit
  const isJava = file.language === 'java'
  const isJs = file.language === 'javascript' || file.language === 'typescript'
  const isPy = file.language === 'python'
  if (!isJava && !isJs && !isPy) { cache.set(file.lines, []); return [] }

  const { bare } = mask(file.lines, isPy ? { python: true } : { backtick: isJs })
  // 문자열 · 주석을 지운 줄 (import 줄은 사용 위치에서 뺀다)
  const importLines = new Set<number>()
  type Hit = { entry?: LibEntry; key: string; name: string; lib: string; docs: string; names: Set<string>; lines: Set<number>; methods: Set<string> }
  const hits = new Map<string, Hit>()
  const hitFor = (key: string, init: () => Omit<Hit, 'names' | 'lines' | 'methods'>) => {
    let h = hits.get(key)
    if (!h) { h = { ...init(), names: new Set(), lines: new Set(), methods: new Set() }; hits.set(key, h) }
    return h
  }
  /** name이 쓰인 줄과, name.method( 로 부른 메서드를 모은다 */
  const scan = (h: Hit, name: string, callOnly = false) => {
    h.names.add(name)
    const esc = name.replace(/\$/g, '\\$')
    const use = callOnly ? new RegExp(`(?<![\\w$.])${esc}\\s*\\(`) : new RegExp(`(?<![\\w$])${esc}(?![\\w$])`)
    const meth = new RegExp(`(?<![\\w$])${esc}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g')
    bare.forEach((l, i) => {
      if (importLines.has(i + 1) || !use.test(l)) return
      h.lines.add(i + 1)
      for (const mm of l.matchAll(meth)) h.methods.add(mm[1])
    })
  }

  if (isJava) {
    const internal = p ? projectPackages(p) : []
    const imps = javaImports(file.lines)
    imps.forEach((im) => importLines.add(im.line))
    for (const im of imps) {
      if (internal.some((pk) => im.fqn === pk || im.fqn.startsWith(pk + '.'))) continue
      const entry = LIBS.find((e) => e.java?.some((pt) => matchJava(im.fqn, pt) || (im.wildcard && pt.startsWith(im.fqn + '.'))))
      const pkg = im.wildcard ? im.fqn : im.fqn.split('.').slice(0, -1).join('.')
      const key = entry ? entry.id : 'pkg:' + pkg
      const h = hitFor(key, () => entry
        ? { entry, key, name: entry.name, lib: entry.lib, docs: entry.docs }
        : /^javax?\./.test(im.fqn)
          ? { key, name: pkg, lib: `Java 표준 (${pkg})`, docs: JDK + (im.wildcard ? `java.base/${pkg.replace(/\./g, '/')}/package-summary.html` : `java.base/${im.fqn.replace(/\./g, '/')}.html`) }
          : { key, name: pkg, lib: '외부 라이브러리', docs: `https://www.google.com/search?q=${encodeURIComponent(pkg + ' javadoc')}` })
      if (im.isStatic) scan(h, im.fqn.split('.').pop()!)
      else if (im.simple) scan(h, im.simple)
    }
    for (const e of LIBS) for (const g of e.javaGlobal ?? []) {
      if (!bare.some((l) => new RegExp(`(?<![\\w$.])${g}\\s*\\.`).test(l))) continue
      const h = hitFor(e.id, () => ({ entry: e, key: e.id, name: e.name, lib: e.lib, docs: e.docs }))
      scan(h, g)
    }
  } else if (isPy) {
    const internal = p ? projectPyNames(p) : new Set<string>()
    const imps = pyImports(bare)
    const importedNames = new Set(imps.flatMap((im) => im.locals.map((lc) => lc.local)))
    imps.forEach((im) => { for (let k = im.line; k <= im.end; k++) importLines.add(k) })
    for (const im of imps) {
      const top = im.module.split('.')[0]
      // 상대 import(from . import x)와 프로젝트 안 모듈은 제외
      if (im.level > 0 || !top || (internal.has(top) && !PY_STDLIB.has(top))) continue
      const forMod = LIBS.filter((e) => e.py && (typeof e.py === 'string' ? e.py === im.module : e.py.test(im.module)))
      for (const lc of im.locals) {
        const entry = forMod.find((e) => e.pyNames?.includes(lc.imported)) ?? forMod.find((e) => !e.pyNames)
        const std = PY_STDLIB.has(top)
        const key = entry ? entry.id : (std ? 'pystd:' : 'pypi:') + top
        const h = hitFor(key, () => entry
          ? { entry, key, name: entry.name, lib: entry.lib, docs: entry.docs }
          : std
            ? { key, name: top, lib: `Python 표준 (${top})`, docs: `https://docs.python.org/ko/3/library/${top === '__future__' ? '__future__' : top}.html` }
            : { key, name: top, lib: '외부 라이브러리 (PyPI)', docs: `https://pypi.org/project/${PY_PKG_NAME[top] ?? top.replace(/_/g, '-')}/` })
        if (lc.local) {
          scan(h, lc.local)
          // 모듈 최상위에서 만든 객체도 같은 라이브러리로 본다: router = APIRouter(…) → @router.get, logger = logging.getLogger(…) → logger.info
          const made = new RegExp(`^(\\w+)\\s*(?::[^=]+)?=\\s*${lc.local}\\s*[.(]`)
          for (const l of bare) {
            const mm = l.match(made)
            if (mm && mm[1] !== lc.local && !importedNames.has(mm[1])) scan(h, mm[1])
          }
        } else h.lines.add(im.line)
      }
    }
  } else {
    // import 문자열은 mask에서 지워지므로 원문에서 읽는다
    const raw = file.lines.join('\n')
    const starts = [0]
    for (let i = 0; i < raw.length; i++) if (raw[i] === '\n') starts.push(i + 1)
    const lineOf = (pos: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1 } return lo + 1 }
    const imps = jsImports(raw, lineOf)
    imps.forEach((im) => importLines.add(im.line))
    for (const im of imps) {
      if (isInternalJs(im.module)) continue
      const forMod = LIBS.filter((e) => e.js && (typeof e.js === 'string' ? e.js === im.module : e.js.test(im.module)))
      const locals = im.locals.length ? im.locals : [{ local: '', imported: '*' }]
      for (const lc of locals) {
        const entry = forMod.find((e) => e.jsNames?.includes(lc.imported)) ?? forMod.find((e) => !e.jsNames)
        const pkg = pkgOf(im.module)
        const key = entry ? entry.id : 'npm:' + pkg
        const h = hitFor(key, () => entry
          ? { entry, key, name: entry.name, lib: entry.lib, docs: entry.docs }
          : { key, name: pkg, lib: '외부 라이브러리 (npm)', docs: `https://www.npmjs.com/package/${pkg}` })
        if (lc.local) scan(h, lc.local)
        else h.lines.add(im.line)
      }
    }
    for (const e of LIBS) for (const g of e.jsGlobal ?? []) {
      const callOnly = g === 'fetch'
      const re = callOnly ? /(?<![\w$.])fetch\s*\(/ : new RegExp(`(?<![\\w$.])${g}\\s*\\.`)
      if (!bare.some((l) => re.test(l))) continue
      const h = hitFor(e.id, () => ({ entry: e, key: e.id, name: e.name, lib: e.lib, docs: e.docs }))
      scan(h, g, callOnly)
    }
  }

  const out: { doc: SyntaxDoc; lines: number[] }[] = []
  for (const h of hits.values()) {
    const lines = [...h.lines].sort((a, b) => a - b)
    if (!lines.length) continue
    const e = h.entry
    const used = [...h.methods].filter((m) => !/^[A-Z_]+$/.test(m) || e?.methods?.[m]).slice(0, 12)
      .map((m) => ({ name: m, desc: e?.methods?.[m] }))
    out.push({
      lines,
      doc: {
        id: 'lib:' + h.key,
        name: e ? e.name : h.names.size ? `${[...h.names].slice(0, 4).join(' · ')}${h.names.size > 4 ? ' …' : ''} (${h.name})` : h.name,
        group: LIB_GROUP,
        langs: [isJava ? 'java' : isPy ? 'py' : 'js'],
        desc: e ? e.desc : `${h.lib.startsWith('Java 표준') ? 'Java 표준 라이브러리' : h.lib.startsWith('Python 표준') ? 'Python 표준 라이브러리' : '프로젝트 밖에서 가져온 라이브러리'}의 ${[...h.names].slice(0, 4).join(', ') || h.name}입니다. 설명 사전에 없어 출처와 공식 문서 링크만 보여줍니다.`,
        role: e ? e.role : '이 파일에서 쓰인 줄을 누르면 어떻게 쓰였는지 볼 수 있습니다.',
        caution: e?.caution,
        lib: h.lib,
        docs: h.docs,
        used,
        imported: [...h.names],
      },
    })
  }
  // 사전에 있는 항목 먼저, 그다음 사전에 없는 외부 라이브러리
  const unlisted = (id: string) => /^lib:(pkg|npm|pystd|pypi):/.test(id)
  out.sort((a, b) => Number(unlisted(a.doc.id)) - Number(unlisted(b.doc.id)))
  cache.set(file.lines, out)
  return out
}

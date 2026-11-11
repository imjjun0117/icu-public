# 회원가입과 승인

로그인 화면의 회원가입에서 이름·이메일·아이디·비밀번호를 입력한다. 신청은 `registration_requests`에 저장하며, 승인 전에는 관제 계정이나 프로젝트 접근 권한을 생성하지 않는다.

최상위 관리자는 **설정 → 사용자 관리 → 가입 신청**에서 신청을 검색하고 상태별로 조회한다. 승인할 때 사용 중인 일반 역할과 담당 프로젝트를 지정한다. 관리자 역할은 가입 승인으로 부여할 수 없다. 승인과 계정·프로젝트 권한 생성은 하나의 트랜잭션으로 처리하며 중복 심사는 차단한다.

반려할 때 사유를 입력한다. 신청자는 신청 직후 또는 신청한 아이디·비밀번호로 본인 확인 후 상태와 반려 사유를 확인할 수 있다. 상태 조회 증명은 세션에 30분간 유지한다. 반려한 신청만 수정·재신청할 수 있고 아이디는 유지한다.

공개 신청 API도 기존 CSRF 검증을 사용한다. 비밀번호는 기존 BCrypt로 저장하고 API·변경 이력에서 제외한다. 승인된 계정은 기존 로그인·메뉴 권한·프로젝트 접근 검증을 그대로 따른다.

검증:

```sh
JAVA_HOME=/path/to/jdk21 PATH=/path/to/jdk21/bin:$PATH ./mvnw -pl agent -am -Dfrontend.skip=true -Dtest=RegistrationIntegrationTest,LoginPageControllerTest -Dsurefire.failIfNoSpecifiedTests=false test
npm --prefix agent/frontend run format
npm --prefix agent/frontend run lint
```

브라우저 검증은 `agent/frontend/e2e/registration.spec.ts`에서 신청·반려·재신청·승인·로그인, 라이트/다크·모바일 배치와 기본 HTML 로그인 동작을 확인한다. 고정된 테스트 관리자와 프로젝트를 준비한 별도 DB에서 실행한다.

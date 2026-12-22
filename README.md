# ICU 통합 모니터링

ICU는 여러 Java 웹 서비스의 상태를 한곳에서 확인하는 모니터링 도구입니다. 프로젝트와 인스턴스를 고르면 서버 자원 사용량과 HTTP 요청별 응답시간이 나란히 보입니다. 요청이 느려진 시점에 CPU 사용량도 함께 올랐는지 차트에서 비교할 수 있습니다.

[로컬에서 실행하기](#로컬에서-실행하기) · [기술 구성](#기술-구성) · [기존 서비스에 연결하기](#기존-서비스에-연결하기)

![주문 서비스의 종합 현황. 왼쪽은 서버 자원과 DB 연결 풀, 오른쪽은 요청별 응답시간과 느린 요청 목록](docs/screenshots/dashboard.png)

> 공개용 화면에 가상의 주문 서비스 데이터를 넣어 캡처했습니다. 프로젝트명, 주소, 요청 기록과 응답 본문은 모두 예시입니다.

## 결제가 느려졌다면 어디부터 볼까?

최근 한 시간 동안 들어온 요청 1,832건의 평균 응답시간은 **135ms**입니다. 그런데 종합 현황 오른쪽 아래의 **느린 요청** 목록에는 결제 승인에 4초 넘게 걸린 기록이 여럿 보입니다.

### XLog에서 개별 요청 찾기

차트의 점 하나가 HTTP 요청 한 건입니다. 목록에서 **응답시간**을 눌러 오래 걸린 순으로 정렬해 봅니다. 첫 번째 결제 요청은 4.49초 만에 성공했고(HTTP 200) 세 번째는 4.29초 만에 실패했습니다(HTTP 503). **1초 초과** 탭을 누르면 느린 요청 60건만 남습니다.

![다크 모드 XLog. 응답시간을 기준으로 내림차순 정렬한 결제 승인 요청과 HTTP 상태 코드](docs/screenshots/xlog.png)

### API 점검 결과와 대조하기

XLog는 주문 서버가 받은 요청을 기록합니다. 외부 결제 서비스가 어떻게 응답했는지는 **API 모니터링**에서 별도로 점검합니다. 아래 예시에서는 결제 승인 API가 정상 기준인 HTTP 200 대신 503을 반환했습니다. 점검 시각과 응답 본문을 확인한 뒤 **재점검**을 눌러 같은 오류가 반복되는지 살펴봅니다.

![결제 승인 API 점검 상세. 정상 기준과 실제 응답, 최근 24시간 응답시간, 오류 본문](docs/screenshots/api-monitoring.png)

### 장애로 기록할 기준 정하기

관리자가 **설정 → 장애 규칙 등록**에서 ‘결제 API가 3회 연속 실패하면 장애로 등록’처럼 기준을 정합니다. 이 규칙을 켜 두면 첫 실패는 점검 결과에만 남고 세 번째 연속 실패 때 **장애 관리**에 기록이 생깁니다. 담당자는 여기에 조치 내용이나 오탐 사유를 남깁니다. 서버 자원 사용률과 SSL 인증서 만료일도 각각 기준을 정할 수 있습니다.

## 기술 구성

기존 웹 애플리케이션에 넣는 수집기와 중앙 서버를 분리했습니다. 오래된 Java 환경에 설치하는 수집기는 Java 7 바이트코드에 맞추고, 중앙 서버는 Java 21로 개발했습니다.

| 구성 | 사용 기술 | 맡은 일 |
| --- | --- | --- |
| [Collector](collector/) | Java, Servlet Filter, WebSocket | 웹 애플리케이션 안에서 JVM과 서버 자원을 읽고 요청별 응답시간과 HTTP 상태 코드를 기록합니다. |
| [Agent](agent/) | Java 21, Spring Boot 4, Spring Security, JDBC | 수집기 연결과 점검 일정을 관리하고 장애 규칙을 평가합니다. 대시보드에 조회 API를 제공합니다. |
| 저장소 | PostgreSQL 17, Flyway | 시계열 지표, 점검 결과, 장애 처리 이력을 저장하고 스키마 변경을 관리합니다. |
| [대시보드](agent/frontend/) | React 19, TypeScript, TanStack Query, Ant Design, ECharts | 조회 조건에 따라 데이터를 갱신하고 자원 추이와 요청별 응답시간을 그립니다. |

Agent가 연결을 요청하면 Collector가 미리 지정한 중앙 서버로 보안 WebSocket(WSS) 연결을 엽니다. 이 연결로 자원 사용량을 주기적으로 보내고 API 점검 명령과 결과도 주고받습니다.

XLog를 켜 두면 대시보드를 닫아도 요청 기록이 쌓입니다. 반면 실시간 파일 로그는 화면을 보는 동안 새로 쌓인 부분만 읽습니다.

[수집 방식의 설계 배경](docs/portfolio-collector-transport.md) · [통신 검증 기록](docs/collector-wss-verification.md) · [OpenAPI 명세](contracts/center-api.openapi.yaml)

## 로컬에서 실행하기

Windows PowerShell 7에서 JDK 21과 Docker Compose를 사용합니다. Docker를 실행하고 `JAVA_HOME`과 `java -version`이 모두 JDK 21을 가리키는지 확인하세요. Maven은 저장소에 포함된 래퍼를 사용합니다.

```powershell
git clone https://github.com/imjjun0117/icu-integration-public.git
cd icu-integration-public
./scripts/setup-local.ps1
```

처음 실행하면 스크립트가 `.env`를 만들고 PostgreSQL을 시작한 뒤 프로젝트를 빌드하고 테스트합니다. **관리자 계정 `admin`의 초기 비밀번호는 처음 한 번만 표시됩니다.** 따로 보관하고 `.env`는 공유하거나 커밋하지 마세요.

기본 설정으로 시작하면 프로젝트 목록이 비어 있습니다. 샘플부터 살펴보려면 다음 명령을 실행하기 전에 `.env`에서 `HERMES_SAMPLE_FIXTURES_ENABLED='true'`로 바꾸세요.

```powershell
./scripts/dev-up.ps1
```

[로컬 대시보드](http://localhost:8080)에 로그인합니다. 샘플을 켰다면 **설정 → 프로젝트 관리**에서 샘플 A와 B, 프로젝트별 인스턴스 두 개를 확인하세요. 샘플 등록만으로는 위 화면의 주문 기록이 생기지 않습니다. 실시간 데이터를 보려면 Collector를 연결하고 대상 서비스에 요청을 보내야 합니다.

프런트엔드 개발 서버는 [localhost:5173](http://localhost:5173)에서 열립니다. 종료할 때는 `./scripts/dev-down.ps1`을 실행하세요. PostgreSQL 데이터는 `hermes-postgres-data` 볼륨에 남습니다.

## 기존 서비스에 연결하기

1. **설정 → 프로젝트 관리**에서 프로젝트를 등록하고 수집할 서버를 인스턴스로 추가합니다.
2. 대상 웹 애플리케이션에 Collector JAR을 넣습니다. [연결 설정 예시](docs/collector-wss-deployment.md#properties-작성)에 따라 프로젝트 ID, 인스턴스 ID, 토큰과 중앙 서버 주소를 지정합니다. 요청 기록이 필요하면 [web.xml에 XLog 필터](docs/collector-wss-deployment.md#webxml-변경)도 등록합니다.
3. [접속 허용 목록](config/agent-allowlist.json)에 수집 대상 주소를 등록합니다. 기본값은 로컬 호스트만 허용합니다. 변경 사항은 다음 연결 요청부터 반영됩니다.
4. 대상 애플리케이션을 배포한 뒤 프로젝트 관리에서 해당 인스턴스의 **연결 시작**을 누릅니다. **종합 현황**에서 수집 시각이 갱신되는지 확인합니다. XLog는 프로젝트별로 **XLog 수집**을 켜야 합니다.

프로젝트마다 다른 API 점검이나 DB 연결 풀 지표는 [Collector SDK 적용 가이드](docs/agent-integration.md)의 예제를 참고하세요.

<details>
<summary>같은 네트워크에서 대시보드 열기</summary>

신뢰하는 개인 네트워크에서만 사용하세요. 공용 Wi-Fi에서는 켜지 마세요.

```powershell
.\scripts\dev-down.ps1
.\scripts\dev-up.ps1 -Lan
```

주소를 직접 지정하려면 `.\scripts\dev-up.ps1 -Lan -LanAddress <이 PC의 사설 IPv4 주소>`를 사용합니다. 다른 기기에서는 출력된 주소의 8080 포트로 접속해 로그인합니다. PostgreSQL(5432), Vite(5173), 샘플 서버(18081~18084)는 로컬에서만 열립니다. 공유를 끝내려면 종료 후 `-Lan` 없이 다시 시작합니다.

</details>

<details>
<summary>테스트와 운영 문서</summary>

- `.\scripts\verify.ps1`로 전체 검증을 실행합니다. Collector 호환성 검사에는 `HERMES_JAVA7_HOME`과 `HERMES_JAVA8_HOME`이 필요합니다.
- `.\scripts\dependency-vulnerability-gate.ps1`로 배포 의존성을 검사합니다. Trivy에서 High 또는 Critical 등급을 발견하거나 취약점 DB를 읽지 못하면 실패합니다. JSON과 SARIF 보고서는 `.run/security`에 저장합니다.
- [계정과 권한](docs/ui-and-access-management.md) · [실시간 로그](docs/realtime-logs.md) · [운영 및 백업](docs/operations.md) · [알려진 제약](docs/known-limitations.md)

</details>

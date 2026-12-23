# ICU 통합 모니터링

ICU는 여러 Java 웹 서비스의 상태를 한곳에서 확인하는 대시보드입니다. 서비스가 느려진 시간대의 요청 기록과 서버 부하를 한 화면에서 비교할 수 있습니다.

[![가상 주문 서비스의 ICU 종합 현황](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

## 주요 기능

- **서버 자원** — CPU, 메모리, JVM 힙, 디스크 사용량과 DB 연결 풀 추이
- **XLog** — HTTP 요청별 응답시간과 오류 코드, 경로·IP 검색
- **실시간 로그** — 서버 로그에 새로 쌓이는 내용 조회
- **[API 관리](docs/api-checks.md)** — 인스턴스별 요청 등록, 인증 설정, 응답 본문 검증과 주기 점검
- **인증서 관리** — TLS 연결 상태와 인증서 만료일 확인
- **장애 관리** — 관리자 규칙에 따른 장애 자동 등록, 조치 내용과 오탐 사유 기록

## 주요 화면

가상 주문 서비스의 데이터입니다. 이미지를 누르면 원본 크기로 볼 수 있습니다.

| 자원 현황 | 장애 관리 |
| --- | --- |
| [![자원 사용률과 DB 연결 풀](docs/screenshots/resources.png)](docs/screenshots/resources.png) | [![장애 목록과 발생 당시 CPU 사용률](docs/screenshots/incidents.png)](docs/screenshots/incidents.png) |
| **XLog** | **실시간 로그** |
| [![HTTP 요청별 응답시간 분포와 요청 목록](docs/screenshots/xlog.png)](docs/screenshots/xlog.png) | [![주문 API의 실시간 로그](docs/screenshots/logs.png)](docs/screenshots/logs.png) |
| **API 모니터링** | **인증서 관리** |
| [![API별 점검 결과와 응답 본문](docs/screenshots/api-monitoring.png)](docs/screenshots/api-monitoring.png) | [![호스트별 인증서 만료일과 검증 결과](docs/screenshots/certificates.png)](docs/screenshots/certificates.png) |

[화면 크기별 로그인과 종합 현황 보기](docs/dashboard-redesign-spec.md)

## 기술 구성

기존 Java 웹 애플리케이션에 수집기(Collector)를 JAR로 추가하면 중앙 서버(Agent)가 WebSocket으로 수집 결과를 받습니다. 구형 서버에도 설치할 수 있도록 수집기는 Java 7 바이트코드로 빌드합니다.

| 구성 | 기술 |
| --- | --- |
| [수집기](collector/) | Java, Servlet Filter, WebSocket |
| [중앙 서버](agent/) | Java 21, Spring Boot 4, Spring Security, JDBC |
| 데이터베이스 | PostgreSQL 17, Flyway |
| [대시보드](agent/frontend/) | React 19, TypeScript, TanStack Query, Ant Design, ECharts |

[검증 기록](docs/collector-wss-verification.md) · [API 명세](contracts/center-api.openapi.yaml)

## 사용 방법

<details>
<summary>로컬에서 실행하기</summary>

Windows PowerShell 7, JDK 21, Docker Compose가 필요합니다. Docker를 실행하고 `JAVA_HOME`을 JDK 21로 설정하세요.

```powershell
git clone https://github.com/imjjun0117/icu-public.git
cd icu-public
./scripts/setup-local.ps1
```

`admin`의 초기 비밀번호는 한 번만 표시됩니다. 따로 보관하고 `.env`는 공유하거나 커밋하지 마세요.

처음에는 프로젝트 목록이 비어 있습니다. 샘플 프로젝트를 보려면 `.env`에서 `HERMES_SAMPLE_FIXTURES_ENABLED='true'`로 바꾼 뒤 실행하세요.

```powershell
./scripts/dev-up.ps1
```

[대시보드](http://localhost:8080)에 로그인하세요. [개발 서버](http://localhost:5173)는 5173 포트를 사용합니다. `./scripts/dev-down.ps1`로 종료해도 DB 데이터는 남습니다.

</details>

<details>
<summary>기존 서비스에 연결하기</summary>

1. **설정 → 프로젝트 관리**에서 프로젝트와 인스턴스를 등록합니다.
2. 웹 애플리케이션에 Collector JAR을 추가하고 [연결 정보](docs/collector-wss-deployment.md#properties-작성)를 설정합니다. XLog를 쓰려면 [web.xml에 필터](docs/collector-wss-deployment.md#webxml-변경)도 등록합니다.
3. [접속 허용 목록](config/agent-allowlist.json)에 수집 대상 주소를 추가합니다.
4. 애플리케이션 배포 후 해당 인스턴스에서 **연결 시작**을 누릅니다. XLog 수집은 인스턴스별로 켭니다.

[Collector SDK 적용 가이드](docs/agent-integration.md)

</details>

<details>
<summary>같은 네트워크에서 대시보드 열기</summary>

공용 Wi-Fi에서는 사용하지 마세요. 신뢰하는 네트워크에서 아래 명령으로 대시보드만 공유합니다.

```powershell
.\scripts\dev-down.ps1
.\scripts\dev-up.ps1 -Lan
```

출력된 주소의 8080 포트로 접속해 로그인하세요. PostgreSQL(5432), Vite(5173), 샘플 서버(18081~18084)는 로컬에서만 열립니다. 공유를 끝내려면 종료 후 `-Lan` 없이 다시 시작하세요.

</details>

<details>
<summary>테스트와 운영 문서</summary>

- 전체 검증은 `.\scripts\verify.ps1`을 실행합니다. Java 7·8 호환성 검사에는 `HERMES_JAVA7_HOME`과 `HERMES_JAVA8_HOME`이 필요합니다.
- 의존성 취약점만 검사하려면 `.\scripts\dependency-vulnerability-gate.ps1`을 실행합니다.

[계정과 권한](docs/ui-and-access-management.md) · [실시간 로그](docs/realtime-logs.md) · [운영 및 백업](docs/operations.md) · [알려진 제약](docs/known-limitations.md)

</details>

## 라이선스

이 저장소의 자체 작성 코드는 [MIT 라이선스](LICENSE)를 따릅니다. 외부 라이브러리와 글꼴에는 각각의 라이선스가 적용됩니다. [외부 저작물 고지](agent/frontend/THIRD_PARTY_NOTICES.md)에서 확인하세요.

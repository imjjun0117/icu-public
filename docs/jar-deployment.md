# JAR 빌드와 적용

Collector 2.0.0부터 중앙 서버와 바이너리로 통신합니다. 두 버전을 섞으면 수집이 중단되므로 같은 점검 시간에 양쪽을 업데이트하세요. 1.0.1을 사용하던 Spring Legacy 웹앱은 설정 파일과 프로젝트별 점검 클래스를 유지하고 기존 JAR만 교체한 뒤 WAS를 재시작합니다. 되돌릴 때도 중앙 서버와 JAR을 함께 복구하세요.

**설정 → 프로젝트 관리 → 인스턴스 수정**에서 실행 환경을 저장한 후 **신규 설치** 또는 **업데이트**를 선택합니다. 한 인스턴스에는 Collector JAR를 하나만 둡니다.

| 환경 | JAR | 최초 설정 |
|---|---|---|
| Spring Legacy (Servlet 3.0 이상) | `collector-javax-2.0.0.jar` | `monitor.properties`와 `web.xml` 병합 |
| Spring Boot 2.x | `collector-javax-2.0.0.jar` | `application.yml` 병합 |
| Spring Boot 3.x 이상 | `collector-jakarta-2.0.0.jar` | `application.yml` 병합 |

Boot는 Servlet 기반 앱에서 `monitor.enabled=true`일 때 등록됩니다. 등록 토큰은 ZIP에 포함되지 않습니다. Boot에서는 `ICU_COLLECTOR_TOKEN` 환경 변수로 지정합니다. 기존 `web.xml` 등록과 Boot 자동 등록은 함께 사용하지 않습니다.

- DB마다 `monitor.dbpool.main.bean=dataSource`처럼 Spring Bean 이름을 지정합니다. 다른 DB는 `monitor.dbpool.history.bean=historyDataSource`처럼 ID를 구분합니다.
- **자원 현황 → DB**에서 풀별 사용량과 연결 상태를 확인합니다. 기본 1분 간격으로 연결을 빌려 `isValid`를 호출합니다. 연결 확인을 끄면 사용량만 수집합니다. 제한 시간을 넘기면 다음 수집 때 시간 초과로 표시합니다. 드라이버가 중단을 지원하지 않으면 해당 풀의 다음 확인은 기존 호출이 끝날 때까지 기다립니다.
- **점검 현황 → 등록**에서 HTTP API, TCP 연결, 파일 또는 폴더를 선택합니다. 점검 현황 메뉴를 사용할 수 있으면 담당 프로젝트의 점검을 관리할 수 있습니다. TCP는 `monitor.tcp.allowed-targets=mail.example.com:587`, 파일은 `monitor.file.allowed-roots=/data,/logs`처럼 해당 서버에 허용한 범위만 사용합니다. 최근 갱신 기준을 비우면 존재 여부와 읽기 권한만 확인합니다.
- 외부 SDK나 배치 이력 조회처럼 업무 코드가 필요할 때 Configurer에 Java 점검을 등록합니다. Collector가 연결되면 **점검 현황 → 프로젝트 전용**에 자동으로 표시됩니다. 새 항목은 수동으로 시작합니다. 기존 점검은 ID를 유지합니다.
- 기존 DB나 파일 점검을 제거할 때는 새 설정과 이력 이전을 먼저 확인합니다. 업데이트 ZIP은 설정을 자동으로 변환하지 않습니다.

저장소 루트에서 JDK 21로 `./mvnw -pl collector verify`를 실행하면 `collector/target`에 두 JAR가 생성됩니다. 설치 전에 기존 JAR와 설정 파일을 백업하고, 교체한 뒤 WAS를 다시 시작하세요.

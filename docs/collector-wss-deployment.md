# Collector 연결과 XLog 설정

Agent는 대시보드를 제공하는 중앙 서버이고 Collector는 대상 웹 애플리케이션에 넣는 JAR입니다. Agent가 HTTPS로 일회용 연결 정보를 보내면 Collector가 설정된 Agent 주소로 WSS 연결을 엽니다.

## 설치 전 확인

1. 기존 DB와 대상 웹앱의 JAR, `web.xml`, 설정 파일을 백업합니다.
2. Agent를 시작하면 Flyway가 DB 변경 사항을 적용합니다. V32부터 기존 HTTP 수집 대상은 `NONE`으로 바뀌므로 Collector를 업데이트하고 **연결 시작**을 눌러야 합니다.
3. Agent에서 대상 HTTPS 주소로 접속할 수 있는지, 대상 서버에서 Agent의 `/collector/connect`로 연결할 수 있는지 확인합니다. 프록시를 쓰면 WebSocket Upgrade 요청이 전달되어야 합니다.

### 대상 WAS

| 파일 | 위치 | 구분 |
| --- | --- | --- |
| `collector/target/collector-javax-2.0.0.jar` | 대상 웹앱 `WEB-INF/lib/` | 기존 Collector JAR 교체 |
| `monitor.properties` | 기존 `application.properties`와 같은 설정 디렉터리 또는 별도 보호된 경로 | 신규 또는 기존 설정 파일에 키 추가 |
| `web.xml` | 대상 웹앱 `WEB-INF/web.xml` | `configLocation`과 선택적 XLog 필터 등록 |

`WEB-INF/lib`에 구버전과 새 JAR을 함께 두지 마세요. `original-collector-*.jar`은 배포 대상에서 제외합니다. Gson과 Protostuff, WebSocket 클라이언트는 JAR에 포함돼 있습니다.

CPU, RAM, JVM, 디스크와 XLog만 수집한다면 별도 Configurer가 필요 없습니다. 기존 API 점검이나 DB 풀을 연결한 프로젝트는 Configurer 클래스와 `configurerClass` 설정을 유지하세요.

## properties 작성

Configurer를 쓰지 않는 프로젝트의 예시입니다. 토큰과 주소는 설치 환경에 맞게 바꾸세요. `${TOKEN}` 같은 환경변수 표기는 자동으로 치환되지 않습니다.

```properties
monitor.project-id=sample-a
monitor.instance-id=prod
monitor.token=REPLACE_WITH_A_RANDOM_TOKEN_OF_AT_LEAST_32_BYTES

# Collector가 접속할 고정 Agent 주소. 토큰은 URL에 넣지 않는다.
monitor.central.url=wss://monitor.example.com/collector/connect

# WAS 계정에서 읽을 수 있는 디렉터리만 지정. 여러 경로는 세미콜론 구분.
monitor.log.allowed-roots=/usr/local/tomcat/logs

monitor.disk.webapp.path=/usr/local/tomcat/webapps/ROOT
monitor.disk.webapp.name=Webapp disk
monitor.disk.attachments.path=/data/uploads
monitor.disk.attachments.name=Attachment disk
```

Configurer가 있으면 기존 설정에 `monitor.central.url`과 `monitor.log.allowed-roots`를 추가합니다. 토큰은 대시보드에 등록한 값과 일치해야 합니다. 다른 프로젝트의 토큰을 재사용하지 마세요.

Windows에서는 역슬래시가 이스케이프 문자이므로 경로 구분자로 `/`를 사용합니다.

```properties
monitor.log.allowed-roots=D:/WEB/tomcat/logs
monitor.disk.webapp.path=D:/WEB/sample/app
monitor.disk.attachments.path=D:/WEB/sample/data
```

`Properties.load(InputStream)`으로 읽는 파일에서 한글은 `\uXXXX`로 표기합니다.

로컬 테스트에서만 다음 설정으로 암호화하지 않은 연결을 허용할 수 있습니다. 원격 `ws://` 주소는 거부됩니다.

```properties
monitor.central.url=ws://127.0.0.1:8080/collector/connect
monitor.websocket.allow-local-ws=true
```

## web.xml 변경

MonitorServlet이 이미 등록돼 있다면 기존 `configurerClass`를 유지하고 `configLocation`만 추가하세요.

```xml
<servlet>
    <servlet-name>monitor</servlet-name>
    <servlet-class>com.monitoring.collector.servlet.MonitorServlet</servlet-class>
    <init-param>
        <param-name>configLocation</param-name>
        <param-value>/WEB-INF/sample/properties/monitor.properties</param-value>
    </init-param>
    <load-on-startup>1</load-on-startup>
</servlet>
<servlet-mapping>
    <servlet-name>monitor</servlet-name>
    <url-pattern>/monitor/v1/*</url-pattern>
</servlet-mapping>
```

`/WEB-INF/`로 시작하는 경로는 현재 웹앱 루트를 기준으로 합니다. 설정 파일의 절대 경로도 지정할 수 있습니다.

XLog를 수집하려면 아래 필터를 등록합니다. Java 7 이상과 `javax.servlet` 기반 Servlet 3.0 이상이 필요합니다. Tomcat 10 이상의 `jakarta.servlet` 웹앱은 이 JAR과 호환되지 않습니다.

```xml
<filter>
    <filter-name>monitorXlog</filter-name>
    <filter-class>com.monitoring.collector.servlet.XlogFilter</filter-class>
    <async-supported>true</async-supported>
</filter>
<filter-mapping>
    <filter-name>monitorXlog</filter-name>
    <url-pattern>/*</url-pattern>
    <dispatcher>REQUEST</dispatcher>
</filter-mapping>
```

전체 필터 체인의 처리 시간을 재려면 XLog 필터를 맨 앞에 둡니다. 비동기 요청은 `AsyncListener`가 종료 시각을 기록하므로 `REQUEST`에만 매핑하세요.

JAR이나 `web.xml`을 교체한 뒤 WAS를 한 번 재시작합니다. 이후 연결을 시작하거나 종료할 때, XLog 수집을 켜고 끌 때는 재시작할 필요가 없습니다.

동기 요청은 오류 페이지 처리가 끝난 뒤 `XlogRequestListener`에서 상태 코드를 읽습니다. 기본적으로 JAR 안의 `META-INF/web-fragment.xml`이 리스너를 등록합니다. WAS가 해당 파일을 읽지 않는 경우에만 아래 내용을 `web.xml`에 추가하세요.

```xml
<listener>
    <listener-class>com.monitoring.collector.servlet.XlogRequestListener</listener-class>
</listener>
```

재기동 후 정상 페이지와 없는 주소를 한 번씩 요청하고 실제 HTTP 상태 코드가 XLog와 일치하는지 확인하세요.

## 대시보드 적용 순서

1. **설정 → 프로젝트 관리**에 프로젝트와 인스턴스를 등록합니다. 프로젝트 ID, 인스턴스 ID, 토큰은 Collector와 일치해야 합니다.
2. Agent의 [접속 허용 목록](../config/agent-allowlist.json)에 대상 주소를 추가합니다.
3. 인스턴스에서 **연결 시작**을 누릅니다. **자원 현황**에서 최근 수집 시각이 갱신되는지 확인합니다.
4. **XLog → 수집 설정** 또는 **설정 → 프로젝트 관리 → 해당 인스턴스의 XLog 수집 설정**에서 수집을 켭니다. 웹앱에 요청을 보내고 **XLog**에서 경로와 응답시간을 확인합니다. 화면을 닫아도 수집은 계속됩니다.
5. [실시간 로그](realtime-logs.md)에서 파일을 등록하고 사용으로 설정합니다. 새 장애가 발생하면 조회 화면을 닫아 둬도 파일의 마지막 부분을 수집합니다.

연결이 끊기면 Agent가 시작 시점과 이후 30초마다 활성 프로젝트의 WSS 인스턴스를 확인해 다시 연결을 요청합니다. **연결 종료**를 누르면 `NONE`으로 전환되며, **연결 시작**을 누르기 전까지 자동 연결 대상에서 빠집니다.

## XLog 수집 제외

V38을 적용하면 기존 인스턴스는 프로젝트의 수집 설정을 이어받습니다. 새 인스턴스는 기본적으로 수집을 끕니다. 설정을 바꾸려면 해당 프로젝트에 접근할 수 있고 설정을 연 메뉴에 쓰기 권한이 있어야 합니다.

- 처음에는 제외 규칙이 없습니다. **기본 패턴 불러오기**로 정적 파일 확장자를 추가하거나 요청 상세의 **수집 제외**에서 경로를 고른 뒤 저장하세요.
- 쿼리 문자열을 뺀 전체 경로를 대소문자까지 구분해 비교합니다. `*.css`는 모든 폴더의 CSS 파일에, `/assets/*`는 하위 폴더까지 적용됩니다.
- 제외한 경로에서도 HTTP 4xx·5xx를 남기려면 오류 수집 옵션을 켭니다. 기존 기록에는 영향을 주지 않습니다.
- 제외 규칙은 연결된 Collector에 전달됩니다. 요청이 대기열에 들어가기 전에 걸러지며 기존 이력은 유지됩니다.

## 자원·보관 한도

| 항목 | 현재 한도·정책 |
| --- | --- |
| 연결 시도 | 요청당 1회, TCP 연결 3초·핸드셰이크 읽기 5초·전체 연결 시작 10초 제한 |
| 연결 유지 | 약 30초마다 짧은 heartbeat/ping. 무응답 시 약 65~75초 이후 종료 |
| XLog 대상 버퍼 | 요청을 바이너리로 변환해 최대 2,000건 보관. 가득 차면 새 기록을 제외하고 건수를 집계 |
| XLog 전송 | 평소 약 1초간 모아 전송. 50건이 차면 100ms마다 대기열을 확인해 한 번에 최대 8묶음까지 전송 |
| 대상 명령 대기열 | 실행 스레드 1개·대기 명령 16개 |
| 송신 프레임 대기열 | 8개. 송신은 전용 작업에서 수행하고 업무 요청에서 네트워크를 기다리지 않음 |
| 파일 로그 | 한 번에 최대 128 KiB. 커서 이후의 로그만 읽고 UTF-8 기준 16 KiB 이상일 때 압축을 시도해 더 작을 때만 압축본 전송 |
| 중앙 연결 | 최대 64개(연결 시도 포함) |
| 중앙 명령 | 연결별 최대 16개 대기, 응답 5초 제한 |
| 중앙 기록 작업 | 스레드 2개·대기 작업 100개. 초과 시 연결 종료 |
| 수신 데이터 | 소켓 메시지 최대 1 MiB, XLog 한 묶음 최대 50건·경로 최대 512자 |
| 중앙 보관 | 24시간이 지난 기록은 순차 삭제. 장애 로그는 인스턴스별 최근 100개 구간까지 보관 |
| 보관 정리 | 30초마다 만료된 기록을 5,000건씩 최대 네 번 삭제. 잠긴 행은 다음 주기에 다시 확인 |

Collector 2.0.0과 중앙 서버는 [Protobuf 규격](../contracts/collector.proto)에 맞춰 바이너리 메시지만 주고받습니다. [JAR 교체 절차](jar-deployment.md)에 따라 두 쪽을 함께 업데이트하세요. 연결이 끊기면 대기 중이던 요청을 다시 보내지 않습니다. XLog는 응답 시간을 기록하며 SQL과 메서드 호출은 추적하지 않습니다.

XLog에는 요청 경로와 클라이언트 IP가 포함될 수 있습니다. 쿼리 문자열, 본문, 쿠키, 헤더는 수집하지 않습니다. 경로 자체에 개인정보가 있는지 먼저 확인하세요. 수집을 꺼도 기존 기록은 보관 기간 동안 남습니다.

## 연결 실패 확인

| 상황 | 확인 |
| --- | --- |
| INIT_FAILED | properties 실제 경로, `configLocation`, 기존 Configurer 클래스·의존성·토큰 확인 |
| 연결 시작 실패 | Agent에서 대상 HTTPS API 접근 및 토큰 확인, Collector 최신 JAR과 URL 설정 확인 |
| 연결 시도 후 실패 | 대상에서 Agent 443 아웃바운드, DNS, 인증서 신뢰·호스트명, 프록시 Upgrade 확인 |
| 연결됐으나 끊김 | 프록시 idle timeout·보안 정책, 느린 수신·대기열 상한, Agent 상태 확인 |
| XLog 없음 | 인스턴스 XLog 사용, 연결 상태, web.xml 필터 등록과 대상 웹 요청 발생 확인 |
| 로그 없음 | 로그 사용 여부, 허용 경로·파일 권한·인코딩, 실시간 로그 화면 조회 확인 |

Java 7에서 TLS 연결에 실패하면 TLS 1.2 지원 여부와 JRE 신뢰 저장소의 루트 인증서를 확인하세요. 인증서와 호스트명 검증은 켜 둡니다.

## 검증과 되돌리기

JDK 21로 저장소 루트에서 실행합니다. Windows에서는 `./mvnw.cmd`를 사용합니다.

```shell
./mvnw -pl agent,collector,collector-testapp -am verify
```

실제 반영 전 같은 부하에서 XLog 수집을 켜고 끄며 요청 지연, CPU, Heap과 스레드 수를 비교합니다. [로컬 검증 기록](collector-wss-verification.md)에는 테스트 환경과 결과가 정리돼 있습니다.

연결을 중단하려면 **연결 종료**를 누릅니다. JAR을 되돌릴 때는 함께 백업한 `web.xml`과 설정 파일을 복원하고 WAS를 다시 시작합니다. 이전 버전과의 호환성을 확인하고 Flyway 이력은 유지하세요.

## 기존 프로젝트 properties 통합

Configurer가 `builder.configuration(properties)`를 호출하면 `monitor.central.url`, `monitor.log.allowed-roots`, `monitor.websocket.allow-local-ws`를 기존 설정에서 읽습니다. 이 경우 별도 `configLocation`은 생략할 수 있습니다. 업무 API 키는 복사하지 않습니다.

## RAM 수집 기준

Agent와 화면을 먼저 반영한 뒤 대상 WAS의 Collector JAR를 교체한다. 기존 Collector도 그대로 연결할 수 있다.

- Linux 호스트는 `/proc/meminfo`의 `(MemTotal − MemAvailable) / MemTotal`을 사용한다.
- 메모리 한도가 있는 Linux cgroup은 같은 그룹의 사용량과 한도를 사용한다. 상위 그룹의 한도가 더 작으면 그 그룹의 다른 프로세스도 사용량에 포함된다. 이 값에는 파일 캐시가 포함될 수 있다.
- Windows와 Linux 지표를 읽지 못하는 환경은 기존 JVM의 전체·여유 메모리 값을 사용한다.
- 자원 현황의 메모리 탭에서 현재 기준과 마지막 기준 변경 시각을 확인한다. SWAP은 Linux 호스트와 별도 한도를 읽을 수 있는 cgroup v2에서 최신 값만 표시하며 RAM 장애 판정에서 제외한다.

과거 표본은 다시 계산하지 않는다. 전환 시점에 그래프가 급변하거나 기존 RAM 장애가 복구로 판정될 수 있으므로 설정한 임계치와 복구 메일 발송 여부를 확인한다.

## 디스크와 DB 연결 풀

ICU 서버와 화면을 먼저 배포하고 V41 적용 여부를 확인한 뒤 Collector를 교체한다. 기존 JAR도 연결할 수 있다.

- 디스크 사용량은 전체 용량에서 파일시스템의 미할당 공간을 뺀 값이다. 앱 가용량은 WAS 계정에 허용된 공간이다. Linux 예약 블록이나 Windows 디스크 할당량 때문에 두 값의 합이 전체 용량보다 작을 수 있다.
- 디스크 사용률과 장애 규칙은 사용량을 전체 용량으로 나눈 값을 쓴다. Linux의 `df`는 사용률 계산에서 예약 공간을 제외하므로 사용량이 같아도 비율은 다를 수 있다. 앱 가용량이 적어도 사용률이 낮을 수 있다.
- 구버전이 보낸 사용량에는 예약 공간이 포함될 수 있다. 이전 표본은 유지하며 교체 시점부터 새 기준을 적용한다.
- DB 풀 통계는 연결을 빌리지 않고 읽는다. 대기 수를 공개하지 않는 풀은 미수집으로 남긴다. 연결 확인을 켜면 풀 통계 지원 여부와 관계없이 등록된 DataSource에서 연결을 빌려 유효성을 확인하고 반환한다.

## XLog에서 IP 차단하기

관리자가 요청 목록에서 **차단**을 누르면 해당 IP가 입력됩니다. **IP 차단 관리 → 차단 IP 등록**에서 직접 입력할 수도 있습니다. 차단 사유를 적고 저장하면 서버가 로그인한 계정 ID를 요청자로 기록합니다. 기존 차단 기록은 유지합니다.

# Agent와 Collector

처음 적용한다면 [Collector 설치 가이드](collector-wss-deployment.md)부터 확인하세요.

| 구성 | 역할 | 모듈 | Java 패키지 | 빌드 산출물 |
|---|---|---|---|---|
| Agent | 중앙 수집 서버와 대시보드 | `agent` | `com.monitoring.agent` | `agent/target/agent-0.1.0-SNAPSHOT.jar` |
| Collector | 대상 WAS 내부의 자원·점검·로그 수집 | `collector` | `com.monitoring.collector` | `collector/target/collector-0.1.0-SNAPSHOT.jar` |
| 예제 WAS | Collector 적용 검증 | `collector-testapp` | `com.monitoring.collector.testapp` | `collector-testapp/target/collector-testapp-0.1.0-SNAPSHOT.war` |

Maven groupId는 `com.monitoring`, 루트 artifactId는 `monitoring`입니다. Java 7 호환 범위는 Collector와 예제 WAS이며 Agent는 Java 21을 사용합니다.

## 빌드와 교체

저장소 루트에서 `./mvnw.cmd package`를 실행합니다. 프론트엔드 작업 경로는 `agent/frontend`입니다.

기존 Configurer가 있다면 새 Collector JAR로 다시 컴파일하고 `web.xml`의 `configurerClass`가 실제 클래스 경로와 일치하는지 확인하세요. 구버전과 새 JAR을 같은 `WEB-INF/lib`에 두지 마세요. WAS를 재시작한 뒤 **설정 → 프로젝트 관리**에서 연결 상태를 확인합니다.

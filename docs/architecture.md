# ICU 구성

중앙 서버인 Agent는 대시보드를 제공하고 수집 결과를 PostgreSQL에 저장합니다. Collector는 각 웹 애플리케이션 안에서 실행되는 Java 라이브러리입니다.

```mermaid
flowchart LR
    UI[브라우저] -->|조회 및 설정| A[Agent]
    A --> DB[(PostgreSQL)]
    A -->|HTTPS 연결 승인| C[Collector]
    C <-->|WSS 자원 전송 및 점검 명령| A
    A -->|TLS 인증서 확인| T[인증서 점검 대상]
```

## 연결 과정

1. Agent는 프로젝트 ID와 인스턴스 ID로 대상을 구분합니다. **연결 시작**을 누르면 허용 목록을 확인한 뒤 Collector에 일회용 연결 정보를 보냅니다.
2. Collector가 설정 파일의 Agent 주소로 보안 WebSocket(WSS) 연결을 엽니다. 자원 지표와 점검 명령, 결과는 이 연결을 통해 오갑니다.
3. Agent는 시작할 때와 이후 30초마다 연결이 끊긴 수집 대상을 확인합니다. **연결 종료**를 누른 인스턴스는 다시 시작할 때까지 제외합니다.

## 데이터별 수집 방식

| 데이터 | 수집 시점 |
| --- | --- |
| 서버 자원 | 인스턴스에 설정한 주기마다 |
| XLog | 프로젝트에서 수집을 켠 동안 필터를 거친 요청마다 |
| 실시간 로그 | 조회 중에만 추가된 구간을 읽어 메모리에 표시 |
| 장애 로그 | 자원·수집·점검 장애가 발생하면 사용 중인 파일의 마지막 부분을 한 번씩 수집 |
| API | 자동 점검 주기가 돌아오거나 사용자가 재점검할 때 |
| 인증서 | 등록한 주기에 따라 Agent가 직접 연결하거나 사용자가 재검사할 때 |

PostgreSQL에서 XLog는 `xlog_events`의 개별 컬럼으로 저장합니다. 장애 로그는 `log_events`에 장애 ID와 함께 보관합니다.

[Collector 설치](collector-wss-deployment.md) · [로그 보관](realtime-logs.md) · [모듈과 빌드 파일](roles-and-packages.md)

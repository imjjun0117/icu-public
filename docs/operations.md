# 운영과 백업

## 실행과 종료

[초기 설정](../README.md#사용-방법)을 마친 뒤 저장소 루트에서 `./scripts/dev-up.ps1`을 실행합니다. `http://localhost:8080`에서 로그인하고, 종료할 때는 `./scripts/dev-down.ps1`을 실행합니다. DB 볼륨은 남습니다.

같은 네트워크에서 대시보드를 공유할 때는 다음 명령을 사용합니다. 공용 Wi-Fi에서는 실행하지 마세요.

```powershell
./scripts/dev-down.ps1
./scripts/dev-up.ps1 -Lan
```

출력된 주소의 8080 포트로 접속합니다. 개발 서버(5173)와 PostgreSQL(5432)은 로컬에서만 열립니다. 공유를 끝내려면 종료 후 `-Lan` 없이 다시 시작합니다.

## Collector 연결

1. [허용 목록](../config/agent-allowlist.json)에 대상을 추가합니다. `allowed_hosts`에는 프로토콜이나 경로를 뺀 도메인을, `allowed_cidrs`에는 IP 대역을 입력합니다. 단일 주소라면 IPv4는 `/32`, IPv6는 `/128`을 붙입니다.
2. `HERMES_AGENT_ALLOWLIST_FILE`로 파일 위치를 지정합니다. `dev-up.ps1`은 저장소 루트를 기준으로 상대 경로를 해석합니다. JAR을 직접 실행하면 절대 경로를 쓰세요.
3. [Collector를 설치](collector-wss-deployment.md)하고 **설정 → 프로젝트 관리**에서 인스턴스의 **연결 시작**을 누릅니다.

점검을 위해 수집을 중단하려면 먼저 **연결 종료**를 누릅니다. 수집 설정이 WSS로 남아 있으면 Agent가 끊긴 연결을 다시 시도합니다.

## API와 인증서 점검

**API 모니터링**에서 항목을 고르고 **점검 설정**을 엽니다. 자동 실행 주기는 1분~7일입니다. 인스턴스의 API 자동 점검도 켜야 예약한 점검이 실행됩니다.

| 점검 사용 | 자동 실행 | 동작 |
| --- | --- | --- |
| 사용 | 사용 | 주기 실행과 수동 재점검 |
| 사용 | 미사용 | 수동 재점검만 가능 |
| 미사용 | 무관 | 실행과 상태 집계에서 제외하고 기존 이력 유지 |

서비스 표시 설정은 이미 수집한 결과에서 표시할 값을 고릅니다. 예를 들어 응답이 `{"data":{"remaining":37}}`이면 경로에 `$.data.remaining`, 단위에 `건`을 입력합니다. SDK 수집 결과는 `details`에서 값을 읽습니다.

**설정 → 인증서 대상 관리**에 프로젝트, 호스트, 포트, SNI 호스트와 주기를 등록합니다. Agent가 직접 TLS 연결을 열어 도메인 일치 여부와 인증서 신뢰 여부를 확인합니다. **인증서 관리**에서 호스트를 선택하면 만료일과 최근 검사 결과를 확인할 수 있습니다.

## 장애 처리

[장애 규칙과 메일 발송](instance-threshold-settings.md)을 설정한 뒤 **장애 관리**에서 미처리 항목을 확인합니다. 발생 당시 수치와 등록 조건을 비교하고 조치 내용이나 오탐 사유를 입력합니다. 상세 화면에서는 발생 전후의 자원 사용률과 점검 결과를 볼 수 있습니다.

## 관리자 비밀번호 재설정

로컬 DB가 실행 중일 때 다음 명령으로 `admin`의 새 비밀번호를 두 번 입력합니다.

```powershell
./scripts/reset-admin-password.ps1
```

명령줄 도구는 8자 미만이거나 두 입력이 다르면 저장하지 않습니다. DB에 저장한 값만 바뀌며 `.env`는 유지됩니다. [웹에서 임시 비밀번호를 바꿀 때](registration.md)는 12자 이상이어야 합니다.

## 백업과 복구

다음 스크립트는 기본 `compose.yaml`의 PostgreSQL을 사용합니다. 별도 배포 환경에서는 백업 대상 DB를 먼저 확인하세요.

```powershell
./scripts/backup-db.ps1
```

`pg_dump`로 만든 백업을 `pg_restore --list`로 검사한 뒤 `backups`에 복사합니다. 백업과 암호화 키는 각각 안전하게 보관하세요.

**복구하면 기존 DB 객체가 교체됩니다.** 현재 DB를 한 번 더 백업하고 Agent만 중지합니다. PostgreSQL은 실행해 둡니다. 아래 파일명은 실제 백업 파일명으로 바꿉니다.

```powershell
./scripts/restore-db.ps1 -File ./backups/hermes-monitor-YYYYMMDD-HHMMSS.dump -ConfirmRestore
```

복구는 단일 트랜잭션으로 실행합니다. 완료 후 Agent를 시작하고 `/actuator/health`와 최근 수집 시각을 확인합니다.

## 검증

- `./scripts/dependency-vulnerability-gate.ps1`로 의존성 취약점을 검사합니다. 결과는 `.run/security/`에 저장됩니다.
- `./scripts/verify.ps1`로 전체 검사를 실행합니다. Java 7·8 호환성 검사에는 각 버전의 실행 환경이 필요합니다.

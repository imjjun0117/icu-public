# API 명세

[중앙 서버 API](../contracts/center-api.openapi.yaml)와 [Collector JSON 스키마](../contracts/)에서 필드와 응답 형식을 확인할 수 있습니다. 수집 연결 절차는 [WSS 설정](collector-wss-deployment.md)을 따릅니다.

인증에 실패하면 `401`, CSRF 검증에 실패하면 `403`을 반환합니다. 인스턴스 토큰은 등록·수정 요청에서만 받습니다. `collection_status`는 Collector 연결과 수집 상태를 나타내며 개별 점검 결과와 구분됩니다.

## 점검 결과

| 필드 | 내용 |
| --- | --- |
| `http` | 인증 정보를 가린 요청·응답 상세. 본문은 최대 4,096자 |
| `details` | SDK가 반환한 값. 최대 32개, 항목당 1,024자 |
| `service_balances` | `GET /api/v1/dashboard`에서 선택한 범위의 서비스 표시 설정과 최근 점검 결과 |

`http`와 `details`는 선택 항목입니다. 대시보드를 열 때는 저장한 결과를 읽으며 외부 API를 호출하지 않습니다.

## API 점검 설정

`PUT /api/v1/api-checks/{projectId}/{instanceId}/{checkId}/settings`

```json
{
  "monitoringEnabled": true,
  "automaticEnabled": true,
  "checkIntervalSeconds": 3600
}
```

세 필드가 모두 필요합니다. 주기는 60~604800초이며 저장에 성공하면 `204`를 반환합니다. 자동 실행이 허용된 상태인지는 조회 응답의 `automatic_allowed`로 확인합니다.

사용 여부만 바꾸려면 같은 경로의 `/settings`를 `/usage`로 바꾸고 `{"enabled":false}` 또는 `{"enabled":true}`를 보냅니다. `GET /api/v1/api-checks?monitoringEnabled=false`로 미사용 항목을 조회할 수 있습니다. 미사용 API를 실행하면 `400 API_CHECK_UNUSED`를 반환합니다.

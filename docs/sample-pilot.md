# 기존 애플리케이션에 시험 적용하기

[샘플 파일](../pilot/sample/)은 WAR에 Collector를 추가하는 예시입니다.

1. [설치 가이드](collector-wss-deployment.md)에 따라 JAR을 추가하고 `web.xml.fragment`에서 필요한 부분을 기존 `web.xml`에 병합합니다.
2. 별도 설정 파일에 32바이트 이상의 임의 토큰과 Agent 주소를 지정합니다.
3. 기존 점검을 유지한 채 읽기 전용임을 확인한 항목부터 켭니다.
4. 기존 결과와 새 결과를 각각 JSON의 `results` 배열로 저장하고 다음 명령으로 비교합니다.

```sh
node tools/shadow-compare.mjs legacy.json agent.json result.json
```

비교 파일에서는 실제 주소, 키와 응답 본문을 제외하세요. 전환 전에는 같은 환경에서 24시간 동안 결과 차이를 확인하세요. [검증 범위](known-limitations.md)

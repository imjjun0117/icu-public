# ICU 로그인과 종합 현황

공개 버전의 라이트 모드 화면입니다. 종합 현황에는 가상 주문 서비스의 데이터를 사용했습니다. 이미지를 누르면 원본 크기로 열립니다.

## 데스크톱 · 1440px

로그인 화면은 왼쪽에 ICU 로고, 오른쪽에 입력란을 배치합니다. 종합 현황에서는 서버 자원과 DB 연결 풀을 왼쪽에서, 최근 한 시간의 요청 분포와 느린 요청을 오른쪽에서 확인합니다.

| 로그인 | 종합 현황 |
| --- | --- |
| [![1440px 로그인](screenshots/redesign/login-1440.png)](screenshots/redesign/login-1440.png) | [![1440px 종합 현황](screenshots/redesign/dashboard-1440.png)](screenshots/redesign/dashboard-1440.png) |

## 태블릿 가로 · 1024px

왼쪽 메뉴와 두 열 구성을 유지합니다. XLog의 요청 수, HTTP 오류, 평균 응답시간, P95 응답시간은 두 줄로 나눠 표시합니다.

| 로그인 | 종합 현황 |
| --- | --- |
| [![1024px 로그인](screenshots/redesign/login-1024.png)](screenshots/redesign/login-1024.png) | [![1024px 종합 현황](screenshots/redesign/dashboard-1024.png)](screenshots/redesign/dashboard-1024.png) |

## 모바일 · 390px

로그인 입력란이 로고 아래로 이동합니다. 종합 현황에서는 상단에서 프로젝트와 인스턴스를 선택한 뒤 **서버 자원 · DB**와 **XLog** 탭을 오갈 수 있습니다.

| 로그인 | 종합 현황 |
| --- | --- |
| [![390px 로그인](screenshots/redesign/login-390.png)](screenshots/redesign/login-390.png) | [![390px 종합 현황](screenshots/redesign/dashboard-390.png)](screenshots/redesign/dashboard-390.png) |

[주요 화면 보기](../README.md#주요-화면) · [대시보드 사용법](project-dashboard-and-log-guide.md) · [공통 UI 사용 기준](../agent/frontend/src/components/ui/README.md)

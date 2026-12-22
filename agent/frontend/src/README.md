# ICU 프론트엔드

화면을 찾을 때는 [App.tsx](./App.tsx)에서 주소를, 설정 안의 메뉴는 [SettingsPage.tsx](./pages/settings/SettingsPage.tsx)에서 확인한다. 화면 전용 컴포넌트, CSS, 테스트는 해당 메뉴의 폴더에 둔다.

## 화면별 시작 파일

| 메뉴 | 시작 파일 | 함께 볼 코드 |
| --- | --- | --- |
| 종합 현황 | [DashboardPage](./pages/dashboard/DashboardPage.tsx) | [서버 자원](./pages/dashboard/InstanceDashboard.tsx) · [장애·API 안내](./pages/dashboard/DashboardAlerts.tsx) · [DB 연결 풀](./pages/dashboard/DashboardPools.tsx) |
| 장애 관리 | [IncidentInbox](./pages/incidents/IncidentInbox.tsx) | [관리대장](./pages/incidents/IncidentLedgerPage.tsx) · [장애 상세](./pages/incidents/IncidentDetailPage.tsx) |
| 자원 현황 | [ResourcesPage](./pages/resources/ResourcesPage.tsx) | [서버 수집 현황](./pages/instances/ServerCollectionPage.tsx) · [인스턴스 상세](./pages/instances/InstanceDetailPage.tsx) |
| API 모니터링 | [ApiMonitoringPage](./pages/api/ApiMonitoringPage.tsx) | [점검 상세](./pages/api/ApiCheckDetail.tsx) · [점검·서비스 설정](./components/checks/) |
| XLog | [XlogPage](./pages/xlog/XlogPage.tsx) | [조회 화면](./pages/xlog/XlogWorkspace.tsx) · [공통 차트·요청 상세·IP 차단](./components/xlog/) |
| 실시간 로그 | [LiveLogsPage](./pages/logs/LiveLogsPage.tsx) | [로그 조회·설정](./components/logs/) |
| 인증서 관리 | [CertificatesPage](./pages/certificates/CertificatesPage.tsx) | [인증서 상세](./pages/certificates/SingleCertificate.tsx) |
| 보안공지 | [NoticesPage](./pages/notices/NoticesPage.tsx) | [목록·상세 스타일](./pages/notices/notices.css) |

## 설정

- [projects](./pages/settings/projects/)에서 프로젝트와 인스턴스를 함께 관리한다. 기존 인스턴스 관리 주소도 이 화면을 연다.
- [rules](./pages/settings/rules/)에서 자원·API·인증서 장애 규칙과 메일 조건을 관리한다. 기존 임계치 편집기는 [thresholds](./pages/settings/thresholds/)에 있다.
- [certificates](./pages/settings/certificates/)에서 인증서 점검 대상을 등록한다. 점검 결과는 [인증서 관리](./pages/certificates/)에 표시한다.
- [access](./pages/settings/access/)에 사용자, 역할·권한, 메뉴 관리를 모았다. [smtp](./pages/settings/smtp/)는 메일 서버 설정, [audit](./pages/settings/audit/)는 변경 이력과 프로젝트별 최근 변경을 담당한다.
- 설정에서 함께 쓰는 [입력 폼](./pages/settings/forms.tsx)과 [유효성 검사](./pages/settings/validation.ts)는 설정 폴더 바로 아래에 둔다.

## 공통 동작

- [DashboardFrame](./components/DashboardFrame.tsx)은 헤더, [WorkspaceLnb](./components/WorkspaceLnb.tsx)는 좌측 메뉴, [ProjectScope](./components/ProjectScope.tsx)는 화면 간 프로젝트 선택을 담당한다.
- 공통 컨트롤과 화면 구성은 [UI 가이드](./components/ui/README.md)를 따른다. 여러 화면에서 쓰는 시계열 차트는 [charts](./components/charts/)에 있다.
- [api.ts](./api.ts)는 서버 요청을 모은다. [generated](./generated/)는 API 명세에서 생성하므로 직접 수정하지 않는다.
- [로그인](./login/)은 [모니터링 앱](./main.tsx)과 별도 진입점을 사용한다.

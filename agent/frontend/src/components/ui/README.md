# 공통 UI 사용 기준

메뉴별 시작 파일과 설정 폴더는 [프론트엔드 구조](../../README.md)에서 확인한다.

## 종합 현황을 기준으로 운영 화면 만들기

운영자가 먼저 확인할 대상과 이상 징후를 위에 놓는다. 같은 시간대의 자원은 한 열에 맞추고, 요청 분포와 느린 요청은 옆에서 함께 읽게 한다. 화면을 새로 만들 때는 [종합 현황](../../pages/dashboard/DashboardPage.tsx)의 배치와 아래 기준을 참고한다.

### 공통 컴포넌트 선택

| 필요한 동작      | 가져올 컴포넌트                                 | 적용 기준                                                                                                 |
| ---------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 조회 범위 선택   | `Form`, `Select`, `Field`                       | 화면 전체에 영향을 주는 프로젝트·인스턴스는 상단에 둔다. 한 패널의 기간은 해당 패널 제목 옆에 둔다.       |
| 제목과 우측 동작 | `Surface`                                       | `title`에 제목이나 상세 링크를, `action`에 기간·보기 전환을 전달한다.                                     |
| 패널 전체 화면   | [ExpandableSurface](./ExpandableSurface.tsx)    | `aria-label`에 패널 이름을 준다. 닫기와 Esc, 버튼으로의 포커스 복귀를 제공한다.                           |
| 보기 전환과 필터 | `Segmented`, `Checkbox`                         | 한 번에 한 가지 보기만 고르면 전자, 여러 조건을 함께 적용하면 후자를 쓴다.                                |
| 수치·시계열      | `UsageMeter`, [MetricChart](../charts/MetricChart.tsx) | 비율은 0~100 단위로 전달한다. 비교 시 공통 시간축, 확대 시 통계와 초기화를 제공한다.                      |
| 상세 열기        | `Link`, `TextButton`, `button.ui-data-row`      | 주소가 바뀌면 링크를 쓴다. 행 전체가 한 가지 동작을 하면 버튼으로 만들고 그 안에 다른 버튼을 넣지 않는다. |

### 적용 예시

[App](../../App.tsx)은 메뉴 권한을 확인한 뒤 요청한 화면만 불러온다. [DashboardFrame](../DashboardFrame.tsx)이 제목, 조회 대상, 수집 상태, 테마 전환과 계정 메뉴를 한 번에 렌더링한다. 페이지에서는 본문과 필요한 동작만 선언한다.

- 기본값인 `scope="instance"`는 프로젝트와 인스턴스를 함께 고른다. 프로젝트 단위 화면은 `scope="project"`, 전체 설정과 보안공지는 `scope="none"`을 쓴다.
- 프로젝트와 인스턴스는 [ProjectScope](../ProjectScope.tsx)와 URL에서 읽는다. 전환 시 초기화해야 하는 편집기나 차트에만 대상 ID를 `key`로 준다.
- 설정 화면은 [SettingsPage](../../pages/settings/SettingsPage.tsx)에서 지연 로딩한다. 기존 주소의 권한과 모바일 읽기 전용 처리를 유지한다.
- 컴포넌트 파일명은 대표 컴포넌트 이름에 맞춘다. 독립 설정 화면은 `ProjectSettingsPage.tsx`처럼, 화면 안에서 쓰는 요소는 `InstanceDrawer.tsx`, `RecentChanges.tsx`처럼 역할을 드러낸다. `Tab`은 실제 탭에만 붙인다.

```tsx
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import ChartPeriodSelect from '../../components/charts/ChartPeriodSelect';
import { ExpandableSurface, PanelLoading } from '../../components/ui';

<DashboardFrame className="resource-page" title="자원 현황" scopeLabel="자원 조회 대상">
  {!project || !instance ? (
    <DashboardScopeState project={project} />
  ) : (
    <ExpandableSurface
      aria-label="서버 자원"
      title="서버 자원"
      action={
        <ChartPeriodSelect id="resources-period" label="조회 기간" value={period} onChange={setPeriod} />
      }
    >
      {resources.isPending ? <PanelLoading label="서버 자원" /> : chart}
    </ExpandableSurface>
  )}
</DashboardFrame>;
```

- 상단 바는 프로젝트·인스턴스 선택, 테마 전환, 계정 메뉴를 제공한다. 화면별 바로가기는 `actions`로 전달한다.
- [ChartPeriodSelect](../charts/ChartPeriodSelect.tsx)의 기간은 [parseChartPeriod](../../utils/chartPeriod.ts)로 읽는다. [useDashboardResources](../../hooks/useDashboardResources.ts)에 조회 권한을 반영한 `enabled`를 전달한다. DB가 필요 없는 탭은 `includePools: false`로 둔다. 표시 문구와 실제 갱신 간격은 `chartRefreshMs`를 공유한다.
- [PageLoading과 PanelLoading](./Loading.tsx)은 첫 조회에만 사용한다. 화면 전체에는 ICU 로고를, 늦게 응답하는 영역에는 해당 영역 안에 작은 표시를 쓴다. 자동 갱신 중에는 기존 내용을 유지한다. 일반 모션에서는 160ms가 지나야 표시하며 동작 줄이기 설정에서는 정지 상태로 보여 준다.

조회, 선택 값과 권한은 패널을 호출하는 쪽에서 관리한다. 전체 화면 전환 시 본문이 다시 마운트되므로 유지할 상태는 `ExpandableSurface` 위에 둔다. 폼 입력처럼 작성 중인 내용이 있는 화면에는 아래의 `FormDialog`를 사용한다.

### 크기와 색상

| 항목                                     | 기준                                                                                                           |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 화면 제목 · 패널 제목 · 본문 · 보조 정보 | 17 · 14 · 12 · 11px. 수치는 18px 안팎으로 두고 자릿수 폭을 통일한다.                                           |
| 간격                                     | 패널 사이 `--gap` 12px, 좌우 안쪽 여백 `--pad` 14~20px, 헤더 최소 높이 `--heading` 42px                        |
| 표면                                     | `--canvas` 배경, `--rail` 탐색 영역, `--panel` 본문, `--line` 1px 경계, 모서리 8px                             |
| 글자와 상태                              | `--ink` 본문, `--muted` 보조 정보, `--accent` 포커스, `--highlight` 선택, `--ok` 정상, `--alert` 주의          |
| 차트                                     | [chartBlue](./chartPalette.ts)의 테마별 파란색을 공유한다. XLog에서는 원과 마름모로 HTTP 응답 그룹을 구별한다. |
| 입력과 행                                | 기본 선택 상자 30px, 목록 행 최소 34px. 터치 환경의 목록 행은 최소 44px로 넓힌다.                              |

라이트·다크 색상, 포커스와 전환 속도는 [compact.css](./compact.css)에서 바꾼다. 상단 바와 바깥 여백은 [dashboard-layout.css](../dashboard-layout.css)에서 정한다. 패널의 열 수와 폭, 모바일 전환점은 [dashboard.css](../../pages/dashboard/dashboard.css)처럼 페이지에서 정한다. 아이콘은 탐색, 경고, 전체 화면 등 동작을 구분할 때 사용한다. 단위와 상태는 글자로도 표시한다.

### 적용 전 확인

- 왼쪽 메뉴는 모든 화면에서 `WorkspaceLnb` 규격을 따른다. 화면 폭 992·1200·1600px부터 메뉴 폭은 각각 156·176·184px, 글자는 12·13·14px, 행 높이는 34·38·38px이다. 접으면 64px이며 991px 이하는 서랍 메뉴를 쓴다.

- 공통 헤더의 프로젝트·인스턴스 검색에는 `ScopeSelect`를 사용한다. `UiProvider`에서 포털에 열리는 선택 목록까지 공통 스타일을 적용한다.

- 종합 현황에서 외부 서비스는 `ServiceInfoCard`의 `embedded`로 표시한다. 발송 예상 건수가 있으면 잔액과 예상 건수를, 그 외에는 앞의 네 항목을 요약한다. 상세에 전체 값과 임계값을 두고 API 점검과 서비스 정보의 경고를 구분한다.
- 1800px 이상에서는 제목 18px, 패널 제목 15px, 본문 13px, 보조 정보 12px로 구분하고 본문은 좌우 16~28px 여백을 두고 남은 폭을 모두 사용한다.
- 상세 펼치기와 자원 확대 등 사용자가 선택한 전환에만 120~160ms로 움직임을 준다. 자동 갱신 때는 애니메이션을 반복하지 않는다. `prefers-reduced-motion: reduce`에서는 전환 동작을 생략한다.
- 992px 이상에서 좌우 패널 상단과 하단, 자원 차트 시작점, 표의 열을 맞춘다. 991px 이하에서는 자원·DB와 XLog를 전환한다. 한쪽만 볼 권한이 있으면 전환기를 숨긴다.
- API 점검 실패는 각 API의 마지막 점검 결과다. HTTP 오류 수, 규칙 감지, 수집 중단과 구분한다. 원인을 추측하지 않고 해당 점검으로 연결한다.
- 0, 미수집, 조회 실패, 마지막 정상 데이터, 권한 없음은 별개로 표시한다. 종합 현황의 디스크 수치와 차트에는 첫 볼륨을 사용하고, 상세 링크에서 같은 볼륨을 연다. 다른 볼륨은 자원 현황에서 선택한다.
- XLog 요약은 전체 조회 구간을 유지한다. ‘1초 이하’와 ‘오류만’은 분포와 목록에, ‘최근 15분’은 목록에 적용한다. 전체 분포는 로그 축이며 1ms 이하는 한 높이에 표시한다. 상세 값은 원래 시간을 사용한다.
- 라이트·다크, 좁은 화면, 긴 경로, 키보드 확대와 닫기, 모션 줄이기를 확인한다. [화면 회귀 테스트](../../../e2e/dashboard-layout.spec.ts)는 390~2560px에서 정렬과 주요 동작을 검사한다.

## 기본 컨트롤과 폼

화면에서는 `components/ui`에서 컨트롤을 가져온다. `UiProvider`가 테마·한국어·드롭다운 화살표·열린 메뉴 스타일을 적용한다. 화면마다 Provider나 화살표를 다시 만들지 않는다.

```tsx
import { Button, Field, Input, PageTitle, Select, Toolbar } from '../../components/ui';

<PageTitle title="대상 관리" description="등록한 대상을 관리합니다." />
<Toolbar aria-label="대상 필터">
  <Field id="target-status" label="상태">
    <Select options={statusOptions} value={status} onChange={setStatus} />
  </Field>
  <Button intent="primary" onClick={openRegistration}>등록</Button>
</Toolbar>
```

- 기본 컨트롤: `Button`, `Input`, `Select`는 Ant Design의 기존 속성·ref를 유지한다. `InputNumber`, `Checkbox`, `Switch`, `Radio`, `Form`, `Pagination`은 같은 진입점에서 제공한다. 다른 Ant 컴포넌트와 타입은 라이브러리에서 직접 가져온다.
- 버튼: `intent`로 `primary`, `secondary`, `soft`, `danger`, `text`, `dangerText`를 지정한다. 명시한 Ant 속성이 우선한다. 직접 그린 표·차트의 작은 동작은 `TextButton`을 사용한다.
- 필드: `Field`가 라벨과 입력 ID, 설명의 `aria-describedby`를 연결한다. 기존 설명 ID를 보존하고 중복을 제거한다.
- 조합: `PageTitle`, `Toolbar`, `Surface`, `UsageMeter`로 제목·필터·카드·사용률을 구성한다. 화면 CSS는 열 수·간격·반응형 배치를 담당한다.
- 모달: 일반 등록·수정은 `FormDialog`, ProForm처럼 자체 폼이 있는 화면은 `Dialog`로 외형을 공유한다. `busy` 상태에서는 닫기를 막는다. `FormDialog`는 처리 중·제출 불가·읽기 전용 상태의 제출을 차단한다.
- 업무 로직: API 조회, 권한 판정, 저장, 검증 메시지는 페이지나 도메인 컴포넌트에 둔다. `SettingsDialog`는 권한과 오류를 `FormDialog`에 전달하는 어댑터다. 장애 규칙 편집기처럼 구조가 다른 업무 화면은 전용 컴포넌트를 유지한다.

공통 외형은 `controls.css`, `patterns.css`, `forms.css`, `styles/ui.css`에서 관리한다. 페이지에서 버튼 중앙 정렬이나 화살표 위치를 덮어쓰지 않는다. 변경 후 format·lint, 관련 Vitest와 `npx playwright test -c playwright.ui.config.ts`로 동작·정렬을 확인한다.

`PageNavigation`은 1부터 시작하는 `page`, `pageCount`, `onChange`를 받아 최대 10개 번호를 표시한다. 단일 화살표는 한 페이지, 이중 화살표는 10페이지 묶음을 이동한다. 데이터 조회·페이지 크기 선택·URL 반영은 호출 화면에서 처리한다.

목록 필터는 `TabButton`에 `aria-pressed`와 필요할 때만 `count`를 전달한다. 현재 경로를 가리키는 탭에는 `aria-current="page"`를 사용한다.

자원 비교 화면에서 항목 이름을 누르면 해당 차트를 확대한다. 마우스를 올리거나 키보드 포커스를 옮기면 상세 링크가 나타난다. 터치 환경에서는 링크를 항상 표시한다. 공통 로딩 아이콘은 보조 기술에서 숨겨 버튼 이름을 유지한다.

조회 실패 시 `Failure`는 현재 화면에서 실패한 쿼리만 다시 실행한다. 잘못된 ID처럼 다시 요청해도 바뀌지 않는 오류는 `retryable={false}`로 표시한다.

모바일 입력 글꼴 하한은 `public/assets/mobile-input.css`에서 관리한다. SPA와 기본 로그인 HTML이 같은 파일을 로드하므로 포털 검색창과 React 번들이 없는 기본 폼에도 적용된다. 페이지별 글꼴보다 입력 하한을 우선하며 viewport 확대 제한은 추가하지 않는다.

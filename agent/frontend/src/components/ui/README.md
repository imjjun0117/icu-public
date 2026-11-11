# 공통 UI 사용 기준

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

반투명 화면은 `UiProvider surface="glass"`와 상위 `ui-glass` 클래스를 함께 사용한다. `public/assets/glass.css`가 `Surface` 카드·입력·드롭다운 표면과 포털 메뉴를 공유한다. 로그인 기본 HTML도 같은 CSS를 로드하므로 React 번들이 실패해도 외형과 기본 인증 폼을 유지한다. 내부 메뉴는 App의 공통 Provider와 배경을 사용한다. `styles/workspace-glass.css`가 카드·표·버튼·모달·드로어의 표면을 통일하고 페이지 CSS는 배치를 담당한다.

종합현황 자원 카드의 상세와 초기화는 `MetricChart`의 `ui-metric__actions` 안에서 함께 정렬한다. 상세는 60×28px, 초기화는 32×28px이며 간격은 8px이다. 초기화는 아이콘과 접근성 이름을 유지한다. 공통 로딩 아이콘은 보조 기술에서 숨겨 버튼 이름을 유지한다.

`AuroraBackground`는 프레임 내부에서 잘리는 정적 배경이다. `Disclosure`는 모바일에서 제목·현재 값을 유지하고 상세 영역만 접거나 펼친다. 데스크톱에서는 상세 영역을 항상 표시한다. 데이터 조회와 수치 계산은 호출 화면에서 처리한다.

모바일 입력 글꼴 하한은 `public/assets/mobile-input.css`에서 관리한다. SPA와 기본 로그인 HTML이 같은 파일을 로드하므로 포털 검색창과 React 번들이 없는 기본 폼에도 적용된다. 페이지별 글꼴보다 입력 하한을 우선하며 viewport 확대 제한은 추가하지 않는다.

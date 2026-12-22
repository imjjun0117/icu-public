import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import DashboardPage from './DashboardPage';

const state = vi.hoisted(() => ({
  causes: [] as Array<Record<string, unknown>>,
  ruleMatches: [] as Array<Record<string, unknown>>,
}));
vi.mock('../../components/ProjectScope', () => ({
  useProjectScope: () => ({ project: 'alpha' }),
  ProjectSelector: () => null,
}));
vi.mock('../../components/InstanceScope', () => ({ default: () => null }));
vi.mock('../../api', () => ({
  getSession: async () => ({ username: 'tester', role: 'ADMIN' }),
  getDashboard: vi.fn(async () => ({
    projects: [{ project_id: 'alpha', display_name: 'Alpha', status: 'WARN', instances: [] }],
    failed_api_count: 1,
    expiring_certificate_count: 1,
    history: { resources: [], api: [] },
    status_causes: state.causes,
    rule_matches: state.ruleMatches,
  })),
  getResources: vi.fn(),
  getIncidents: vi.fn(async () => ({ items: [], page: 0, size: 50, total: 0 })),
}));
vi.mock('../../components/charts/MetricChart', () => ({
  default: () => <div />,
  metricSeriesStyle: () => ({ color: '#0072B2', borderStyle: 'solid' }),
}));

afterEach(() => {
  cleanup();
  state.causes = [];
  state.ruleMatches = [];
});
function cause(overrides: Record<string, unknown>) {
  return {
    project_id: 'alpha',
    instance_id: 'prod',
    kind: 'CHECK',
    status: 'WARN',
    metric_key: null,
    check_category: 'API',
    subject_id: 'check-1',
    subject_name: 'Checkout',
    value: null,
    warning_value: null,
    critical_value: null,
    result_code: null,
    observed_at: null,
    ...overrides,
  };
}
function view() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/?project=alpha&instance=prod']}>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

test('status alerts are links to the corresponding filtered detail lists', async () => {
  view();
  expect(await screen.findByRole('link', { name: /^실패 API/ })).toHaveAttribute(
    'href',
    '/api-monitoring?project=alpha&instance=prod&status=DOWN&usage=used',
  );
  expect(screen.getByRole('link', { name: /^만료 예정 인증서/ })).toHaveAttribute(
    'href',
    '/certificates?project=alpha&instance=prod&expiry=soon',
  );
});

test('확인 필요에는 등록 규칙에 걸린 선택 인스턴스 항목만 표시', async () => {
  state.causes = [
    cause({ kind: 'COLLECTION', subject_name: '수집 지연' }),
    cause({ subject_name: '규칙 없는 API 실패', status: 'DOWN' }),
  ];
  state.ruleMatches = [
    cause({ metric_key: 'API_LATENCY_MS', value: 650, warning_value: 500, critical_value: 800 }),
    cause({ instance_id: 'other', subject_name: '다른 인스턴스' }),
  ];
  view();
  const issues = await screen.findByRole('region', { name: '상태 이상 목록' });
  expect(within(issues).getAllByRole('link')).toHaveLength(1);
  expect(within(issues).getByText('Checkout 650ms (경고 500ms, 위험 800ms)')).toBeVisible();
});

test('last API failures link to the exact check and exclude other scopes and warnings', async () => {
  state.causes = [
    cause({ status: 'DOWN', result_code: 'HTTP_TIMEOUT' }),
    cause({ status: 'WARN', subject_name: '경고 API' }),
    cause({ status: 'DOWN', instance_id: 'other', subject_name: '외부 API' }),
  ];
  view();
  const row = await screen.findByRole('region', { name: '마지막 API 점검 실패' });
  expect(row).toHaveTextContent('마지막 점검 기준');
  expect(within(row).getAllByRole('link')).toHaveLength(2);
  expect(within(row).getByRole('link', { name: /Checkout/ })).toHaveAttribute(
    'href',
    '/api-monitoring?project=alpha&instance=prod&check=check-1',
  );
});

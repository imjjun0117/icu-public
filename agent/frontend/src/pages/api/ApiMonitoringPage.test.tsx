import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  getApiChecks,
  getInstances,
  getProjects,
  saveApiCheckUsage,
  type ApiCheck,
} from '../../api';
import { Check, Status, ServiceMetric } from '../../generated';
import { selectOption } from '../../test-select';
import { ProjectScopeProvider } from '../../components/ProjectScope';
import ApiMonitoringPage from './ApiMonitoringPage';

vi.mock('../../api', () => ({
  getApiChecks: vi.fn(),
  getSession: vi.fn().mockResolvedValue(null),
  getInstances: vi.fn(),
  getProjects: vi.fn(),
  saveApiCheckUsage: vi.fn(),
  saveCheckSettings: vi.fn(),
  saveServiceProfile: vi.fn(),
  runApiCheck: vi.fn(),
}));
vi.mock('../../components/charts/chartEngine', () => ({
  createMetricChart: () => ({ dispose: vi.fn(), resize: vi.fn() }),
}));
let checks: ApiCheck[];
beforeEach(() => {
  vi.clearAllMocks();
  const base: ApiCheck = {
    project_id: 'market',
    instance_id: 'dev',
    check_id: 'partner',
    name: 'Partner API',
    category: Check.category.API,
    direction: 'EXTERNAL',
    status: Status.DOWN,
    duration_ms: 2000,
    result_code: 'HTTP_TIMEOUT',
    message: 'HTTP_TIMEOUT',
    checked_at: '2026-10-03T12:00:00Z',
    monitoring_enabled: true,
    history: [],
  };
  checks = [base, { ...base, check_id: 'unused', name: 'Unused API', monitoring_enabled: false }];
  const page = { page: 0, size: 200, total: 1 };
  const project = {
    project_id: 'market',
    display_name: 'Market',
    enabled: true,
    status: Status.UP,
    last_seen_at: null,
  };
  vi.mocked(getProjects).mockResolvedValue({
    ...page,
    items: [{ ...project, total_instances: 1, up_instances: 1 }],
  });
  vi.mocked(getInstances).mockResolvedValue({
    ...page,
    items: [
      {
        ...project,
        instance_id: 'dev',
        display_name: 'Development',
        environment: 'dev',
        host_name: null,
        agent_base_url: 'https://dev.example.org',
        api_checks_enabled: true,
        poll_interval_seconds: 5,
        system_cpu_ratio: null,
        heap_ratio: null,
        db_pool: null,
        internal_checks: null,
      },
    ],
  });
  vi.mocked(getApiChecks).mockImplementation(async (filters) => {
    const items = checks
      .filter((check) =>
        filters.usage === 'used'
          ? check.monitoring_enabled
          : filters.usage === 'unused'
            ? !check.monitoring_enabled
            : true,
      )
      .map((check) => ({ ...check }));
    return { items, page: 0, size: 200, total: items.length };
  });
  vi.mocked(saveApiCheckUsage).mockImplementation(async (check, enabled) => {
    checks = checks.map((row) =>
      row.check_id === check.check_id ? { ...row, monitoring_enabled: enabled } : row,
    );
  });
});
afterEach(cleanup);
function show(path = '/api-monitoring') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ProjectScopeProvider>
          <ApiMonitoringPage />
        </ProjectScopeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

test('API results show status tabs and operable filters', async () => {
  show('/api-monitoring?status=DOWN&usage=used');
  const result = await screen.findByRole('button', { name: 'Partner API' });
  expect(result.closest('.api-check-table')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: 'API 점검 목록' })).toBeInTheDocument();
  await selectOption(screen.getByRole('combobox', { name: '사용 여부 필터' }), '미사용 API');
  await waitFor(() =>
    expect(getApiChecks).toHaveBeenLastCalledWith(expect.objectContaining({ usage: 'unused' })),
  );
});

test('failed refresh keeps prior API results with a warning and retry', async () => {
  const client = show();
  expect(await screen.findByRole('button', { name: 'Partner API' })).toBeVisible();
  vi.mocked(getApiChecks).mockRejectedValue(new Error('Network unavailable'));
  await client.invalidateQueries({ queryKey: ['api-checks'] });
  expect(await screen.findByText('갱신에 실패해 이전 데이터를 표시합니다.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Partner API' })).toBeVisible();
  vi.mocked(getApiChecks).mockResolvedValue({
    items: checks,
    page: 0,
    size: 200,
    total: checks.length,
  });
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  await waitFor(() =>
    expect(screen.queryByText('갱신에 실패해 이전 데이터를 표시합니다.')).not.toBeInTheDocument(),
  );
});

test('failed API summary link applies DOWN and used filters on entry', async () => {
  show('/api-monitoring?status=DOWN&usage=used');
  await waitFor(() =>
    expect(getApiChecks).toHaveBeenCalledWith(expect.objectContaining({ usage: 'used' })),
  );
  expect(await screen.findByRole('button', { name: 'Partner API' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Unused API' })).not.toBeInTheDocument();
});

test('filter reset returns from a dashboard failure filter to all APIs', async () => {
  show('/api-monitoring?status=DOWN&usage=used');
  expect(await screen.findByRole('button', { name: 'Partner API' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '필터 초기화' }));
  expect(await screen.findByRole('button', { name: 'Unused API' })).toBeVisible();
  await waitFor(() =>
    expect(getApiChecks).toHaveBeenLastCalledWith({
      project: 'market',
      instance: 'dev',
      direction: '',
      name: '',
      usage: '',
    }),
  );
  expect(screen.queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument();
});

test('dashboard link filters the target instance and opens balance details once', async () => {
  checks.push({
    ...checks[0],
    check_id: 'other-message-vendor',
    name: '다른 문자 업체',
    service_info: {
      title: '다른 문자 업체',
      description: '',
      dashboard: true,
      status: Status.UP,
      collected: 1,
      metrics: [
        {
          key: 'sms_count',
          label: 'SMS 발송 가능 건수',
          value: 10,
          unit: '건',
          status: Status.UP,
          kind: ServiceMetric.kind.NUMBER,
          direction: ServiceMetric.direction.LOW,
          warning: null,
          critical: null,
        },
      ],
    },
  });
  show('/api-monitoring?project=market&instance=dev&check=other-message-vendor');
  expect(await screen.findByRole('region', { name: 'API 점검 상세' })).toBeVisible();
  expect(getApiChecks).toHaveBeenCalledWith(
    expect.objectContaining({ project: 'market', instance: 'dev' }),
  );
  expect(screen.getAllByText('SMS 발송 가능 건수')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Partner API' }));
  expect(screen.getByRole('heading', { name: 'Partner API' })).toBeVisible();
});
test('switches an API to unused and retains historical details without allowing manual runs', async () => {
  show();
  fireEvent.click(await screen.findByText('사용 여부'));
  fireEvent.click(screen.getByRole('button', { name: 'Partner API 미사용으로 전환' }));
  await screen.findByRole('button', { name: 'Partner API 사용으로 전환' });
  expect(saveApiCheckUsage).toHaveBeenCalledWith(
    expect.objectContaining({ check_id: 'partner', instance_id: 'dev' }),
    false,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Partner API' }));
  expect(await screen.findByText('마지막 점검 결과')).toBeVisible();
  expect(screen.getByRole('button', { name: '재점검' })).toBeDisabled();
  expect(screen.getAllByText('HTTP_TIMEOUT').length).toBeGreaterThan(0);
});
test('usage filters allow finding and reactivating unused APIs', async () => {
  show();
  await screen.findByRole('button', { name: 'Partner API' });
  await selectOption(screen.getByLabelText('사용 여부 필터'), '미사용 API');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Partner API' })).toBeNull());
  fireEvent.click(await screen.findByText('사용 여부'));
  fireEvent.click(screen.getByRole('button', { name: 'Unused API 사용으로 전환' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Unused API' })).toBeNull());
  expect(saveApiCheckUsage).toHaveBeenCalledWith(
    expect.objectContaining({ check_id: 'unused' }),
    true,
  );
  await selectOption(screen.getByLabelText('사용 여부 필터'), '사용 API');
  fireEvent.click(await screen.findByRole('button', { name: 'Unused API' }));
  fireEvent.click(await screen.findByText('사용 여부'));
  await screen.findByRole('button', { name: 'Unused API 미사용으로 전환' });
});
test('first failed check shows its service information immediately', async () => {
  checks[0].service_info = {
    title: '팝빌',
    description: '',
    dashboard: true,
    status: Status.UP,
    collected: 0,
    metrics: [],
  };
  show();
  const api = await screen.findByRole('button', { name: 'Partner API' });
  expect(screen.getByRole('region', { name: /서비스 정보 · 팝빌/ })).toBeVisible();
  fireEvent.click(api);
  expect(await screen.findByRole('region', { name: /서비스 정보 · 팝빌/ })).toBeVisible();
});

test('vendor cards appear after entering the owning project scope', async () => {
  checks[0].service_info = {
    title: '팝빌',
    description: '',
    dashboard: true,
    status: Status.UP,
    collected: 0,
    metrics: [],
  };
  show('/api-monitoring?project=market');
  fireEvent.click(await screen.findByRole('button', { name: 'Partner API' }));
  expect(await screen.findByRole('region', { name: /서비스 정보 · 팝빌/ })).toBeVisible();
});

test('failed updates leave usage unchanged and explain the failure', async () => {
  vi.mocked(saveApiCheckUsage).mockRejectedValueOnce(new Error('unavailable'));
  show();
  fireEvent.click(await screen.findByText('사용 여부'));
  fireEvent.click(screen.getByRole('button', { name: 'Partner API 미사용으로 전환' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('사용 여부를 저장하지 못했습니다');
  expect(screen.getByRole('alert')).toHaveClass('ant-alert');
  expect(screen.getByRole('button', { name: 'Partner API 미사용으로 전환' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Partner API 사용으로 전환' })).toBeNull();
});

test('failure tab excludes disabled checks and selects failures before healthy checks', async () => {
  checks.unshift({ ...checks[0], check_id: 'healthy', status: Status.UP, name: 'Healthy' });
  show();
  expect(await screen.findByRole('heading', { name: 'Partner API' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /실패\s*1/ }));
  expect(screen.queryByRole('button', { name: 'Healthy' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Unused API' })).toBeNull();
});

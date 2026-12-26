import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  getApiChecks,
  getInstances,
  getProjects,
  runApiCheck,
  saveApiCheckUsage,
  type ApiCheck,
} from '../../api';
import { CancelablePromise, DefaultService, Check, Status, ServiceMetric } from '../../generated';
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
  createMetricChart: () => ({ dispose: vi.fn(), resize: vi.fn(), on: vi.fn(), setOption: vi.fn() }),
}));
configure({ asyncUtilTimeout: 15_000 });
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
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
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
  expect(screen.getByRole('table', { name: '점검 목록' })).toBeInTheDocument();
  await selectOption(screen.getByRole('combobox', { name: '사용 여부 필터' }), '미사용 항목');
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
  expect(await screen.findByRole('region', { name: '점검 상세' })).toBeVisible();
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
  expect(screen.getByRole('button', { name: '실행' })).toBeDisabled();
  expect(screen.getAllByText('HTTP_TIMEOUT').length).toBeGreaterThan(0);
});
test('usage filters allow finding and reactivating unused APIs', async () => {
  show();
  await screen.findByRole('button', { name: 'Partner API' });
  await selectOption(screen.getByLabelText('사용 여부 필터'), '미사용 항목');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Partner API' })).toBeNull());
  fireEvent.click(await screen.findByText('사용 여부'));
  fireEvent.click(screen.getByRole('button', { name: 'Unused API 사용으로 전환' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Unused API' })).toBeNull());
  expect(saveApiCheckUsage).toHaveBeenCalledWith(
    expect.objectContaining({ check_id: 'unused' }),
    true,
  );
  await selectOption(screen.getByLabelText('사용 여부 필터'), '사용 항목');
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

test('미수집 점검은 설정된 유형을 쓰고 HTTP 메소드만 이름 뒤에 표시한다', async () => {
  checks = ['POST', 'DIRECTORY', 'TCP', 'SDK', 'FILE', 'HEAD'].map((method, i) => ({
    ...checks[0],
    name: '점검' + i,
    check_id: 'check' + i,
    check_method: method,
    check_url: i === 0 ? 'https://api.example/status' : null,
    check_codes: i === 0 ? '200-399' : null,
    status: Status.UNKNOWN,
    checked_at: null,
    duration_ms: null,
    result_code: null,
    message: null,
  }));
  show();
  expect(await screen.findByText('아직 실행한 점검이 없습니다.')).toBeVisible();
  expect(screen.getByText('https://api.example/status')).toBeVisible();
  expect(screen.getByText('HTTP 200-399')).toBeVisible();
  expect(screen.getByText('실제 응답').nextElementSibling).toHaveTextContent('—');
  expect(screen.getByLabelText('응답 시간 조회 기간')).toBeInTheDocument();
  expect(screen.getByText('점검 이력')).toBeVisible();
  expect(screen.getByRole('button', { name: '응답 원문' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: '요청 정보' }));
  expect(screen.getByText('실행 후 요청 정보를 확인할 수 있습니다.')).toBeVisible();
  for (const [i, check] of checks.entries()) {
    const row = screen.getByRole('button', { name: check.name }).closest('tr')!;
    expect(row.querySelector('svg')).toBeTruthy();
    expect(row.querySelector('button')!.textContent).toBe(
      check.name + (i === 0 ? 'POST' : i === 5 ? 'HEAD' : ''),
    );
  }
  expect(screen.getByRole('button', { name: '실행' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: '점검1' }));
  expect(screen.queryByText('응답 원문')).not.toBeInTheDocument();
  expect(screen.queryByText('정상 기준')).not.toBeInTheDocument();
});

test('빈 인스턴스도 목록을 유지하고 상세 영역에서 등록을 취소할 수 있다', async () => {
  checks = [];
  const origins = vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([]);
  show();
  await screen.findByText('등록된 점검이 없습니다.');
  fireEvent.click(screen.getByRole('button', { name: '등록' }));
  expect(await screen.findByLabelText('요청 URL')).toBeVisible();
  expect(screen.getByText('등록된 점검이 없습니다.')).toBeVisible();
  fireEvent.click(screen.getByText('취소'));
  expect(screen.queryByLabelText('요청 URL')).toBeNull();
  origins.mockRestore();
});
test('수정 중 등록으로 이동할 때 입력을 버리기 전에 확인한다', async () => {
  const origins = vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([]);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  checks = [{ ...checks[0], check_method: 'SDK' }];
  show();
  fireEvent.click(await screen.findByRole('button', { name: '수정' }));
  const register = screen.getByRole('button', { name: '등록' });
  expect(register).toBeEnabled();
  fireEvent.click(await screen.findByRole('switch', { name: '점검 사용' }));
  fireEvent.click(register);
  expect(screen.getByRole('switch', { name: '점검 사용' })).not.toBeChecked();
  fireEvent.click(register);
  expect(await screen.findByLabelText('점검 이름')).toHaveValue('');
  expect(confirm).toHaveBeenCalledTimes(2);
  confirm.mockRestore();
  origins.mockRestore();
});

test('프로젝트 전용은 사용 여부와 자동 주기만 수정한다', async () => {
  checks = [{ ...checks[0], check_method: 'SDK' }];
  show();
  fireEvent.click(await screen.findByRole('button', { name: '수정' }));
  expect(await screen.findByRole('switch', { name: '점검 사용' })).toBeVisible();
  expect(screen.queryByLabelText('요청 URL')).toBeNull();
  expect(screen.queryByLabelText('점검 삭제')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /프로젝트 전용/ }));
  expect(screen.queryByRole('button', { name: 'Partner API' })).toBeNull();
});

test('보관하지 않는 수동 응답은 실행한 상세 화면에서만 표시한다', async () => {
  const time = new Date().toISOString();
  checks[0] = { ...checks[0], managed: true, check_method: 'GET', http: { status_code: 200 } };
  vi.mocked(runApiCheck).mockImplementationOnce(() => {
    checks[0] = { ...checks[0], checked_at: time, status: Status.UP };
    return new CancelablePromise((resolve) =>
      resolve({ checked_at: time, response_body: 'only-this-run', response_body_truncated: true }),
    );
  });
  const client = show();
  fireEvent.click(await screen.findByRole('button', { name: '요청 정보' }));
  fireEvent.click(screen.getByRole('button', { name: '실행' }));
  expect(await screen.findByText('only-this-run')).toBeVisible();
  expect(screen.getByText(/일부만 표시/)).toBeVisible();
  expect(runApiCheck).toHaveBeenCalledExactlyOnceWith('market', 'dev', 'partner', true);
  expect(JSON.stringify(client.getQueriesData({ queryKey: ['api-checks'] }))).not.toContain(
    'only-this-run',
  );
  expect(
    client
      .getMutationCache()
      .getAll()
      .every((m) => m.state.data == null),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Unused API' }));
  fireEvent.click(screen.getByRole('button', { name: 'Partner API' }));
  expect(screen.queryByText('only-this-run')).toBeNull();
  expect(screen.getByText(/저장된 응답 본문이 없습니다/)).toBeVisible();
});

test('다음 점검 결과에는 이전 수동 실행의 본문을 표시하지 않는다', async () => {
  const time = new Date().toISOString();
  checks[0] = { ...checks[0], managed: true, check_method: 'POST', http: { status_code: 200 } };
  vi.mocked(runApiCheck).mockImplementationOnce(() => {
    checks[0] = { ...checks[0], checked_at: time };
    return new CancelablePromise((resolve) =>
      resolve({ checked_at: time, response_body: 'manual-only', response_body_truncated: false }),
    );
  });
  const client = show();
  fireEvent.click(await screen.findByRole('button', { name: '실행' }));
  expect(await screen.findByText('manual-only')).toBeVisible();
  checks[0] = { ...checks[0], checked_at: new Date(Date.parse(time) + 60000).toISOString() };
  await client.invalidateQueries({ queryKey: ['api-checks'] });
  expect(await screen.findByText(/저장된 응답 본문이 없습니다/)).toBeVisible();
  expect(screen.queryByText('manual-only')).toBeNull();
});

test('이력을 직접 선택할 때만 해당 시각의 보관된 본문을 조회한다', async () => {
  const before = new Date(Date.now() - 60000).toISOString();
  const load = vi
    .spyOn(DefaultService, 'getCheckResponse')
    .mockResolvedValue({ body: 'saved-response' });
  checks = [
    {
      ...checks[0],
      managed: true,
      check_method: 'GET',
      checked_at: new Date().toISOString(),
      http: { status_code: 200, response_body: 'latest-response' },
      history: [
        { checked_at: before, status: Status.DOWN, result_code: 'HTTP_503', duration_ms: 32 },
      ],
    },
  ];
  show();
  await screen.findByText('latest-response');
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /503/ }));
  expect(await screen.findByText('saved-response')).toBeVisible();
  expect(load).toHaveBeenCalledWith({
    projectId: 'market',
    instanceId: 'dev',
    checkId: 'partner',
    checkedAt: before,
  });
  load.mockRestore();
});

test('등록을 저장하면 같은 인스턴스의 새 점검 상세로 돌아간다', async () => {
  const origin = 'https://api.example.com';
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([origin]);
  const save = vi.spyOn(DefaultService, 'saveApiRequest').mockImplementation(({ requestBody }) => {
    checks.push({
      ...checks[0],
      name: requestBody.name,
      managed: true,
      check_id: 'new-check',
      check_method: 'GET',
    });
    return new CancelablePromise((resolve) =>
      resolve({ ...requestBody, id: 'new-check', revision: 1 }),
    );
  });
  show();
  await screen.findByRole('button', { name: 'Partner API' });
  fireEvent.click(screen.getByRole('button', { name: '등록' }));
  fireEvent.change(await screen.findByLabelText('점검 이름'), { target: { value: '신규 조회' } });
  fireEvent.change(screen.getByLabelText('요청 URL'), { target: { value: origin + '/test' } });
  const submit = screen.getByRole('button', { name: '저장' });
  await waitFor(() => expect(submit).toBeEnabled());
  fireEvent.click(submit);
  expect(await screen.findByRole('heading', { name: '신규 조회' })).toBeVisible();
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      projectId: 'market',
      instanceId: 'dev',
      requestBody: expect.objectContaining({ codes: '200-299', automatic: false }),
    }),
  );
});

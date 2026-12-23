import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { CancelablePromise, DefaultService, type XlogPage } from '../../generated';
import XlogOverview from './XlogOverview';
import { PermissionContext } from '../PermissionContext';
import type { XlogItem, XlogZoom } from './XlogChart';

function mockXlog(data: XlogPage) {
  vi.spyOn(DefaultService, 'getXlogRows').mockImplementation(
    ({ ids, page = 0, size = 20 }) =>
      new CancelablePromise((resolve) =>
        resolve(
          ids
            ? data.items.filter((row) => ids.split(',').includes(String(row.id)))
            : data.items.slice(page * size, (page + 1) * size),
        ),
      ),
  );
  return vi.spyOn(DefaultService, 'getXlog').mockImplementation(
    () =>
      new CancelablePromise((resolve) =>
        resolve({
          ...data,
          items: [],
          points: data.items.map(({ id, payload: p }) => [
            id,
            p.started_at,
            p.duration_ms,
            p.status,
          ]),
        }),
      ),
  );
}

const { chartProps } = vi.hoisted(() => ({ chartProps: vi.fn() }));
vi.mock('./XlogChart', () => ({
  default: (props: {
    items: XlogItem[];
    zoom?: XlogZoom;
    onZoomChange?: (zoom?: XlogZoom) => void;
  }) => {
    chartProps(props);
    return <div role="img" aria-label="XLog 요청 응답시간 분포 차트" />;
  },
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  chartProps.mockClear();
});

test('loads six slow requests and fetches a different point only when clicked', async () => {
  const now = Date.now();
  mockXlog({
    window_start: now - 3_600_000,
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 8, errors: 0, average_ms: 45, p95_ms: 77 },
    items: Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      project_id: 'sample',
      instance_id: 'prod',
      project_name: 'Sample',
      instance_name: 'Prod',
      received_at: new Date(now).toISOString(),
      payload: {
        started_at: now - index,
        duration_ms: (index + 1) * 10,
        method: 'GET',
        path: '/request/' + (index + 1),
        client_ip: '203.0.113.1',
        status: 200,
      },
    })),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview project="sample" instance="prod" compact />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const scope = { project: 'sample', instance: 'prod' };
  await waitFor(() =>
    expect(DefaultService.getXlogRows).toHaveBeenCalledWith({
      ...scope,
      ids: '8,7,6,5,4,3',
    }),
  );
  expect(DefaultService.getXlogRows).toHaveBeenCalledTimes(1);
  const { items, onSelect } = chartProps.mock.lastCall![0];
  expect(items[0].payload.path).toBeUndefined();
  act(() => onSelect(items[0]));
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog).toHaveTextContent('/request/1'));
  expect(dialog).toHaveTextContent('203.0.113.1');
  expect(DefaultService.getXlogRows).toHaveBeenLastCalledWith({ ...scope, ids: '1' });
});

test('polls only newer IDs, merges duplicate IDs, and expires points using the server window', async () => {
  const now = Date.now();
  const item = (id: number, started_at: number): XlogItem => ({
    id,
    project_id: 'sample',
    instance_id: 'prod',
    project_name: 'Sample',
    instance_name: 'Prod',
    received_at: new Date(now).toISOString(),
    payload: { started_at, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  });
  const retained = item(2, now - 60_000);
  vi.spyOn(DefaultService, 'getXlogRows').mockResolvedValue([]);
  const first: XlogPage = {
    window_start: now - 3_600_000,
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 2, errors: 0, average_ms: 80, p95_ms: 80 },
    items: [retained, item(1, now - 3_540_000)],
  };
  const next = {
    ...first,
    window_start: now - 3_480_000,
    items: [item(3, now + 60_000), retained],
  };
  const read = vi
    .spyOn(DefaultService, 'getXlog')
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(next);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XlogOverview project="sample" instance="prod" compact />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(chartProps.mock.lastCall?.[0].items).toHaveLength(2));
  await act(async () => {
    await client.refetchQueries({ queryKey: ['xlog'] });
  });
  expect(read).toHaveBeenNthCalledWith(2, expect.objectContaining({ afterId: 2 }));
  expect(read).toHaveBeenCalledTimes(2);
  await waitFor(() =>
    expect(chartProps.mock.lastCall?.[0].items.map((point: XlogItem) => point.id)).toEqual([3, 2]),
  );
});

test('resynchronizes the full period when a late commit or deletion makes the cached count differ', async () => {
  const now = Date.now();
  const item: XlogItem = {
    id: 3,
    project_id: 'sample',
    instance_id: 'prod',
    project_name: 'Sample',
    instance_name: 'Prod',
    received_at: new Date(now).toISOString(),
    payload: { started_at: now, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  };
  vi.spyOn(DefaultService, 'getXlogRows').mockResolvedValue([]);
  const first: XlogPage = {
    window_start: now - 3_600_000,
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1, errors: 0, average_ms: 80, p95_ms: 80 },
    items: [item],
  };
  const changed = { ...first, summary: { ...first.summary, count: 2 } };
  const read = vi
    .spyOn(DefaultService, 'getXlog')
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce({ ...changed, items: [] })
    .mockResolvedValueOnce({ ...changed, items: [item, { ...item, id: 2 }] });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XlogOverview project="sample" instance="prod" compact />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(chartProps.mock.lastCall?.[0].items).toHaveLength(1));
  await act(async () => {
    await client.refetchQueries({ queryKey: ['xlog'] });
  });
  expect(read).toHaveBeenNthCalledWith(2, expect.objectContaining({ afterId: 3 }));
  expect(read.mock.calls[2][0].afterId).toBeUndefined();
  await waitFor(() =>
    expect(chartProps.mock.lastCall?.[0].items.map((point: XlogItem) => point.id)).toEqual([3, 2]),
  );
});

test('empty polling preserves absolute zoom, exposes reset, and reapplies it when records return', async () => {
  const item: XlogItem = {
    id: 1,
    project_id: 'sample',
    instance_id: 'prod',
    project_name: 'Sample',
    instance_name: 'Production',
    received_at: '2026-01-01T00:00:00Z',
    payload: { started_at: 5_500_000, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  };
  const data = {
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1, errors: 0, average_ms: 80, p95_ms: 80 },
    items: [item],
  };
  mockXlog(data);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XlogOverview project="sample" instance="prod" detailed />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('img', { name: 'XLog 요청 응답시간 분포 차트' });
  const zoom = { start: 5_400_000, end: 5_700_000 };
  act(() => chartProps.mock.lastCall?.[0].onZoomChange(zoom));
  act(() =>
    client.setQueryData(['xlog', 'sample', 'prod', 60, '', false, 0], { ...data, items: [] }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('img', { name: 'XLog 요청 응답시간 분포 차트' }),
    ).not.toBeInTheDocument(),
  );
  expect(screen.getByRole('button', { name: '확대 초기화' })).toBeVisible();
  act(() =>
    client.setQueryData(['xlog', 'sample', 'prod', 60, '', false, 0], { ...data, items: [item] }),
  );
  await waitFor(() => expect(chartProps.mock.lastCall?.[0].zoom).toEqual(zoom));
  act(() =>
    client.setQueryData(['xlog', 'sample', 'prod', 60, '', false, 0], { ...data, items: [] }),
  );
  fireEvent.click(await screen.findByRole('button', { name: '확대 초기화' }));
  expect(screen.queryByRole('button', { name: '확대 초기화' })).not.toBeInTheDocument();
  act(() => client.setQueryData(['xlog', 'sample', 'prod', 60, '', false, 0], data));
  await waitFor(() => expect(chartProps.mock.lastCall?.[0].zoom).toBeUndefined());
});

test('filter changes reset saved XLog zoom instead of reusing unrelated time selections', async () => {
  const item: XlogItem = {
    id: 1,
    project_id: 'sample',
    instance_id: 'prod',
    project_name: 'Sample',
    instance_name: 'Production',
    received_at: '2026-01-01T00:00:00Z',
    payload: { started_at: 5_500_000, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  };
  mockXlog({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1050, errors: 0, average_ms: 80, p95_ms: 80 },
    items: Array.from({ length: 1050 }, (_, index) => ({ ...item, id: 1050 - index })),
  });
  const client = new QueryClient();
  const renderOverview = (filters: {
    project: string;
    instance: string;
    minutes: number;
    path: string;
    errorsOnly: boolean;
  }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XlogOverview {...filters} detailed />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const filters = { project: 'sample', instance: 'prod', minutes: 60, path: '', errorsOnly: false };
  const view = render(renderOverview(filters));
  await screen.findByRole('img', { name: 'XLog 요청 응답시간 분포 차트' });
  expect(chartProps.mock.lastCall?.[0].items).toHaveLength(1050);
  for (const next of [
    { ...filters, errorsOnly: true },
    { ...filters, errorsOnly: true, project: 'other' },
    { ...filters, errorsOnly: true, project: 'other', instance: 'other-instance' },
    { ...filters, errorsOnly: true, project: 'other', instance: 'other-instance', minutes: 15 },
    {
      ...filters,
      errorsOnly: true,
      project: 'other',
      instance: 'other-instance',
      minutes: 15,
      path: '/filtered',
    },
    filters,
  ]) {
    act(() => chartProps.mock.lastCall?.[0].onZoomChange({ start: 5_400_000, end: 5_700_000 }));
    view.rerender(renderOverview(next));
    await waitFor(() => expect(chartProps.mock.lastCall?.[0].zoom).toBeUndefined());
  }
  act(() => chartProps.mock.lastCall?.[0].onZoomChange({ start: 5_400_000, end: 5_700_000 }));
  await waitFor(() => expect(screen.getByRole('button', { name: '다음 페이지' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '다음 페이지' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '2 페이지' })).toHaveAttribute(
      'aria-current',
      'page',
    ),
  );
  expect(chartProps.mock.lastCall?.[0].zoom).toEqual({ start: 5_400_000, end: 5_700_000 });
});

test.each(['203.0.113.7', '2001:db8::7', undefined])(
  'selected request displays its client IP or a legacy fallback (%s)',
  async (clientIp) => {
    const read = mockXlog({
      enabled_projects: 1,
      eligible_instances: 1,
      connected_instances: 0,
      summary: { count: 1, errors: 1, average_ms: 123, p95_ms: 123 },
      items: [
        {
          id: 1,
          project_id: 'sample',
          instance_id: 'prod',
          project_name: 'Sample',
          instance_name: 'Production',
          received_at: new Date().toISOString(),
          payload: {
            started_at: Date.now(),
            duration_ms: 123,
            method: 'GET',
            path: '/sample',
            client_ip: clientIp,
            status: 500,
          },
        },
      ],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <XlogOverview project="sample" instance="prod" detailed />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText(/웹소켓 연결 끊김/);
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({ project: 'sample', instance: 'prod', minutes: 60 }),
    );
    expect(screen.getByRole('link', { name: 'HTTP 오류 1건 보기' })).toHaveAttribute(
      'href',
      '/xlog?project=sample&instance=prod&errorsOnly=true',
    );
    expect(
      screen.getByRole('table', { name: 'XLog 요청 목록' }).closest('.ui-surface'),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'GET /sample' }));
    const detail = await screen.findByRole('dialog', { name: '요청 정보' });
    expect(detail.closest('.ant-modal')).toBeInTheDocument();
    expect(detail).toHaveTextContent('GET /sample');
    expect(detail).toHaveTextContent('Sample / Production');
    expect(within(detail).getByText('500')).toHaveAttribute('data-error', 'true');
    const manage = within(detail).queryByRole('button', { name: 'IP 차단 관리' });
    if (clientIp) expect(manage).toBeInTheDocument();
    else expect(manage).not.toBeInTheDocument();
    expect(detail).toHaveTextContent('123 ms');
    expect(within(detail).getByText('접근 IP')).toBeInTheDocument();
    expect(detail).toHaveTextContent(clientIp ?? '미수집');
  },
);

test('종합현황의 느린 요청은 조회자에게 IP 차단 없이 상세 정보를 표시한다', async () => {
  const now = Date.now();
  mockXlog({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1, errors: 0, average_ms: 152, p95_ms: 152 },
    items: [
      {
        id: 1,
        project_id: 'sample',
        instance_id: 'prod',
        project_name: 'Sample',
        instance_name: 'Production',
        received_at: new Date(now).toISOString(),
        payload: {
          started_at: now,
          duration_ms: 152,
          method: 'GET',
          path: '/sample',
          client_ip: '203.0.113.7',
          status: 200,
        },
      },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PermissionContext.Provider
          value={{ role: 'VIEWER', username: 'viewer', isAdmin: false, canWrite: false }}
        >
          <ConfigProvider theme={{ token: { motion: false } }}>
            <XlogOverview compact project="sample" instance="prod" />
          </ConfigProvider>
        </PermissionContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const row = await screen.findByRole('button', { name: /GET .*sample/ });
  fireEvent.click(row);
  const dialog = within(await screen.findByRole('dialog', { name: '요청 정보' }));
  expect(dialog.getByText('200')).toHaveAttribute('data-error', 'false');
  expect(dialog.getByText('203.0.113.7')).toBeInTheDocument();
  expect(dialog.queryByRole('button', { name: 'IP 차단 관리' })).not.toBeInTheDocument();
  fireEvent.click(dialog.getByText('닫기'));
  await waitFor(() => expect(row).toHaveFocus());
});

test('an administrator can manage blocks for the selected XLog request instance', async () => {
  mockXlog({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1, errors: 0, average_ms: 5, p95_ms: 5 },
    items: [
      {
        id: 1,
        project_id: 'sample',
        instance_id: 'prod',
        project_name: 'Sample',
        instance_name: 'Production',
        received_at: new Date().toISOString(),
        payload: {
          started_at: Date.now(),
          duration_ms: 5,
          method: 'GET',
          path: '/sample',
          client_ip: '203.0.113.7',
          status: 200,
        },
      },
    ],
  });
  let ips: string[] = [];
  let details: Record<string, { requester: string; reason: string }> = {};
  const list = vi
    .spyOn(DefaultService, 'getIpBlocks')
    .mockImplementation(
      () =>
        new CancelablePromise((resolve) =>
          resolve({ ips, details, available: true, applied: false }),
        ),
    );

  const update = vi.spyOn(DefaultService, 'updateIpBlock').mockImplementation(
    ({ requestBody }) =>
      new CancelablePromise((resolve) => {
        ips = requestBody.blocked ? [requestBody.ip] : [];
        details = requestBody.blocked
          ? { [requestBody.ip]: { requester: 'operator', reason: requestBody.reason! } }
          : {};
        resolve({ ips, details, available: true, applied: false });
      }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PermissionContext.Provider
          value={{ role: 'ADMIN', username: 'operator', isAdmin: true, canWrite: true }}
        >
          <XlogOverview detailed />
        </PermissionContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '203.0.113.7 차단' }));
  expect(screen.getByRole('textbox', { name: '차단 IP' })).toHaveValue('203.0.113.7');
  expect(screen.getByRole('textbox', { name: '요청자' })).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: '차단 사유' }), {
    target: { value: '반복 요청 확인' },
  });
  expect(list).toHaveBeenCalledWith({ projectId: 'sample', instanceId: 'prod' });
  expect(update).not.toHaveBeenCalled();
  const save = await screen.findByRole('button', { name: '저장' });
  expect(screen.getByRole('textbox', { name: '요청자' })).toHaveValue('operator');
  expect(screen.getByRole('textbox', { name: '차단 사유' })).toHaveValue('반복 요청 확인');
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith({
      projectId: 'sample',
      instanceId: 'prod',
      requestBody: {
        ip: '203.0.113.7',
        blocked: true,
        reason: '반복 요청 확인',
      },
    }),
  );
  const manager = await screen.findByRole('dialog', { name: 'IP 차단 관리' }, { timeout: 3000 });
  expect(manager).toHaveTextContent('대상 WAS 적용 대기 중');
  fireEvent.click(await screen.findByRole('button', { name: '203.0.113.7 차단 사유' }));
  const reasonDialog = await screen.findByRole('dialog', { name: '차단 사유' }, { timeout: 3000 });
  expect(reasonDialog).toHaveTextContent('반복 요청 확인');
  expect(reasonDialog).toHaveTextContent('operator');
  fireEvent.click(within(reasonDialog).getByRole('button', { name: '닫기' }));
  fireEvent.click(await screen.findByRole('button', { name: '203.0.113.7 차단 해제' }));
  expect(update).toHaveBeenCalledTimes(1);
  fireEvent.click(await screen.findByRole('button', { name: '차단 해제' }));
  await waitFor(() =>
    expect(update).toHaveBeenLastCalledWith({
      projectId: 'sample',
      instanceId: 'prod',
      requestBody: { ip: '203.0.113.7', blocked: false },
    }),
  );
}, 20000);

test('detailed view separates KPI, chart, and requests into individual card surfaces', async () => {
  mockXlog({
    enabled_projects: 0,
    eligible_instances: 0,
    connected_instances: 0,
    summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
    items: [],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview detailed />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  for (const label of ['XLog 요청 요약', 'XLog 요청 응답시간 분포', 'XLog 요청 목록']) {
    const region = await screen.findByRole('region', { name: label });
    expect(region).toHaveClass('ui-surface');
    expect(region.parentElement?.closest('.ui-surface')).toBeNull();
  }
});

test('compact dashboard XLog uses a shared surface without nested Ant cards', async () => {
  mockXlog({
    enabled_projects: 0,
    eligible_instances: 0,
    connected_instances: 0,
    summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
    items: [],
  });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview compact />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('region', { name: 'XLog 그래프', busy: false });
  expect(container.querySelectorAll('.ui-surface')).toHaveLength(1);
  expect(container.querySelectorAll('.ant-card')).toHaveLength(0);
});

test('request list and selected detail show the same Korean local time in 24-hour notation', async () => {
  const startedAt = new Date(2026, 9, 1, 20, 35, 5).getTime();
  mockXlog({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1, errors: 0, average_ms: 123, p95_ms: 123 },
    items: [
      {
        id: 1,
        project_id: 'sample',
        instance_id: 'prod',
        project_name: 'Sample',
        instance_name: 'Production',
        received_at: new Date(startedAt).toISOString(),
        payload: {
          started_at: startedAt,
          duration_ms: 123,
          method: 'GET',
          path: '/sample',
          status: 200,
        },
      },
    ],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview detailed />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const row = (await screen.findByRole('button', { name: 'GET /sample' })).closest('tr')!;
  const listTime = within(row).getByRole('cell', { name: '20:35:05' });
  expect(listTime).not.toHaveTextContent(/AM|PM|오전|오후/i);

  fireEvent.click(within(row).getByRole('button', { name: 'GET /sample' }));
  const modal = await screen.findByRole('dialog', { name: '요청 정보' });
  const modalTime = within(modal).getByText(/20:35:05/);
  expect(modalTime).not.toHaveTextContent(/AM|PM|오전|오후/i);
});

test('detailed XLog keeps the returned request times in the list and chart', async () => {
  const times = [
    new Date(2026, 9, 1, 20, 35, 5).getTime(),
    new Date(2026, 9, 1, 19, 15, 0).getTime(),
    new Date(2026, 9, 1, 20, 50, 0).getTime(),
  ];
  mockXlog({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 3, errors: 0, average_ms: 123, p95_ms: 123 },
    items: times.map((started_at, index) => ({
      id: index + 1,
      project_id: 'sample',
      instance_id: 'prod',
      project_name: 'Sample',
      instance_name: 'Production',
      received_at: new Date(started_at).toISOString(),
      payload: {
        started_at,
        duration_ms: 123,
        method: 'GET',
        path: `/sample-${index}`,
        status: 200,
      },
    })),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview detailed minutes={15} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const list = await screen.findByRole('region', { name: 'XLog 요청 목록' });
  await waitFor(() => expect(within(list).getAllByRole('row')).toHaveLength(4));
  expect(list).toHaveTextContent('19:15:00');
  expect(list).toHaveTextContent('20:50:00');
  expect(
    chartProps.mock.lastCall?.[0].items.map((item: XlogItem) => item.payload.started_at),
  ).toEqual(times);
});

test('detailed XLog separates summary, scatter and request list with the requested range', async () => {
  mockXlog({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
    items: [],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview project="sample" instance="prod" minutes={15} detailed />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('region', { name: 'XLog 요청 요약' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'XLog 요청 응답시간 분포' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'XLog 요청 목록' })).toBeVisible();
  expect(
    screen.getByText(
      '수집된 요청이 없습니다. 인스턴스의 웹소켓 연결 상태와 조회 기간을 확인하세요.',
    ),
  ).toBeVisible();
  expect(screen.queryByText(/표시된 요청 시각/)).not.toBeInTheDocument();
});

test('compact dashboard keeps the XLog region when collection is disabled', async () => {
  mockXlog({
    enabled_projects: 0,
    eligible_instances: 0,
    connected_instances: 0,
    summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
    items: [],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview compact project="sample" instance="prod" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const region = await screen.findByRole('region', { name: 'XLog 그래프', busy: false });
  expect(region).toHaveTextContent('XLog 미사용입니다. 저장된 이력은 조회할 수 있습니다.');
  expect(within(region).queryByRole('img')).not.toBeInTheDocument();
});

test('disabled overview hides empty XLog without starting any collector command', async () => {
  const read = mockXlog({
    enabled_projects: 0,
    eligible_instances: 0,
    connected_instances: 0,
    summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
    items: [],
  });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <XlogOverview />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

test('request list pages by 20 and stays within bounds when records shrink', async () => {
  const items = Array.from({ length: 45 }, (_, index) => ({
    id: 45 - index,
    project_id: 'sample',
    instance_id: 'prod',
    project_name: 'Sample',
    instance_name: 'Production',
    received_at: new Date().toISOString(),
    payload: {
      started_at: Date.now(),
      duration_ms: 123,
      method: 'GET',
      path: '/request-' + index,
      status: 200,
    },
  }));
  const data = {
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 45, errors: 0, average_ms: 123, p95_ms: 123 },
    items,
  };
  const read = mockXlog(data);
  const rows = vi.mocked(DefaultService.getXlogRows);
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XlogOverview project="sample" instance="prod" detailed />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await screen.findByRole('button', { name: 'GET /request-0' });
  expect(rows).toHaveBeenCalledWith(expect.objectContaining({ page: 0, maxId: 45 }));
  expect(read.mock.calls.filter(([filters]) => filters.page === undefined)).toHaveLength(1);
  expect(
    read.mock.calls.find(([filters]) => filters.page === undefined)?.[0].includeTimings,
  ).not.toBe(false);
  expect(screen.getAllByRole('button', { name: /^GET / })).toHaveLength(20);
  expect(screen.getByRole('button', { name: '이전 페이지' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '1 페이지' })).toHaveAttribute('aria-current', 'page');

  fireEvent.click(screen.getByRole('button', { name: '다음 페이지' }));
  expect(screen.getAllByRole('button', { name: /^GET / })).toHaveLength(20);
  await screen.findByRole('button', { name: 'GET /request-20' });
  expect(screen.queryByRole('button', { name: 'GET /request-0' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '다음 페이지' }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^GET / })).toHaveLength(5));
  expect(screen.getByRole('button', { name: '3 페이지' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: '다음 페이지' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: '이전 페이지' }));
  await screen.findByRole('button', { name: 'GET /request-20' });
  expect(rows).toHaveBeenCalledWith(expect.objectContaining({ page: 1, size: 20 }));

  // 분석 중인 페이지는 차트 갱신과 무관하게 유지하고 첫 페이지에서 최신 범위로 복귀한다.
  data.items = items.slice(0, 5);
  data.summary.count = 5;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['xlog'] });
  });
  expect(screen.getByRole('button', { name: '2 페이지' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', { name: '이전 페이지' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '1 페이지' })).toHaveAttribute(
      'aria-current',
      'page',
    ),
  );
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^GET / })).toHaveLength(5));
  expect(screen.getByRole('button', { name: '이전 페이지' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '다음 페이지' })).toBeDisabled();
  expect(screen.getByRole('img', { name: 'XLog 요청 응답시간 분포 차트' })).toBeInTheDocument();
});

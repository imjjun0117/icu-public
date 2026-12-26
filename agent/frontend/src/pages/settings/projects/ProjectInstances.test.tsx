import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { createInstance, testInstance, updateInstance } from '../../../api';
import { CancelablePromise, DefaultService } from '../../../generated';
import { Grid } from 'antd';
import ProjectSettingsPage from './ProjectSettingsPage';

vi.mock('../../../api', () => ({
  getSession: vi.fn(async () => ({ username: 'tester', role: 'ADMIN' })),
  getAudit: vi.fn(async () => ({ items: [], total: 0 })),
  getProjects: vi.fn(async () => ({
    items: [{ project_id: 'alpha', display_name: 'Alpha', enabled: true }],
  })),
  getInstances: vi.fn(async () => ({
    items: [
      {
        instance_id: 'dev',
        display_name: 'Dev',
        environment: 'development',
        agent_base_url: 'https://example.com',
        poll_interval_seconds: 30,
        api_checks_enabled: false,
        enabled: true,
      },
    ],
  })),
  updateInstance: vi.fn(async () => undefined),
  createInstance: vi.fn(),
  deleteInstancePermanently: vi.fn(),
  testInstance: vi.fn(),
}));
vi.mock('../../../generated', async (original) => ({
  ...(await original<typeof import('../../../generated')>()),
  DefaultService: {
    getApiOrigins: vi.fn(),
    saveApiOrigins: vi.fn(),
    getConnection: vi.fn(),
    getXlogSettings: vi.fn(async () => ({ enabled: false })),
    saveXlogSettings: vi.fn(),
    startConnection: vi.fn(),
    stopConnection: vi.fn(),
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(updateInstance).mockResolvedValue(undefined);
  vi.mocked(DefaultService.getConnection).mockResolvedValue({
    connection_enabled: false,
    state: 'IDLE',
  });
  vi.mocked(DefaultService.startConnection).mockImplementation(
    () =>
      new CancelablePromise((resolve) => {
        vi.mocked(DefaultService.getConnection).mockResolvedValue({
          connection_enabled: true,
          state: 'CONNECTING',
        });
        resolve({ state: 'CONNECTING', connection_enabled: true });
      }),
  );
});
afterEach(cleanup);
test('접속 진단은 수집 연결을 시작하거나 종료하지 않는다', async () => {
  vi.mocked(DefaultService.getConnection).mockResolvedValue({
    connection_enabled: true,
    state: 'FAILED',
    reason: 'NO_CONNECTION_RECEIVED',
  });
  vi.mocked(testInstance).mockResolvedValue({ status: 'UP' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ProjectSettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '인스턴스 dev 수정' }));
  const dialog = await screen.findByRole('dialog', { name: '인스턴스 수정' });
  expect(await within(dialog).findByText(/실시간 수집을 시작/)).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: '접속 진단' }));
  await within(dialog).findByText('Collector가 정상 응답했습니다.');
  expect(testInstance).toHaveBeenCalledWith('alpha', 'dev');
  expect(DefaultService.startConnection).not.toHaveBeenCalled();
  expect(DefaultService.stopConnection).not.toHaveBeenCalled();
  client.clear();
});
async function edit() {
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
          })
        }
      >
        <ProjectSettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '인스턴스 dev 수정' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '인스턴스 dev 저장' })).toBeEnabled(),
  );
}
test('registration is an AntD dialog and Escape cancels without creating', async () => {
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ProjectSettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const register = await screen.findByRole('button', { name: '인스턴스 등록' });
  await waitFor(() => expect(register).toBeEnabled());
  await screen.findByRole('button', { name: '인스턴스 dev 수정' });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '인스턴스 등록' }));
  });
  expect(await screen.findByRole('dialog', { name: '인스턴스 등록' })).toHaveClass('ant-modal');
  fireEvent.keyDown(document.querySelector('.ant-modal-wrap')!, { key: 'Escape', keyCode: 27 });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(createInstance).not.toHaveBeenCalled();
});

test('failed registration keeps the draft, but cancel and reopen starts clean', async () => {
  vi.mocked(createInstance).mockRejectedValueOnce(new Error('network failed'));
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ProjectSettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const register = await screen.findByRole('button', { name: '인스턴스 등록' });
  await waitFor(() => expect(register).toBeEnabled());
  fireEvent.click(register);
  expect(screen.getByRole('switch', { name: 'XLog 수집' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('switch', { name: 'XLog 수집' }));
  fireEvent.change(screen.getByRole('textbox', { name: '인스턴스 ID' }), {
    target: { value: 'new-instance' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '인스턴스 표시명' }), {
    target: { value: 'New' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: 'Collector Base URL' }), {
    target: { value: 'https://collector.example.com' },
  });
  fireEvent.change(screen.getByLabelText('등록용 토큰'), {
    target: { value: 'test-token-with-thirty-two-bytes-long' },
  });
  fireEvent.click(screen.getByRole('button', { name: '인스턴스 등록 확인' }));
  await waitFor(() =>
    expect(createInstance).toHaveBeenCalledWith(
      'alpha',
      expect.objectContaining({ instanceId: 'new-instance', xlogEnabled: true }),
    ),
  );
  expect(
    await screen.findByText('요청을 처리하지 못했습니다. 입력값과 서버 상태를 확인하세요.'),
  ).toBeVisible();
  expect(screen.getByRole('textbox', { name: '인스턴스 ID' })).toHaveValue('new-instance');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '취소' }));
  fireEvent.click(register);
  expect(
    screen.queryByText('요청을 처리하지 못했습니다. 입력값과 서버 상태를 확인하세요.'),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '인스턴스 ID' })).toHaveValue('');
  expect(screen.getByLabelText('등록용 토큰')).toHaveValue('');
});

test('saves changed settings and closes without starting WSS', async () => {
  await edit();
  expect(screen.queryByRole('combobox', { name: '수집 방식' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /저장하고 연결|저장만/ })).not.toBeInTheDocument();
  const save = screen.getByRole('button', { name: '인스턴스 dev 저장' });
  expect(save).toHaveTextContent('저장');
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(updateInstance).toHaveBeenCalledTimes(1);
  expect(DefaultService.startConnection).not.toHaveBeenCalled();
});
test('a failed save keeps the dialog open and never starts WSS', async () => {
  vi.mocked(updateInstance).mockRejectedValue(new Error('save failed'));
  await edit();
  fireEvent.click(screen.getByRole('button', { name: '인스턴스 dev 저장' }));
  expect(await screen.findByText(/요청을 처리하지 못했습니다/)).toBeVisible();
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(DefaultService.startConnection).not.toHaveBeenCalled();
});
// AntD 폼을 두 번 열고 실패·재시도까지 검증하므로 병렬 전체 실행 시 렌더링 여유를 둔다.
test('a saved instance can be connected separately and retried without saving again', async () => {
  await edit();
  fireEvent.click(screen.getByRole('button', { name: '인스턴스 dev 저장' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: '인스턴스 dev 수정' }));
  vi.mocked(DefaultService.startConnection).mockRejectedValueOnce(new Error('connection failed'));
  fireEvent.click(await screen.findByRole('button', { name: '연결 시작' }));
  expect(await screen.findByText(/연결 요청에 실패했습니다/)).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: '연결 시작' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: '연결 시작' }));
  expect(await screen.findByText('연결 시도 중')).toBeVisible();
  expect(DefaultService.startConnection).toHaveBeenCalledTimes(2);
  expect(updateInstance).toHaveBeenCalledTimes(1);
}, 40_000);

test('mobile instance cards retain configuration and expose no mutation actions', async () => {
  const breakpoint = vi.spyOn(Grid, 'useBreakpoint').mockReturnValue({ md: false });
  try {
    render(
      <MemoryRouter>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ProjectSettingsPage />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await screen.findByText('https://example.com');
    const list = document.querySelector('.monitor-mobile-instance-list')!;
    expect(within(list as HTMLElement).getByText('dev', { exact: true })).toBeVisible();
    expect(screen.getByText('Dev · development')).toBeVisible();
    expect(screen.getByText('폴링 30초 · API 자동 점검 사용 안 함')).toBeVisible();
    expect(screen.getByText(/모바일에서는 조회만 지원/)).toBeVisible();
    fireEvent.click(
      within(list as HTMLElement).getByRole('button', { name: 'XLog 수집 설정 보기' }),
    );
    const modal = within(await screen.findByRole('dialog'));
    expect(await modal.findByRole('switch', { name: 'XLog 수집' })).toBeDisabled();
    expect(modal.queryByRole('button', { name: '저장' })).not.toBeInTheDocument();
  } finally {
    breakpoint.mockRestore();
  }
});

test('프로젝트 관리에서 선택한 인스턴스의 허용 주소만 변경한다', async () => {
  const server = 'https://api.example.com';
  vi.mocked(DefaultService.getApiOrigins).mockResolvedValue([server]);
  vi.mocked(DefaultService.saveApiOrigins).mockResolvedValue([server, server + ':8443']);
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ProjectSettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Dev 허용 주소' }));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByText(server);
  const field = dialog.getByLabelText('추가할 주소');
  const submit = dialog.getByRole('button', { name: '저장' });
  expect(submit).toBeDisabled();
  fireEvent.change(field, { target: { value: server + '/path' } });
  expect(submit).toBeDisabled();
  fireEvent.change(field, { target: { value: server + '/' } });
  expect(dialog.getByText('1행에 중복된 주소가 있습니다.')).toBeVisible();
  expect(submit).toBeDisabled();
  fireEvent.click(dialog.getByLabelText(server + ' 삭제'));
  expect(dialog.getByText(/점검이 차단됩니다/)).toBeVisible();
  fireEvent.click(dialog.getByLabelText(server + ' 삭제 취소'));
  fireEvent.change(field, { target: { value: server + ':8443' } });
  expect(dialog.queryByText(/중복된 주소/)).toBeNull();
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  await waitFor(() =>
    expect(DefaultService.saveApiOrigins).toHaveBeenCalledWith({
      projectId: 'alpha',
      instanceId: 'dev',
      requestBody: [server, server + ':8443'],
    }),
  );
});

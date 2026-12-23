import { selectOption } from '../../../test-select';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { Check, DefaultService, Status, type ApiRequestConfig } from '../../../generated';
import CheckEditor from './ApiRequestsPage';

function show(check?: Check) {
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <CheckEditor
          check={check}
          enabled
          scope={{ projectId: 'p', instanceId: 'dev' }}
          instanceName="개발"
          setDirty={vi.fn()}
          cancel={vi.fn()}
          choose={vi.fn()}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('보고서 번호만 바꾸면 기존 키로 저장하고 서버가 바뀌면 새 키를 요청한다', async () => {
  const server = 'https://api.example.com';
  const config: ApiRequestConfig = {
    id: 'report',
    revision: 1,
    name: '보고서',
    method: 'GET',
    url: server + '/reports/{{reportId}}',
    params: [],
    headers: [],
    body: '',
    confirmed: false,
    auth: 'KEY',
    authKey: 'x-auth-key',
    code: 200,
    kind: 'NONE',
    path: '',
    operator: '=',
    expected: '',
    timeout: 5,
    store: 'NEVER',
    automatic: false,
    minutes: 10,
  };
  vi.spyOn(DefaultService, 'listApiRequests').mockResolvedValue([config]);
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([server, server + ':8443']);
  const save = vi.spyOn(DefaultService, 'saveApiRequest').mockResolvedValue(config);
  show({
    project_id: 'p',
    instance_id: 'dev',
    check_id: config.id,
    name: config.name,
    managed: true,
    check_method: 'GET',
    category: Check.category.API,
    direction: 'EXTERNAL',
    status: Status.UNKNOWN,
    duration_ms: null,
    result_code: null,
    message: null,
    checked_at: null,
    history: [],
  });
  const url = await screen.findByLabelText('요청 URL');
  await waitFor(() => expect(screen.getByLabelText('테스트')).toBeEnabled());
  fireEvent.change(url, { target: { value: server + ':8443/reports/1' } });
  fireEvent.click(screen.getByText('저장'));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByPlaceholderText('인증 정보 입력')).toBeInTheDocument();
  const value = server + '/reports/sample-001';
  fireEvent.change(url, { target: { value } });
  expect(screen.getByPlaceholderText('비워 두면 기존 값 유지')).toHaveValue('');
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[0][0].requestBody).toEqual({ ...config, url: value });
});

test('허용 주소만 테스트하고 저장을 누르기 전까지 자동 점검과 등록을 시작하지 않는다', async () => {
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue(['https://api.example.com']);
  const send = vi.spyOn(DefaultService, 'testApiRequest').mockResolvedValue({
    status: 'UP',
    valid: true,
    http: { status_code: 200, response_body: '{}' },
    actual: '',
    contentType: 'application/json',
    duration_ms: 120,
  });
  const save = vi.spyOn(DefaultService, 'saveApiRequest');
  show();
  await waitFor(() => expect(screen.getByLabelText('테스트')).toBeEnabled());
  const url = screen.getByLabelText('요청 URL');
  fireEvent.change(url, { target: { value: 'https://other.example.com/test' } });
  fireEvent.click(screen.getByText('테스트'));
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(url, { target: { value: 'https://api.example.com/test' } });
  fireEvent.click(screen.getByText('테스트'));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p',
        instanceId: 'dev',
        requestBody: expect.objectContaining({ automatic: false, method: 'GET' }),
      }),
    ),
  );
  expect(await screen.findByText('HTTP 200', { selector: 'strong' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'HTTP 200~299' }));
  fireEvent.change(screen.getByLabelText('HTTP 상태 코드'), { target: { value: '200-299,304' } });
  await selectOption(screen.getByLabelText('본문 검증'), 'JSON');
  fireEvent.change(screen.getByLabelText('응답 경로'), { target: { value: '$.data.code' } });
  await selectOption(screen.getByLabelText('비교 조건'), '값 있음');
  expect(screen.getByText('HTTP 200~299 또는 304 · JSON $.data.code 값 있음')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});

test('POST 본문 형식과 JSON 응답 경로로 추가한 조건을 테스트에 보낸다', async () => {
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue(['https://api.example.com']);
  const send = vi.spyOn(DefaultService, 'testApiRequest').mockResolvedValue({
    status: 'UP',
    valid: true,
    http: { status_code: 200, response_body: '{"data":{"rows":[]}}' },
    actual: '',
    contentType: 'application/json',
    duration_ms: 1,
  });
  show();
  await selectOption(screen.getByLabelText('요청 방식'), 'POST');
  await selectOption(screen.getByLabelText('본문 형식'), 'JSON');
  fireEvent.change(screen.getByLabelText('요청 URL'), {
    target: { value: 'https://api.example.com/status' },
  });
  fireEvent.change(screen.getByLabelText('요청 본문'), { target: { value: '{' } });
  expect(screen.getByText('JSON 형식을 확인하세요.')).toBeVisible();
  fireEvent.change(screen.getByLabelText('요청 본문'), { target: { value: '{"page":1}' } });
  fireEvent.click(screen.getByText('JSON 정렬'));
  fireEvent.click(screen.getByText(/조회용 POST/));
  fireEvent.click(screen.getByLabelText('테스트'));
  await selectOption(await screen.findByLabelText('JSON 검증 경로 추가'), '$.data.rows.length');
  expect(screen.getByLabelText('응답 경로')).toHaveValue('$.data.rows.length');
  fireEvent.click(screen.getByText('조건 추가'));
  fireEvent.change(screen.getAllByLabelText('응답 경로')[1], { target: { value: '$.status' } });
  fireEvent.click(screen.getByLabelText('테스트'));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1][0].requestBody).toMatchObject({
    method: 'POST',
    headers: [{ key: 'Content-Type', value: 'application/json' }],
    path: '$.data.rows.length',
    assertions: [{ path: '$.status', operator: 'EXISTS' }],
  });
});
test('허용 주소는 선택한 인스턴스에 중복 없이 저장한다', async () => {
  const server = 'https://api.example.com';
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([server]);
  const save = vi
    .spyOn(DefaultService, 'saveApiOrigins')
    .mockResolvedValue([server, server + ':8443']);
  show();
  fireEvent.click(screen.getByRole('button', { name: '허용 주소' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText('개발')).toBeVisible();
  const field = await dialog.findByDisplayValue(server);
  const submit = dialog.getByRole('button', { name: '저장' });
  expect(submit).toBeDisabled();
  fireEvent.change(field, {
    target: { value: [server, server + '/', server + ':8443'].join('\n') },
  });
  expect(dialog.getByText('2 / 100')).toBeVisible();
  fireEvent.click(submit);
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      projectId: 'p',
      instanceId: 'dev',
      requestBody: [server, server + ':8443'],
    }),
  );
});

test('헤더 추가를 누르면 빈 키로 이동하고 입력한 행을 바로 사용한다', async () => {
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([]);
  show();
  fireEvent.click(screen.getByText('Headers'));
  fireEvent.click(screen.getByRole('button', { name: '헤더 추가' }));
  const key = screen.getByLabelText('1행 키');
  expect(key).toHaveFocus();
  fireEvent.change(key, { target: { value: 'Accept' } });
  fireEvent.change(screen.getByLabelText('1행 값'), { target: { value: 'application/json' } });
  expect(screen.getByLabelText('1행 사용')).toBeChecked();
  expect(screen.getByLabelText('2행 키')).toHaveValue('');
});

test('폼 인증에서 변수와 새 행을 직접 편집하고 본문 형식 변경을 취소할 수 있다', async () => {
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue(['https://api.example.com']);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  show();
  await selectOption(screen.getByLabelText('요청 방식'), 'POST');
  fireEvent.click(screen.getByText('인증'));
  await selectOption(screen.getByLabelText('인증 방식'), 'API Key · Form');
  fireEvent.click(screen.getByText('Body'));
  fireEvent.change(screen.getByLabelText('폼 키 1'), { target: { value: 'query' } });
  const field = screen.getByLabelText('폼 값 1');
  fireEvent.change(field, { target: { value: '{{itemId}}' } });
  fireEvent.change(screen.getByLabelText('폼 키 2'), { target: { value: 'page' } });
  expect(screen.queryByText(/조회값을 입력/)).toBeNull();
  fireEvent.click(screen.getByLabelText('테스트'));
  expect(await screen.findByText('조회값을 입력하세요.')).toBeVisible();
  fireEvent.change(field, { target: { value: '12345' } });
  expect(field).toHaveValue('12345');
  await selectOption(screen.getByLabelText('본문 형식'), 'JSON');
  expect(confirm).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('폼 값 1')).toHaveValue('12345');
});

test('TCP와 폴더는 유형에 맞는 입력만 표시한다', async () => {
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue([]);
  show();
  await selectOption(screen.getByLabelText('점검 종류'), 'TCP 연결');
  expect(screen.getByLabelText('주소와 포트')).toBeVisible();
  await selectOption(screen.getByLabelText('점검 종류'), '폴더');
  expect(screen.getByLabelText('전체 경로')).toBeVisible();
  expect(screen.queryByLabelText('요청 URL')).toBeNull();
});

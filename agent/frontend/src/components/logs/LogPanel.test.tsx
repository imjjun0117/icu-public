import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getLogs, readLog, saveLog, type LogSource } from '../../api';
import { CancelablePromise } from '../../generated';
import { selectOption } from '../../test-select';
import LogPanel, { appendLogText } from './LogPanel';

vi.mock('../../api', () => ({ getLogs: vi.fn(), readLog: vi.fn(), saveLog: vi.fn() }));
const source: LogSource = {
  log_id: 1,
  name: 'WAS',
  path: '/logs/catalina.out',
  encoding: 'UTF-8' as LogSource['encoding'],
  enabled: true,
  poll_interval_seconds: 10,
};
beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  vi.mocked(getLogs).mockResolvedValue([source]);
  vi.mocked(readLog).mockImplementation(
    () =>
      new CancelablePromise((resolve) =>
        resolve({
          text: 'raw token=value <script>literal</script>\n',
          cursor: '1',
          reset: false,
          limited: false,
          code: null,
          retry_after_seconds: 10,
        }),
      ),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
function view() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
      }
    >
      <LogPanel projectId="test" instanceId="dev" />
    </QueryClientProvider>,
  );
}
test('returning to the viewer keeps the file selected without recent shortcuts or autoplay', async () => {
  const first = view();
  await waitFor(() => expect(screen.getByRole('button', { name: '조회 시작' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '조회 시작' }));
  await waitFor(() => expect(screen.getByLabelText('로그 원문')).toHaveTextContent('raw token'));
  first.unmount();
  vi.mocked(getLogs).mockResolvedValue([{ ...source, log_id: 2, name: 'Other' }, source]);
  view();
  await screen.findByText('로그 조회를 시작하세요');
  expect(screen.getByText('WAS · catalina.out')).toBeInTheDocument();
  expect(screen.queryByText('최근 조회')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'WAS' })).not.toBeInTheDocument();
  expect(readLog).toHaveBeenCalledTimes(1);
});
test('log management opens shared settings without starting a read', async () => {
  view();
  await waitFor(() => expect(screen.getByRole('button', { name: '조회 시작' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '로그 관리' }));
  expect(screen.getByRole('table', { name: '로그 소스 목록' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'WAS 설정' }));
  const dialog = screen.getByRole('dialog', { name: '로그 설정 · WAS' });
  expect(dialog.closest('.ant-modal')).toBeInTheDocument();
  expect(dialog.querySelector('.ant-pro-form')).toBeInTheDocument();
});
test('empty management opens registration and returns without reading or saving', async () => {
  vi.mocked(getLogs).mockResolvedValue([]);
  view();
  const manage = screen.getByRole('button', { name: '로그 관리' });
  await waitFor(() => expect(manage).toBeEnabled());
  fireEvent.click(manage);
  expect(screen.getByText('등록된 로그 파일이 없습니다.')).toBeVisible();
  expect(screen.queryByRole('table', { name: '로그 소스 목록' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '로그 파일 등록' }));
  expect(screen.getByRole('button', { name: '등록' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(screen.getByRole('dialog', { name: '로그 관리' })).toBeVisible();
  expect(saveLog).not.toHaveBeenCalled();
  expect(readLog).not.toHaveBeenCalled();
});
test('polls only while open, uses configured interval, and pauses for hidden tabs and navigation', async () => {
  const rendered = view();
  await waitFor(() => expect(screen.getByRole('button', { name: '조회 시작' })).toBeEnabled());
  expect(readLog).not.toHaveBeenCalled();
  vi.useFakeTimers();
  expect(readLog).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '조회 시작' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(readLog).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('로그 원문')).toHaveTextContent(
    'token=value <script>literal</script>',
  );
  expect(screen.getByLabelText('로그 원문').querySelector('script')).toBeNull();
  vi.mocked(readLog).mockImplementationOnce(
    () =>
      new CancelablePromise((resolve) =>
        resolve({
          text: 'second line\n',
          cursor: '2',
          reset: false,
          limited: false,
          code: null,
          retry_after_seconds: 10,
        }),
      ),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9_999);
  });
  expect(readLog).toHaveBeenCalledTimes(2);
  expect(readLog).toHaveBeenLastCalledWith('test', 'dev', 1, '1');
  expect(screen.getByLabelText('로그 원문')).toHaveTextContent('second line');
  expect(screen.getByLabelText('로그 조회 상태')).toHaveTextContent('조회 중');
  fireEvent.click(screen.getByRole('button', { name: '일시 정지' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(readLog).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: '조회 재개' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(readLog).toHaveBeenCalledTimes(3);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  fireEvent(document, new Event('visibilitychange'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(readLog).toHaveBeenCalledTimes(3);
  rendered.unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(readLog).toHaveBeenCalledTimes(3);
});
test('unused sources cannot open, while settings save enabled flag and seconds', async () => {
  vi.mocked(getLogs).mockResolvedValue([{ ...source, enabled: false }]);
  vi.mocked(saveLog).mockResolvedValue(undefined);
  view();
  await waitFor(() => expect(screen.getByRole('button', { name: '로그 관리' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '로그 관리' }));
  expect(screen.getByRole('button', { name: 'WAS 선택' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'WAS 설정' }));
  await selectOption(screen.getByRole('combobox', { name: '로그 조회' }), '사용');
  fireEvent.change(screen.getByRole('spinbutton', { name: '조회 주기(초)' }), {
    target: { value: '1800' },
  });
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() =>
    expect(saveLog).toHaveBeenCalledWith(
      'test',
      'dev',
      expect.objectContaining({ enabled: true, pollIntervalSeconds: 1800 }),
      1,
    ),
  );
  expect(readLog).not.toHaveBeenCalled();
});
test('HTTP errors stop automatic requests and restarting respects retry cooldown', async () => {
  vi.mocked(readLog).mockImplementation(
    () =>
      new CancelablePromise((resolve) =>
        resolve({
          text: '',
          cursor: '',
          reset: false,
          limited: false,
          code: 'AGENT_HTTP_ERROR',
          retry_after_seconds: 60,
        }),
      ),
  );
  view();
  await waitFor(() => expect(screen.getByRole('button', { name: '조회 시작' })).toBeEnabled());
  vi.useFakeTimers();
  expect(readLog).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '조회 시작' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(readLog).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '다시 조회' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(59_000);
  });
  expect(readLog).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
  expect(readLog).toHaveBeenCalledTimes(2);
});
test('browser output stays bounded and reset discards previous file contents', () => {
  expect(appendLogText('old', 'new', true)).toBe('new');
  expect(appendLogText('', 'x'.repeat(200_000), false).length).toBe(131072);
  expect(appendLogText('', 'line\n'.repeat(3000), false).split('\n').length).toBe(2000);
});
test('search uses literal Unicode offsets and copying preserves raw text', async () => {
  const raw = 'INFO Timeout [a+b]\n    at 예시.run()\nERROR timeout [a+b]\n';
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  vi.mocked(readLog).mockImplementation(
    () =>
      new CancelablePromise((resolve) =>
        resolve({
          text: raw,
          cursor: '1',
          reset: false,
          limited: false,
          code: null,
          retry_after_seconds: 10,
        }),
      ),
  );
  view();
  await waitFor(() => expect(screen.getByRole('button', { name: '조회 시작' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: '조회 시작' }));
  await screen.findByLabelText('로그 원문');
  fireEvent.change(screen.getByRole('textbox', { name: '로그 내용 검색' }), {
    target: { value: '[a+b]' },
  });
  expect(screen.getByText('1 / 2')).toBeInTheDocument();
  expect(document.querySelector('mark')).toHaveTextContent('[a+b]');
  fireEvent.keyDown(screen.getByRole('textbox', { name: '로그 내용 검색' }), { key: 'Enter' });
  expect(screen.getByText('2 / 2')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '전체 복사' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(raw));
  expect(readLog).toHaveBeenCalledTimes(1);
});

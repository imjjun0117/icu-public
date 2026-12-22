import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { DefaultService } from '../generated';
import { useXlog } from './useXlog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function watch(minutes: number) {
  vi.useFakeTimers();
  const start = Date.now();
  const read = vi.spyOn(DefaultService, 'getXlog').mockResolvedValue({
    window_start: start - minutes * 60000,
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 1, errors: 0, average_ms: 40, p95_ms: 40 },
    items: [],
    points: [[21, start, 40, 200]],
  });
  const client = new QueryClient();
  const hook = renderHook(
    (paused: boolean) =>
      useXlog(
        'sample',
        'prod',
        minutes,
        '',
        false,
        paused ? { start: start - 1000, end: start } : undefined,
      ),
    {
      initialProps: false,
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { ...hook, read, start };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

test('live updates merge compact IDs and keep timings until the 30 second poll', async () => {
  const { read, result, start } = watch(60);
  await advance(10);
  expect(read).toHaveBeenCalledWith(
    expect.objectContaining({ chart: true, includeTimings: true, afterId: 0 }),
  );
  read.mockResolvedValue({
    window_start: start - 3595000,
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 2, errors: 1, average_ms: null, p95_ms: null },
    items: [],
    points: [[22, start + 1000, 60, 500]],
  });
  await advance(5000);
  expect(read).toHaveBeenLastCalledWith(
    expect.objectContaining({ afterId: 21, includeTimings: false }),
  );
  expect(result.current.data?.summary).toEqual({ count: 2, errors: 1, average_ms: 40, p95_ms: 40 });
  expect(result.current.data?.items).toHaveLength(2);
  await advance(20000);
  expect(read).toHaveBeenCalledTimes(6);
  expect(read.mock.calls.slice(1).every(([req]) => !req.includeTimings)).toBe(true);
  await advance(5000);
  expect(read).toHaveBeenLastCalledWith(
    expect.objectContaining({ includeTimings: true, afterId: 22 }),
  );
});

test('zoom suspends live polling and resumes immediately when reset', async () => {
  const { rerender, read } = watch(5);
  await advance(10);
  rerender(true);
  await advance(40000);
  expect(read).toHaveBeenCalledTimes(1);
  rerender(false);
  await advance(10);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenLastCalledWith(
    expect.objectContaining({ afterId: 21, includeTimings: true }),
  );
});

test.each([360, 1440])('%i minutes stays manual even after zoom reset', async (minutes) => {
  const { rerender, read, result } = watch(minutes);
  await advance(10);
  rerender(true);
  rerender(false);
  await advance(60000);
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => {
    await result.current.refresh();
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenLastCalledWith(
    expect.objectContaining({ afterId: 21, includeTimings: true }),
  );
});

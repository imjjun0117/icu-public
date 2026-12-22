import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Empty, Failure, Loading, RefreshFailure, Stale } from './QueryState';

afterEach(cleanup);

test('shared query states use panel loading and preserve messages and retry actions', () => {
  const retry = () => {};
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <Loading />
      <Failure />
      <Empty>항목 없음</Empty>
      <Stale visible />
      <RefreshFailure visible updatedAt={0} retry={retry} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('status')).toHaveClass('monitor-panel-loading');
  expect(screen.getByRole('status')).toHaveTextContent('데이터 불러오는 중');
  expect(container.querySelector('.ant-empty')).toBeInTheDocument();
  expect(screen.getAllByRole('alert')).toHaveLength(3);
  expect(screen.getByText('마지막 정상 데이터를 표시합니다.')).toBeVisible();
  expect(screen.getAllByRole('button', { name: '다시 시도' })).toHaveLength(2);
  expect(screen.getByText('항목 없음')).toBeInTheDocument();
});

test('다시 시도는 입력값을 유지하고 실패한 조회만 갱신한다', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const load = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue('복구됨');
  const ready = vi.fn(async () => '정상');
  function Panel() {
    const query = useQuery({ queryKey: ['failed'], queryFn: load });
    useQuery({ queryKey: ['ready'], queryFn: ready });
    return query.isError ? <Failure /> : <span>{query.data}</span>;
  }
  render(
    <QueryClientProvider client={client}>
      <input aria-label="메모" defaultValue="" />
      <Panel />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('메모'), { target: { value: '작성 중' } });
  fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }));
  expect(await screen.findByText('복구됨')).toBeVisible();
  expect(screen.getByLabelText('메모')).toHaveValue('작성 중');
  expect(ready).toHaveBeenCalledTimes(1);
});

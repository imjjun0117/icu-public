import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { getAudit } from '../../../api';
import AuditHistoryPage from './AuditHistoryPage';

vi.mock('../../../api', () => ({
  getProjects: vi.fn(async () => ({ items: [] })),
  getAudit: vi.fn(async () => ({
    items: [
      {
        audit_id: 1,
        occurred_at: '2026-01-01T00:00:00Z',
        actor: 'admin',
        action: 'UPDATE',
        entity_type: 'projects',
        target_id: 'alpha',
        outcome: 'SUCCESS',
        before_values: { enabled: false },
        after_values: { enabled: true },
      },
    ],
    counts: { all: 54, changes: 51, logs: 3, requests: 0 },
    total: 51,
    size: 50,
  })),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
vi.mock('../../../components/DashboardFrame', () => ({
  DashboardFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
function mount(url = '/settings/audit') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AuditHistoryPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
test('filters the full history, expands real differences and resets server pages', async () => {
  mount();
  const row = await screen.findByRole('button', { name: '프로젝트 수정' });
  expect(getAudit).toHaveBeenCalledWith(
    0,
    '',
    '',
    20,
    expect.objectContaining({ kind: 'changes', days: 7 }),
  );
  fireEvent.click(row);
  expect(screen.getByRole('table', { name: '변경 전후' })).toHaveTextContent('사용아니오→예');
  expect(screen.getByText('자동 갱신 일시정지')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '다음 페이지' }));
  await waitFor(() => expect(getAudit).toHaveBeenLastCalledWith(1, '', '', 20, expect.anything()));
  expect(screen.queryByText('변경 전')).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: '작업자 또는 대상 검색' }), {
    target: { value: 'other' },
  });
  await waitFor(() =>
    expect(getAudit).toHaveBeenLastCalledWith(
      0,
      '',
      '',
      20,
      expect.objectContaining({ q: 'other' }),
    ),
  );
  fireEvent.click(await screen.findByRole('button', { name: /로그 조회/ }));
  await waitFor(() =>
    expect(getAudit).toHaveBeenLastCalledWith(
      0,
      '',
      '',
      20,
      expect.objectContaining({ kind: 'logs', q: 'other' }),
    ),
  );
});
test('project history link includes all periods and activity types', async () => {
  mount('/settings/audit?project=alpha');
  await screen.findByRole('button', { name: '프로젝트 수정' });
  expect(getAudit).toHaveBeenCalledWith(
    0,
    'alpha',
    '',
    20,
    expect.objectContaining({ kind: 'all', days: undefined }),
  );
});

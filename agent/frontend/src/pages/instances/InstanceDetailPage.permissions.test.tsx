import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { DefaultService } from '../../generated';
import { PermissionContext } from '../../components/PermissionContext';
import InstanceDetailPage from './InstanceDetailPage';

vi.mock('../../components/TransportPanel', () => ({ default: () => null }));
vi.mock('../../api', () => ({
  getSession: vi.fn(async () => null),
  getProjects: vi.fn(async () => ({ items: [] })),
  getInstances: vi.fn(async () => ({ items: [] })),
  getDbPools: vi.fn(async () => ({ items: [], history: [], stale: false })),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function view(tab: string, xlogRead: boolean) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PermissionContext.Provider
        value={{
          role: 'OPERATOR',
          username: 'tester',
          isAdmin: false,
          canWrite: false,
          menus: [
            {
              menuId: 'projects',
              label: '프로젝트',
              route: '/projects',
              sortOrder: 0,
              enabled: true,
              canRead: true,
              canWrite: false,
            },
            {
              menuId: 'xlog',
              label: 'XLog',
              route: '/xlog',
              sortOrder: 1,
              enabled: true,
              canRead: xlogRead,
              canWrite: false,
            },
          ],
        }}
      >
        <MemoryRouter initialEntries={[`/projects/p/instances/i?tab=${tab}`]}>
          <Routes>
            <Route
              path="/projects/:projectId/instances/:instanceId"
              element={<InstanceDetailPage />}
            />
          </Routes>
        </MemoryRouter>
      </PermissionContext.Provider>
    </QueryClientProvider>,
  );
}

test('direct instance XLog URL denies unreadable XLog without fetching it', () => {
  const read = vi.spyOn(DefaultService, 'getXlog');
  view('xlog', false);
  expect(screen.getByRole('tab', { name: 'XLog' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('XLog 조회 권한이 없습니다.')).toBeVisible();
  expect(screen.queryByRole('form', { name: 'XLog 필터' })).not.toBeInTheDocument();
  expect(read).not.toHaveBeenCalled();
});

test('selecting instance XLog tab denies unreadable XLog without fetching it', async () => {
  const read = vi.spyOn(DefaultService, 'getXlog');
  view('db-pools', false);
  fireEvent.click(screen.getByRole('tab', { name: 'XLog' }));
  expect(await screen.findByText('XLog 조회 권한이 없습니다.')).toBeVisible();
  expect(read).not.toHaveBeenCalled();
});

test('operator allowed to read XLog renders its filters and fetches scoped records', async () => {
  const read = vi.spyOn(DefaultService, 'getXlog').mockResolvedValue({
    enabled_projects: 1,
    eligible_instances: 1,
    connected_instances: 1,
    summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
    items: [],
  });
  view('xlog', true);
  expect(screen.getByRole('form', { name: 'XLog 필터' })).toBeVisible();
  await waitFor(() =>
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ project: 'p', instance: 'i' })),
  );
});

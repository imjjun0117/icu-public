import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { DefaultService, type ManagedMenu } from '../../../generated';
import { layoutRoutesFor } from '../../../components/WorkspaceLnb';
import MenuSettingsPage from './MenuSettingsPage';

vi.mock('../../../api', () => ({
  getProjects: vi.fn(async () => ({ items: [] })),
  getSession: vi.fn(async () => ({ username: 'admin', role: 'ADMIN' })),
}));
vi.mock('../../../generated', async (original) => ({
  ...(await original<typeof import('../../../generated')>()),
  DefaultService: {
    listMenus: vi.fn(async () => [
      { menuId: 'dashboard', label: '종합 현황', route: '/', sortOrder: 1, enabled: true },
      {
        menuId: 'api',
        label: 'API 모니터링',
        route: '/api-monitoring',
        sortOrder: 2,
        enabled: true,
      },
      { menuId: 'settings', label: '설정', route: '/settings', sortOrder: 3, enabled: true },
    ]),
    listPermissions: vi.fn(async () => []),
    listRoles: vi.fn(async () => [
      { roleId: 'ADMIN', name: '관리자', baseRole: 'ADMIN', enabled: true },
      { roleId: 'VIEWER', name: '조회자', baseRole: 'VIEWER', enabled: true },
    ]),
    updateMenu: vi.fn(async () => undefined),
    createMenu: vi.fn(async () => ({ menuId: 'nav_test' })),
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
async function show(readOnly = false) {
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MenuSettingsPage readOnly={readOnly} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await screen.findByRole('region', { name: '메뉴 목록' });
}
test('기본 메뉴 이름과 표시 순서를 한 번에 저장한다', async () => {
  await show();
  fireEvent.change(screen.getByLabelText('메뉴 이름'), { target: { value: '현황' } });
  fireEvent.click(screen.getByLabelText('아래로 이동'));
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() =>
    expect(DefaultService.updateMenu).toHaveBeenCalledWith({
      menuId: 'dashboard',
      requestBody: { label: '현황', sortOrder: 1, enabled: true, position: 1 },
    }),
  );
});
test('하위 메뉴는 상위 메뉴를 유지하고 그룹에는 경로를 저장하지 않는다', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: '하위 메뉴 추가' }));
  fireEvent.click(screen.getByText('그룹'));
  fireEvent.change(screen.getByLabelText('메뉴 이름'), { target: { value: '운영' } });
  fireEvent.click(screen.getByLabelText('조회자 표시'));
  fireEvent.click(screen.getByRole('button', { name: '추가' }));
  await waitFor(() =>
    expect(DefaultService.createMenu).toHaveBeenCalledWith({
      requestBody: {
        label: '운영',
        enabled: true,
        parentId: 'dashboard',
        position: 0,
        roles: ['VIEWER'],
      },
    }),
  );
});
test('기존 화면을 선택해야만 바로가기를 추가할 수 있다', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: '메뉴 추가' }));
  expect(screen.getByRole('button', { name: '추가' })).toBeDisabled();
  fireEvent.mouseDown(screen.getByLabelText('연결 화면'));
  fireEvent.click(await screen.findByText(/API 모니터링\s+·/));
  fireEvent.click(screen.getByRole('button', { name: '추가' }));
  await waitFor(() =>
    expect(DefaultService.createMenu).toHaveBeenCalledWith({
      requestBody: {
        label: 'API 모니터링',
        enabled: true,
        targetId: 'api',
        position: 3,
        roles: [],
      },
    }),
  );
});
test('조회 전용에서는 검색과 선택만 가능하다', async () => {
  await show(true);
  expect(screen.queryByRole('button', { name: '메뉴 추가' })).toBeNull();
  fireEvent.change(screen.getByLabelText('메뉴명 또는 경로 검색'), { target: { value: '/api-' } });
  fireEvent.click(screen.getByTitle('API 모니터링'));
  expect(screen.getByLabelText('메뉴 이름')).toHaveAttribute('readonly');
  expect(screen.getByLabelText('메뉴 사용')).toBeDisabled();
});
test('공통 메뉴는 접근 가능한 하위 화면이 있는 그룹만 표시한다', () => {
  const group: ManagedMenu = {
    menuId: 'nav_group',
    label: '운영',
    route: '',
    enabled: true,
    sortOrder: 1,
    canRead: true,
    canWrite: false,
  };
  const entry = {
    ...group,
    menuId: 'nav_link',
    label: '점검',
    route: '/api-monitoring',
    parentId: group.menuId,
    targetId: 'api',
  };
  expect(layoutRoutesFor([], false, [group, { ...entry, canRead: false }])).toEqual([]);
  expect(layoutRoutesFor([], false, [group, entry])[0].routes?.[0].name).toBe('점검');
});

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import RoleManager from './RoleManager';
import { DefaultService } from '../../../generated';

vi.mock('../../../generated', async (original) => ({
  ...(await original<typeof import('../../../generated')>()),
  DefaultService: {
    listRoles: vi.fn(async () =>
      ['ADMIN', 'OPERATOR', 'TEAM_READ'].map((roleId) => ({
        roleId,
        name: roleId,
        baseRole: roleId === 'TEAM_READ' ? 'VIEWER' : roleId,
        enabled: true,
        builtin: roleId !== 'TEAM_READ',
        userCount: 0,
      })),
    ),
    listPermissions: vi.fn(async () =>
      ['ADMIN', 'OPERATOR', 'TEAM_READ'].flatMap((role) =>
        [
          'dashboard',
          'projects',
          'api',
          'certificates',
          'settings',
          'settings_projects',
          'settings_instances',
          'settings_thresholds',
          'settings_certificates',
        ].map((menuId) => ({
          role,
          menuId,
          label: menuId,
          canRead: true,
          canWrite: role !== 'TEAM_READ',
        })),
      ),
    ),
    updatePermissions: vi.fn(async () => undefined),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RoleManager />
    </QueryClientProvider>,
  );
}

test('menu usage toggles read and write together and saves the complete grant set', async () => {
  show();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'api 메뉴 사용' }));
  expect(
    screen.getByRole('table', { name: '역할별 메뉴 권한' }).closest('.grant-scroll'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('checkbox', { name: 'api 메뉴 사용' }).closest('.ant-checkbox'),
  ).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'api 메뉴 사용' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  fireEvent.click(await screen.findByRole('button', { name: '권한 저장' }));
  await waitFor(() => expect(DefaultService.updatePermissions).toHaveBeenCalledOnce());
  const payload = vi.mocked(DefaultService.updatePermissions).mock.calls[0][0];
  expect(payload.role).toBe('OPERATOR');
  expect(payload.requestBody).toHaveLength(9);
  expect(payload.requestBody.find((row) => row.menuId === 'api')).toMatchObject({
    canRead: false,
    canWrite: false,
  });
});

test('viewer menu usage stays read only and administrator grants stay locked', async () => {
  show();
  await screen.findByRole('checkbox', { name: 'api 메뉴 사용' });
  fireEvent.click(screen.getByRole('button', { name: 'TEAM_READ 역할 선택' }));
  await screen.findByText('조회 전용');
  fireEvent.click(screen.getByRole('checkbox', { name: 'api 메뉴 사용' }));
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  fireEvent.click(await screen.findByRole('button', { name: '권한 저장' }));
  await waitFor(() => expect(DefaultService.updatePermissions).toHaveBeenCalledOnce());
  expect(
    vi
      .mocked(DefaultService.updatePermissions)
      .mock.calls[0][0].requestBody.every((row) => !row.canWrite),
  ).toBe(true);
  await waitFor(() => expect(screen.getByRole('button', { name: '저장' })).toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: 'ADMIN 역할 선택' }));
  await waitFor(() =>
    expect(screen.getByRole('checkbox', { name: 'api 메뉴 사용' })).toBeDisabled(),
  );
  expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
});

test('a setting submenu grant is independent from the monitoring menu', async () => {
  show();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'settings_certificates 메뉴 사용' }));
  expect(
    screen.getByRole('checkbox', { name: 'settings_certificates 메뉴 사용' }),
  ).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'certificates 메뉴 사용' })).toBeChecked();
  expect(screen.queryByRole('checkbox', { name: 'settings 메뉴 사용' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  fireEvent.click(await screen.findByRole('button', { name: '권한 저장' }));
  await waitFor(() => expect(DefaultService.updatePermissions).toHaveBeenCalledOnce());
  expect(vi.mocked(DefaultService.updatePermissions).mock.calls[0][0].requestBody).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ menuId: 'settings_certificates', canRead: false, canWrite: false }),
      expect.objectContaining({ menuId: 'certificates', canRead: true, canWrite: true }),
    ]),
  );
});

test('enabling a menu grants both read and write to an operator', async () => {
  show();
  const checkbox = await screen.findByRole('checkbox', { name: 'settings_projects 메뉴 사용' });
  fireEvent.click(checkbox);
  fireEvent.click(checkbox);
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'api 메뉴 사용' }));
  expect(screen.queryByRole('columnheader', { name: '변경·실행' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  fireEvent.click(await screen.findByRole('button', { name: '권한 저장' }));
  await waitFor(() => expect(DefaultService.updatePermissions).toHaveBeenCalledOnce());
  expect(vi.mocked(DefaultService.updatePermissions).mock.calls[0][0].requestBody).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ menuId: 'settings_projects', canRead: true, canWrite: true }),
    ]),
  );
});

test('filters denied menus and reverts a staged permission', async () => {
  show();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'api 메뉴 사용' }));
  fireEvent.click(screen.getByRole('checkbox', { name: '미허용만' }));
  expect(screen.queryByRole('checkbox', { name: 'dashboard 메뉴 사용' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  expect(DefaultService.updatePermissions).not.toHaveBeenCalled();
});

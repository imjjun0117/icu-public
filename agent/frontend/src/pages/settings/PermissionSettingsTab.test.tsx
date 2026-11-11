import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import PermissionSettingsTab from './PermissionSettingsTab';
import { DefaultService } from '../../generated';
import { selectOption } from '../../test-select';

vi.mock('../../generated', () => ({
  DefaultService: {
    listPermissions: vi.fn(async () =>
      ['ADMIN', 'OPERATOR', 'VIEWER'].flatMap((role) =>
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
          canWrite: role !== 'VIEWER',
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
      <PermissionSettingsTab />
    </QueryClientProvider>,
  );
}

test('menu usage toggles read and write together and saves the complete grant set', async () => {
  show();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'api 메뉴 사용' }));
  expect(
    screen.getByRole('table', { name: '역할별 메뉴 권한' }).closest('.ant-table-content'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('checkbox', { name: 'api 메뉴 사용' }).closest('.ant-checkbox'),
  ).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'api 메뉴 사용' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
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
  await selectOption(screen.getByRole('combobox'), '조회자');
  await screen.findByText('조회자 역할은 선택한 메뉴를 조회만 할 수 있습니다.');
  fireEvent.click(screen.getByRole('checkbox', { name: 'api 메뉴 사용' }));
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(DefaultService.updatePermissions).toHaveBeenCalledOnce());
  expect(
    vi
      .mocked(DefaultService.updatePermissions)
      .mock.calls[0][0].requestBody.every((row) => !row.canWrite),
  ).toBe(true);
  await selectOption(screen.getByRole('combobox'), '관리자');
  await waitFor(() =>
    expect(screen.getByRole('checkbox', { name: 'api 메뉴 사용' })).toBeDisabled(),
  );
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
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
  expect(screen.queryByRole('columnheader', { name: '변경·실행' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(DefaultService.updatePermissions).toHaveBeenCalledOnce());
  expect(vi.mocked(DefaultService.updatePermissions).mock.calls[0][0].requestBody).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ menuId: 'settings_projects', canRead: true, canWrite: true }),
    ]),
  );
});

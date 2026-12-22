import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import UserSettingsPage from './UserSettingsPage';
import { PermissionContext } from '../../../components/PermissionContext';
import { createUser, updateUser } from '../../../api';
import { selectOption } from '../../../test-select';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../../../generated', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../generated')>();
  return {
    ...original,
    DefaultService: {
      ...original.DefaultService,
      listRoles: vi.fn(async () =>
        ['ADMIN', 'OPERATOR'].map((roleId) => ({
          roleId,
          name: { ADMIN: '관리자', OPERATOR: '운영자' }[roleId],
          enabled: true,
        })),
      ),
    },
  };
});
vi.mock('../../../api', () => ({
  getSession: vi.fn(async () => ({ username: 'admin', role: 'ADMIN' })),
  getInstances: vi.fn(),
  getUsers: vi.fn(async () => [
    {
      username: 'admin',
      role: 'ADMIN',
      enabled: true,
      project_ids: [],
      created_at: '2026-10-04T00:00:00Z',
      updated_at: '2026-10-04T00:00:00Z',
    },
    {
      username: 'reader',
      name: '담당자',
      email: 'reader@example.org',
      role: 'OPERATOR',
      enabled: false,
      project_ids: ['alpha'],
      updated_at: '2026-10-04T00:00:00Z',
    },
  ]),
  getProjects: vi.fn(async () => ({
    items: [{ project_id: 'alpha', display_name: 'Alpha' }],
    total: 1,
    page: 0,
    size: 200,
  })),
  createUser: vi.fn(async () => ({ temporaryPassword: 'issued-once' })),
  updateUser: vi.fn(async () => undefined),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show(readOnly = false) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PermissionContext.Provider
        value={{ username: 'admin', role: 'ADMIN', isAdmin: true, canWrite: true }}
      >
        <MemoryRouter>
          <UserSettingsPage readOnly={readOnly} />
        </MemoryRouter>
      </PermissionContext.Provider>
    </QueryClientProvider>,
  );
}

test('issues a scoped account and displays the server password only until dismissed', async () => {
  show();
  await screen.findByRole('button', { name: 'admin 계정 설정' });
  expect(screen.queryByText('가입 신청')).toBeNull();
  expect(screen.getByRole('switch')).toBeDisabled();
  expect(screen.queryByText('비밀번호 초기화')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '계정 발급' }));
  for (const [label, value] of [
    ['아이디', 'reader2'],
    ['이름', '조회자2'],
    ['이메일', 'reader2@example.org'],
  ]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: '발급' }));
  expect(await screen.findByText('역할을 선택하세요.')).toBeInTheDocument();
  expect(createUser).not.toHaveBeenCalled();
  await selectOption(screen.getByLabelText('역할'), '운영자');
  fireEvent.click(screen.getByLabelText('Alpha'));
  fireEvent.click(screen.getByRole('button', { name: '발급' }));
  await waitFor(() =>
    expect(createUser).toHaveBeenCalledWith({
      username: 'reader2',
      name: '조회자2',
      email: 'reader2@example.org',
      role: 'OPERATOR',
      enabled: true,
      projectIds: ['alpha'],
    }),
  );
  await screen.findByDisplayValue('issued-once');
  expect(screen.getByText(/첫 로그인에 한 번만/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '확인' }));
  await waitFor(() => expect(screen.queryByDisplayValue('issued-once')).toBeNull());
}, 30000);

test('searches profile fields and keeps mobile read-only', async () => {
  show(true);
  await screen.findByRole('button', { name: 'admin 계정 설정' });
  fireEvent.change(screen.getByLabelText('사용자 검색'), { target: { value: 'reader@' } });
  expect(screen.getByLabelText('이름')).toHaveValue('담당자');
  expect(screen.getByLabelText('이름')).toBeDisabled();
  expect(screen.queryByText('계정 발급')).toBeNull();
  expect(screen.queryByText('저장')).toBeNull();
}, 30000);

test('reactivates an existing user without issuing or overwriting a password', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'reader 계정 설정' }));
  expect(screen.getByRole('button', { name: '비밀번호 초기화' })).toBeDisabled();
  fireEvent.click(screen.getByRole('switch', { name: '계정 사용' }));
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() =>
    expect(updateUser).toHaveBeenCalledWith({
      username: 'reader',
      name: '담당자',
      email: 'reader@example.org',
      role: 'OPERATOR',
      enabled: true,
      projectIds: ['alpha'],
    }),
  );
  expect(createUser).not.toHaveBeenCalled();
}, 30000);

import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { getAudit, createProject, deleteProjectPermanently } from '../../../api';
import { DefaultService } from '../../../generated';
import ProjectSettingsPage from './ProjectSettingsPage';

vi.mock('../../../api', () => ({
  getSession: vi.fn(async () => ({ username: 'tester', role: 'ADMIN' })),
  getInstances: vi.fn(async () => ({ items: [] })),
  getAudit: vi.fn(async () => ({ items: [], total: 40 })),
  getProjects: vi.fn(async () => ({
    items: [{ project_id: 'alpha', display_name: 'Alpha', enabled: true }],
  })),
  createProject: vi.fn(async () => undefined),
  deleteProjectPermanently: vi.fn(async () => undefined),
}));
vi.mock('../../../generated', async (original) => ({
  ...(await original<typeof import('../../../generated')>()),
  DefaultService: {
    getXlogSettings: vi.fn(async () => ({ enabled: false })),
    saveXlogSettings: vi.fn(async () => undefined),
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show() {
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ProjectSettingsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
test('project form preserves registration and the table retains XLog toggle and deletion confirmation', async () => {
  show();
  expect(await screen.findByText('alpha')).toBeVisible();
  expect(screen.getByRole('table', { name: '프로젝트 설정' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 등록' }));
  fireEvent.change(
    within(screen.getByRole('dialog')).getByRole('textbox', { name: '프로젝트 ID' }),
    {
      target: { value: 'beta' },
    },
  );
  fireEvent.change(screen.getByRole('textbox', { name: '프로젝트 표시명' }), {
    target: { value: 'Beta' },
  });
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 등록 확인' }));
  await waitFor(() =>
    expect(vi.mocked(createProject).mock.calls[0]?.[0]).toEqual({
      projectId: 'beta',
      displayName: 'Beta',
      enabled: true,
    }),
  );
  fireEvent.click(await screen.findByText('나중에 등록'));
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 관리 메뉴' }));
  fireEvent.click(await screen.findByText('프로젝트 삭제'));
  expect(screen.getByText(/복구할 수 없습니다/)).toBeVisible();
  expect(deleteProjectPermanently).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '프로젝트 alpha 영구 삭제 확인' }));
  await waitFor(() => expect(deleteProjectPermanently).toHaveBeenCalledWith('alpha'));
  expect(DefaultService.saveXlogSettings).not.toHaveBeenCalled();
});

test('recent changes page by project and link to the full history', async () => {
  show();
  const next = await screen.findByRole('button', { name: '다음 이력' });
  fireEvent.click(next);
  await waitFor(() => expect(getAudit).toHaveBeenCalledWith(1, 'alpha', '', expect.any(Number)));
  expect(screen.getByRole('link', { name: /전체 보기/ })).toHaveAttribute(
    'href',
    '/settings/audit?project=alpha',
  );
  const prev = screen.getByRole('button', { name: '이전 이력' });
  await waitFor(() => expect(prev).toBeEnabled());
  fireEvent.click(prev);
  await waitFor(() => expect(prev).toBeDisabled());
});

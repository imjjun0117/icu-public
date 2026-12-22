import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { PermissionContext } from '../../components/PermissionContext';
import SettingsPage from './SettingsPage';

import { QueryClientProvider, QueryClient } from '@tanstack/react-query';
vi.mock('../../api', () => ({
  getSession: vi.fn(async () => ({ username: 'tester', role: 'ADMIN' })),
  getProjects: vi.fn(async () => ({
    items: [{ project_id: 'alpha', display_name: 'Alpha', enabled: true }],
  })),
  getInstances: vi.fn(async () => ({ items: [] })),
}));
afterEach(cleanup);

test('read-only settings announce the limitation with an Ant Design alert and disable editing', async () => {
  render(
    <PermissionContext.Provider
      value={{ role: 'VIEWER', username: '', isAdmin: false, canWrite: false }}
    >
      <MemoryRouter initialEntries={['/settings/instances']}>
        <QueryClientProvider client={new QueryClient()}>
          <SettingsPage />
        </QueryClientProvider>
      </MemoryRouter>
    </PermissionContext.Provider>,
  );
  expect(await screen.findByRole('alert')).toHaveClass('ant-alert');
  expect(await screen.findByText('alpha')).toBeVisible();
  expect(screen.queryByRole('button', { name: '인스턴스 등록' })).not.toBeInTheDocument();
});

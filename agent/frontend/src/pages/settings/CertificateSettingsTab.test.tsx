import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { DefaultService } from '../../generated';
import { PermissionContext } from '../../components/PermissionContext';
import CertificateSettingsTab from './CertificateSettingsTab';

vi.mock('../../api', () => ({
  getProjects: vi.fn(async () => ({ items: [{ project_id: 'sample', display_name: '샘플' }] })),
  getCertificates: vi.fn(async () => ({
    items: [
      {
        certificate_target_id: 41,
        project_id: 'sample',
        hostname: 'api.example.com',
        port: 443,
        enabled: true,
      },
    ],
  })),
  createCertificate: vi.fn(),
  updateCertificate: vi.fn(),
}));
vi.mock('../../generated', async (original) => ({
  ...(await original<typeof import('../../generated')>()),
  DefaultService: { disableCertificate: vi.fn(async () => undefined) },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function show(canWrite = true) {
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <PermissionContext.Provider
          value={{
            username: 'sample',
            role: canWrite ? 'ADMIN' : 'VIEWER',
            isAdmin: canWrite,
            canWrite,
          }}
        >
          <CertificateSettingsTab />
        </PermissionContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
test('인증서 대상 중지는 확인 후에만 요청하며 취소하면 기록을 변경하지 않는다', async () => {
  show();
  const remove = await screen.findByRole('button', { name: '인증서 41 삭제' });
  fireEvent.click(remove);
  expect(screen.getByText('기존 인증서 점검 결과와 수집 기록은 유지됩니다.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(DefaultService.disableCertificate).not.toHaveBeenCalled();
  fireEvent.click(remove);
  fireEvent.click(screen.getByRole('button', { name: '대상 중지' }));
  await waitFor(() => expect(DefaultService.disableCertificate).toHaveBeenCalledWith({ id: 41 }));
});
test('조회 권한에는 인증서 대상 변경 동작이 없다', async () => {
  show(false);
  await screen.findByText('api.example.com');
  expect(screen.queryByRole('button', { name: '인증서 41 삭제' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '인증서 대상 등록' })).not.toBeInTheDocument();
});

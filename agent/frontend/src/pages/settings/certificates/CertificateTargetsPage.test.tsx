import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { disableCertificate, updateCertificate } from '../../../api';
import { PermissionContext } from '../../../components/PermissionContext';
import CertificateTargetsPage from './CertificateTargetsPage';

vi.mock('../../../api', () => ({
  getSession: vi.fn(async () => ({ username: 'tester', role: 'ADMIN' })),
  disableCertificate: vi.fn(async () => undefined),
  getProjects: vi.fn(async () => ({ items: [{ project_id: 'sample', display_name: '샘플' }] })),
  getCertificates: vi.fn(async () => ({
    items: [
      {
        certificate_target_id: 41,
        project_id: 'sample',
        hostname: 'api.example.com',
        port: 443,
        checked_at: '2026-12-22T01:20:00Z',
        status: 'UP',
        serial_number: 'AABBCC',
        enabled: true,
      },
    ],
  })),
  createCertificate: vi.fn(),
  updateCertificate: vi.fn(),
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
          <CertificateTargetsPage readOnly={!canWrite} />
        </PermissionContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
test('인증서 대상 중지는 확인 후에만 요청하며 취소하면 기록을 변경하지 않는다', async () => {
  show();
  const toggle = await screen.findByRole('switch', { name: '점검 사용' });
  fireEvent.click(toggle);
  expect(screen.getByText(/기존 점검 결과는 유지/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(disableCertificate).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('button', { name: '인증서 41 저장' }));
  await waitFor(() => expect(disableCertificate).toHaveBeenCalledWith(41));
  expect(updateCertificate).not.toHaveBeenCalled();
});
test('조회 권한에는 인증서 대상 변경 동작이 없다', async () => {
  show(false);
  await screen.findByRole('button', { name: 'api.example.com 조회' });
  expect(screen.getByRole('switch', { name: '점검 사용' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '인증서 41 저장' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '인증서 대상 등록' })).not.toBeInTheDocument();
});

test('인증서 상세는 선택한 대상의 결과만 보여주며 상태 탭으로 필터링한다', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: '상세 보기' }));
  expect(await screen.findByRole('dialog', { name: '인증서 상세' })).toHaveTextContent('AABBCC');
  fireEvent.click(document.querySelector('.ant-modal-close')!);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /중지/ }));
  expect(screen.getByText('조건에 맞는 점검 대상이 없습니다.')).toBeVisible();
  expect(screen.queryByRole('form')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^사용/ }));
  expect(screen.getByRole('form')).toHaveAccessibleName('인증서 대상 설정');
});

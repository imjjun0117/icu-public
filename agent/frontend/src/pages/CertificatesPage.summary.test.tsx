import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import CertificatesPage from './CertificatesPage';
import { checkCertificate, getCertificates } from '../api';
import { PermissionContext } from '../components/PermissionContext';

function certificate(id: number) {
  return {
    certificate_target_id: id,
    project_id: 'alpha',
    hostname: `host-${id}.example`,
    port: 443,
    status: 'WARN',
    enabled: true,
    days_remaining: 20,
  };
}
vi.mock('../api', () => ({
  getProjects: vi.fn(async () => ({ items: [], total: 0 })),
  checkCertificate: vi.fn(),
  getCertificates: vi.fn(async (_, page = 0) => ({
    items: page === 0 ? [certificate(1), certificate(2)] : [certificate(3)],
    page,
    size: 2,
    total: 3,
  })),
  getDashboard: vi.fn(async () => ({
    status_causes: [
      {
        kind: 'CERTIFICATE',
        metric_key: 'CERTIFICATE_DAYS',
        result_code: null,
        status: 'WARN',
        subject_id: '3',
      },
      {
        kind: 'CERTIFICATE',
        metric_key: 'CERTIFICATE_DAYS',
        result_code: 'TLS_HANDSHAKE_FAILED',
        status: 'DOWN',
        subject_id: '1',
      },
    ],
  })),
}));
afterEach(cleanup);
test('expiry summary uses dashboard expiry causes, excludes TLS failures, and includes later pages', async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/certificates?expiry=soon']}>
        <CertificatesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('button', { name: 'host-3.example:443' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'host-1.example:443' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'host-2.example:443' })).not.toBeInTheDocument();
  expect(getCertificates).toHaveBeenCalledWith(expect.objectContaining({ expiry: 'soon' }), 1);
});

test('certificate results use the design table, accessible Drawer and shared facts', async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/certificates']}>
        <CertificatesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const host = await screen.findByRole('button', { name: 'host-1.example:443' });
  expect(host.closest('table')).toHaveAccessibleName('인증서 목록');
  fireEvent.click(host);
  const detail = screen.getByRole('dialog', { name: 'SSL 인증서 상세' });
  expect(detail.closest('.ant-drawer')).toBeInTheDocument();
  expect(detail.querySelector('.ui-facts')).toBeInTheDocument();
  expect(detail.querySelectorAll('.ui-facts > div')).toHaveLength(12);
  expect(screen.getByRole('button', { name: '지금 인증서 확인' })).toBeInTheDocument();
});

test('a rejected recheck keeps the selected certificate and shows a safe error', async () => {
  vi.mocked(checkCertificate).mockRejectedValueOnce(new Error('private-connection-details'));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/certificates?certificate=1']}>
        <CertificatesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const action = await screen.findByRole('button', { name: '지금 인증서 확인' });
  fireEvent.click(action);
  expect(await screen.findByText('인증서 재검사에 실패했습니다.')).toBeVisible();
  expect(checkCertificate).toHaveBeenCalledWith(1, expect.anything());
  expect(screen.getByRole('dialog', { name: 'SSL 인증서 상세' })).toBeVisible();
  expect(screen.queryByText('private-connection-details')).not.toBeInTheDocument();
});

test('read-only accounts can inspect certificate facts without mutation controls', async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={['/certificates?certificate=1']}>
        <PermissionContext.Provider
          value={{ role: 'VIEWER', username: 'viewer', canWrite: false, isAdmin: false }}
        >
          <CertificatesPage />
        </PermissionContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const detail = await screen.findByRole('dialog', { name: 'SSL 인증서 상세' });
  expect(detail.querySelector('.ui-facts')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '지금 인증서 확인' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '인증서 설정 →' })).not.toBeInTheDocument();
});

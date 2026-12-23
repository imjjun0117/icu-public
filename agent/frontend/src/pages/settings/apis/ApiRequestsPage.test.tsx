import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, test, vi } from 'vitest';
import { DefaultService } from '../../../generated';
import ApiRequestsPage from './ApiRequestsPage';

vi.mock('../../../components/DashboardFrame', () => ({
  DashboardFrame: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../../../api', () => ({
  getProjects: async () => ({
    items: [{ project_id: 'p', display_name: 'Market', enabled: true }],
  }),
  getInstances: async () => ({
    items: [{ instance_id: 'dev', display_name: '개발', enabled: true }],
  }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('허용 주소만 테스트하고 저장을 누르기 전까지 자동 점검과 등록을 시작하지 않는다', async () => {
  vi.spyOn(DefaultService, 'listApiRequests').mockResolvedValue([]);
  vi.spyOn(DefaultService, 'getApiOrigins').mockResolvedValue(['https://api.example.com']);
  const send = vi.spyOn(DefaultService, 'testApiRequest').mockResolvedValue({
    status: 'UP',
    valid: true,
    http: { status_code: 200, response_body: '{}' },
    actual: '',
    contentType: 'application/json',
    duration_ms: 120,
  });
  const save = vi.spyOn(DefaultService, 'saveApiRequest');
  render(
    <MemoryRouter>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ApiRequestsPage readOnly={false} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await screen.findByText('등록된 API가 없습니다.');
  fireEvent.click(screen.getByText('API 등록'));
  await waitFor(() => expect(screen.getByLabelText('테스트 실행')).toBeEnabled());
  expect(screen.getByRole('button', { name: 'API 등록' })).toBeDisabled();
  const url = screen.getByLabelText('요청 URL');
  fireEvent.change(url, { target: { value: 'https://other.example.com/test' } });
  fireEvent.click(screen.getByText('테스트 실행'));
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(url, { target: { value: 'https://api.example.com/test' } });
  fireEvent.click(screen.getByText('테스트 실행'));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p',
        instanceId: 'dev',
        requestBody: expect.objectContaining({ automatic: false, method: 'GET' }),
      }),
    ),
  );
  expect(await screen.findByText('HTTP 200')).toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
});

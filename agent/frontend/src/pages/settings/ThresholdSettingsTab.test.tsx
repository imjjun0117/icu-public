import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { selectOption } from '../../test-select';
import { ProjectScopeProvider, ProjectSelector } from '../../components/ProjectScope';
import { PermissionContext } from '../../components/PermissionContext';
import ThresholdSettingsTab from './ThresholdSettingsTab';

vi.mock('../../api', () => ({
  getProjects: vi.fn(async () => ({ items: [{ project_id: 'alpha', display_name: 'Alpha' }] })),
  getInstanceThresholds: vi.fn(async () => ({
    projectName: 'Alpha',
    instanceName: 'One',
    recipientEmails: [],
    metrics: [
      {
        metricKey: 'SYSTEM_CPU',
        warningValue: 0.8,
        criticalValue: 0.9,
        useDefault: false,
        recipientEmails: [],
      },
    ],
  })),
  getInstances: vi.fn(async () => ({ items: [{ instance_id: 'one', display_name: 'One' }] })),
  getInstanceThresholdCertificates: vi.fn(async () => []),
  saveInstanceThresholds: vi.fn(),
}));
afterEach(cleanup);

test('상단 프로젝트 변경 시 인스턴스 필터와 편집 창을 함께 초기화', async () => {
  render(
    <MemoryRouter initialEntries={['/settings/thresholds']}>
      <QueryClientProvider client={new QueryClient()}>
        <ProjectScopeProvider>
          <ProjectSelector />
          <ThresholdSettingsTab />
        </ProjectScopeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const project = screen.getByRole('combobox', { name: '프로젝트 선택' });
  const instance = screen.getByRole('combobox', { name: '인스턴스' });
  expect(instance).toBeDisabled();
  await waitFor(() => expect(project).not.toBeDisabled());
  await selectOption(project, 'Alpha');
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: '인스턴스' })).not.toBeDisabled(),
  );
  await selectOption(screen.getByRole('combobox', { name: '인스턴스' }), 'One');
  expect(await screen.findByText('CPU 사용률', { exact: true, selector: 'strong' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'CPU 사용률 수정' }));
  expect(await screen.findByRole('dialog', { name: '장애 규칙 수정' })).toBeVisible();
  // 편집 중 다른 프로젝트로 전환하면 이전 범위의 초안을 닫음
  await selectOption(project, '전체 프로젝트');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(
    screen.queryByText('CPU 사용률', { exact: true, selector: 'strong' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: '인스턴스' })).toBeDisabled();
});

test('조회 전용 계정도 규칙을 필터링할 수 있지만 등록·수정·삭제는 차단', async () => {
  render(
    <MemoryRouter initialEntries={['/settings/thresholds?project=alpha']}>
      <QueryClientProvider client={new QueryClient()}>
        <PermissionContext.Provider
          value={{ role: 'VIEWER', username: 'viewer', isAdmin: false, canWrite: false }}
        >
          <ProjectScopeProvider>
            <ThresholdSettingsTab />
          </ProjectScopeProvider>
        </PermissionContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByRole('button', { name: 'CPU 사용률 수정' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'CPU 사용률 삭제' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '규칙 등록' })).toBeDisabled();
  expect(screen.getByRole('combobox', { name: '측정 항목' })).toBeEnabled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

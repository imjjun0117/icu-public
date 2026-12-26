import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ProjectScopeProvider } from '../../../components/ProjectScope';
import { saveIncidentRules, saveRuleWorkspace } from '../../../api';
import IncidentRulesPage from './IncidentRulesPage';

vi.mock('../../../api', () => ({
  getProjects: async () => ({ items: [{ project_id: 'alpha', display_name: 'Alpha' }] }),
  getInstances: async () => ({ items: [{ instance_id: 'prod', display_name: '운영' }] }),
  getRuleWorkspace: async (_project: string, kind: string) => ({
    targets: [
      {
        name: kind === 'SSL' ? 'icu.example.org' : '로그인 확인',
        id: '1',
        enabled: false,
        revision: 0,
        available: true,
        mail: [],
      },
    ],
    changes: [],
    managerCount: 1,
    smtpEnabled: true,
  }),
  saveRuleWorkspace: vi.fn(async (_project, _kind, _instance, body) => ({
    targets: [{ ...body, name: '저장 대상', available: true, revision: 1 }],
    changes: [],
    managerCount: 1,
    smtpEnabled: true,
  })),
  getIncidentRules: async () => ({ revision: 0, rules: [], gapSeconds: 60 }),
  saveIncidentRules: vi.fn(async (_project, _instance, data) => ({ ...data, revision: 1 })),
  getResources: async () => ({ history: [], disks: [], disk_history: [] }),
  getDbPools: async () => ({ items: [], history: [] }),
  getSession: async () => ({ username: 'admin', role: 'ADMIN' }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function mount(readOnly = false) {
  render(
    <MemoryRouter initialEntries={['/settings/thresholds?project=alpha&instance=prod']}>
      <QueryClientProvider client={new QueryClient()}>
        <ProjectScopeProvider>
          <IncidentRulesPage readOnly={readOnly} />
        </ProjectScopeProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
test('처음 저장할 때 선택한 인스턴스와 명시적으로 켠 항목만 적용한다', async () => {
  mount();
  const toggle = await screen.findByRole('switch', { name: 'CPU 사용' });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  fireEvent.change(screen.getByLabelText('CPU 지속 시간'), { target: { value: '8' } });
  expect(saveIncidentRules).not.toHaveBeenCalled();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const save = screen.getByRole('button', { name: '저장' });
  fireEvent.click(save);
  expect(confirm).toHaveBeenCalledOnce();
  expect(saveIncidentRules).not.toHaveBeenCalled();
  fireEvent.click(save);
  await waitFor(() => expect(saveIncidentRules).toHaveBeenCalledOnce());
  const [project, instance, body] = vi.mocked(saveIncidentRules).mock.calls[0];
  expect([project, instance]).toEqual(['alpha', 'prod']);
  expect(body.rules).toHaveLength(6);
  expect(body.rules.filter((row) => row.enabled)).toEqual([
    { metric: 'SYSTEM_CPU', enabled: true, percent: 90, minutes: 8 },
  ]);
  expect(await screen.findByText('저장했습니다.')).toBeVisible();
});
test('선택한 항목의 규칙을 미리보고 취소해도 서버에 반영하지 않는다', async () => {
  mount();
  const toggle = await screen.findByRole('switch', { name: 'RAM 사용' });
  fireEvent.click(toggle);
  expect(screen.getByRole('heading', { name: 'RAM 사용률' })).toBeVisible();
  fireEvent.change(screen.getByLabelText('RAM 등록 기준'), { target: { value: '82' } });
  expect(screen.getByText('기준 82%')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(toggle).not.toBeChecked();
  expect(screen.queryByText('기준 82%')).toBeNull();
  expect(saveIncidentRules).not.toHaveBeenCalled();
});

test('조회 전용에서는 설정을 바꿀 수 없다', async () => {
  mount(true);
  expect(await screen.findByRole('switch', { name: 'CPU 사용' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: '저장' })).toBeNull();
});

test('API 점검 실패 조건과 미처리 메일은 선택한 대상에 함께 저장한다', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'API 점검' }));
  const enable = await screen.findByRole('switch', { name: '규칙 사용' });
  expect(screen.getByRole('heading', { name: /메일 발송/ })).toBeVisible();
  expect(screen.getByRole('switch', { name: '미처리 재알림 메일' })).toBeDisabled();
  expect(screen.getByText(/수동 점검은 직접 실행/)).toBeVisible();
  fireEvent.click(enable);
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  expect(saveRuleWorkspace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'API 점검 실패' }));
  fireEvent.click(screen.getByRole('switch', { name: '미처리 재알림 메일' }));
  expect(screen.getByRole('cell', { name: '꺼짐' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() =>
    expect(saveRuleWorkspace).toHaveBeenCalledWith(
      'alpha',
      'API',
      'prod',
      expect.objectContaining({
        id: '1',
        failures: 2,
        enabled: true,
        mail: [{ type: 'REMINDER', delay: 30, addresses: [], managers: true }],
      }),
    ),
  );
  expect(await screen.findByText('저장했습니다.')).toBeVisible();
  expect(screen.getByRole('cell', { name: '재알림' })).toBeVisible();
});
test('인증서 만료 사전 안내만 프로젝트 단위로 설정할 수 있다', async () => {
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'SSL 인증서' }));
  fireEvent.click(await screen.findByRole('button', { name: '메일 발송' }));
  expect(screen.getByRole('switch', { name: '장애 발생 메일' })).toBeDisabled();
  fireEvent.click(screen.getByRole('switch', { name: '만료 사전 안내 메일' }));
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() =>
    expect(saveRuleWorkspace).toHaveBeenCalledWith(
      'alpha',
      'SSL',
      undefined,
      expect.objectContaining({
        enabled: false,
        mail: [{ type: 'NOTICE', delay: 30, addresses: [], managers: true }],
      }),
    ),
  );
});

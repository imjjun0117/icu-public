import type { Page } from '@playwright/test';

// 피그마 설정 표본 데이터와 격리된 실패 응답. 운영 API 호출 차단
export const projects = [
  { project_id: 'sample-a', display_name: '샘플 서비스 A', enabled: true },
  { project_id: 'sample-b', display_name: '샘플 서비스 B', enabled: true },
  { project_id: 'sample-lab', display_name: '테스트 환경', enabled: false },
];
export const instances = ['live-01', 'live-02', 'stage-01'].map((instance_id, index) => ({
  project_id: 'sample-a',
  instance_id,
  display_name: ['운영 Collector 01', '운영 Collector 02', '스테이지 Collector'][index],
  environment: index === 2 ? 'staging' : 'production',
  host_name: null,
  agent_base_url: [
    'https://agent.example.com',
    'https://agent-02.example.com',
    'https://stage-agent.example.com',
  ][index],
  api_checks_enabled: true,
  poll_interval_seconds: index === 2 ? 60 : 30,
  enabled: index !== 2,
  status: index === 2 ? 'UNKNOWN' : 'UP',
  system_cpu_ratio: null,
  heap_ratio: null,
  db_pool: null,
  internal_checks: null,
  last_seen_at: '2026-10-28T01:34:00Z',
}));
export const roles = [
  ['ADMIN', '관리자', 1],
  ['OPERATOR', '운영자', 3],
  ['MONITOR_VIEWER', '관제 조회 담당', 2],
].map(([roleId, name, userCount]) => ({
  roleId,
  name,
  userCount,
  baseRole: roleId === 'MONITOR_VIEWER' ? 'VIEWER' : roleId,
  description: '',
  enabled: true,
  builtin: roleId !== 'MONITOR_VIEWER',
}));
export const users = ['admin.demo', 'operator.demo', 'viewer.demo'].map((username, index) => ({
  username,
  role: ['ADMIN', 'OPERATOR', 'MONITOR_VIEWER'][index],
  role_name: ['관리자', '운영자', '조회용'][index],
  enabled: index !== 2,
  project_ids: index === 0 ? [] : index === 1 ? ['sample-a', 'sample-b'] : ['sample-a'],
  created_at: '2026-10-01T00:00:00Z',
  updated_at: ['2026-10-27T05:10:00Z', '2026-10-26T00:30:00Z', '2026-10-24T09:20:00Z'][index],
}));
export const menus = [
  ['dashboard', '종합 현황', '/', 10],
  ['incidents', '장애 관리', '/incidents', 20],
  ['projects', '자원 현황', '/resources', 30],
  ['certificates', '인증서 관리', '/certificates', 70],
  ['settings', '설정', '/settings', 80],
].map(([menuId, label, route, sortOrder]) => ({
  menuId,
  label,
  route,
  sortOrder,
  enabled: true,
  canRead: true,
  canWrite: true,
}));
export const certificates = ['api.example.com', 'admin.example.com', 'lab.example.com'].map(
  (hostname, index) => ({
    certificate_target_id: index + 1,
    project_id: index === 2 ? 'sample-b' : 'sample-a',
    hostname,
    sni_hostname: index === 2 ? '' : hostname,
    port: index === 2 ? 8443 : 443,
    enabled: index !== 2,
    check_interval_minutes: [60, 30, 120][index],
    status: 'UP',
    days_remaining: 90,
  }),
);
const rule = (metricKey, warningValue, criticalValue, other = {}) => ({
  metricKey,
  warningValue,
  criticalValue,
  defaultWarningValue: warningValue,
  defaultCriticalValue: criticalValue,
  useDefault: false,
  recipientEmails: [],
  ...other,
});
export async function mockSettings(page: Page) {
  await page
    .context()
    .addCookies([
      { name: 'XSRF-TOKEN', value: 'settings-visual-test', url: 'http://127.0.0.1:5173' },
    ]);
  await page.route('**/api/v1/**', async (route) => {
    const r = route.request();
    const url = new URL(r.url());
    const path = url.pathname;
    let json: unknown = { items: [], total: 0, page: 0, size: 50 };
    if (!['GET', 'HEAD'].includes(r.method()))
      return route.fulfill({ status: 503, json: { code: 'WRITE_FAILED' } });
    if (path.endsWith('/session/me')) json = { username: 'admin.demo', role: 'ADMIN' };
    else if (path.endsWith('/projects'))
      json = { items: projects, total: projects.length, page: 0, size: 200 };
    else if (path.endsWith('/instances'))
      json = { items: instances, total: instances.length, page: 0, size: 200 };
    else if (path.endsWith('/certificates') && !path.includes('/thresholds'))
      json = { items: certificates, total: 3, page: 0, size: 50 };
    else if (path.endsWith('/roles')) json = roles;
    else if (path.endsWith('/menus')) json = menus;
    else if (path.endsWith('/permissions'))
      json = roles.flatMap((r) =>
        [
          'settings_projects',
          'settings_instances',
          'settings_thresholds',
          'settings_certificates',
        ].map((menuId, index) => ({
          role: r.roleId,
          menuId,
          label: [
            '설정 · 프로젝트 관리',
            '설정 · 인스턴스 관리',
            '설정 · 장애 규칙 등록',
            '설정 · 인증서 대상 관리',
          ][index],
          canRead: true,
          canWrite: r.baseRole !== 'VIEWER',
        })),
      );
    else if (/\/roles\/[^/]+\/users$/.test(path)) {
      const role = path.split('/roles/')[1].split('/')[0];
      json = users.map((u) => ({ ...u, assigned: u.role === role }));
    } else if (path.endsWith('/users')) json = { items: users, total: 3, page: 0, size: 50 };
    else if (path.endsWith('/audit'))
      json = {
        items: ['admin.demo', 'operator.demo', 'admin.demo', 'viewer.demo'].map((actor, index) => ({
          audit_id: index + 1,
          occurred_at: [
            '2026-10-28T01:34:00Z',
            '2026-10-28T00:11:00Z',
            '2026-10-27T08:05:00Z',
            '2026-10-27T05:42:00Z',
          ][index],
          actor,
          entity_type: ['instances', 'check_definitions', 'certificate_targets', 'LOG_VIEW'][index],
          target_id: [
            'sample-a/live-01',
            'sample-a/live-01',
            'api.example.com',
            'sample-a/live-02',
          ][index],
          action: index === 3 ? 'READ' : 'UPDATE',
          outcome: 'SUCCESS',
          before_values: index === 3 ? null : { enabled: false },
          after_values: index === 3 ? null : { enabled: true },
        })),
        total: 34,
        page: Number(url.searchParams.get('page') || 0),
        size: 50,
      };
    else if (path.endsWith('/connection'))
      json = {
        connection_enabled: true,
        state: 'CONNECTED',
        last_received_at: '2026-10-28T01:34:00Z',
      };
    else if (path.endsWith('/xlog-settings')) json = { enabled: path.includes('sample-a') };
    else if (path.endsWith('/thresholds/certificates')) json = [{ id: 1, label: 'TLS 인증서 A' }];
    else if (path.endsWith('/thresholds') && path.includes('/instances/'))
      json = {
        projectId: 'sample-a',
        instanceId: path.split('/instances/')[1].split('/')[0],
        projectName: '샘플 서비스 A',
        instanceName: instances.find((i) => path.includes('/' + i.instance_id + '/'))?.display_name,
        metrics: path.includes('live-01')
          ? [
              rule('SYSTEM_CPU', 0.8, 0.9),
              rule('JVM_HEAP', 0.8, 0.9),
              rule('API_LATENCY_MS', 2000, 5000),
            ]
          : path.includes('live-02')
            ? [
                rule('CERTIFICATE_DAYS', 30, 7, {
                  certificateTargetId: 1,
                  certificateTargetLabel: 'TLS 인증서 A',
                }),
              ]
            : [],
        recipientEmails: [],
      };
    return route.fulfill({ json });
  });
}

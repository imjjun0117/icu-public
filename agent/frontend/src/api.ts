// Agent 서버 API 호출 및 세션 오류 처리
import type {
  CertificatePage,
  CertificateWrite,
  CheckPage,
  Dashboard,
  DbPoolResponse,
  InstancePage,
  InstanceUpdate,
  InstanceWrite,
  ProjectPage,
  ProjectWrite,
  ResourceResponse,
  SessionUser,
  CheckSettingsWrite,
  ServiceProfile,
} from './generated';
import { ApiError, DefaultService, OpenAPI, Status } from './generated';
import type { Incident, IncidentAction } from './generated';

export function getIncidentInbox(
  project: string,
  instance: string,
  days: 1 | 7 | 30,
  resolution: 'ALL' | 'PENDING' | 'RESOLVED' | 'FALSE_POSITIVE',
  page: number,
) {
  return DefaultService.listIncidents({ project, instance, days, resolution, page, size: 10 });
}

export function getIncidents(project: string, state: Incident['state'] | 'ACTIVE' | '', page = 0) {
  return DefaultService.listIncidents({ project: project || undefined, state, page, size: 50 });
}

export function getIncident(id: number) {
  return DefaultService.getIncident({ id });
}

export function getIncidentEvidence(id: number, at?: string) {
  return DefaultService.getIncidentEvidence({ id, at });
}

export function actOnIncident(id: number, requestBody: IncidentAction) {
  return DefaultService.actOnIncident({ id, requestBody });
}
import type { LogWrite } from './generated';
export type { LogSource, LogWrite } from './generated';

export function getLogs(projectId: string, instanceId: string) {
  return DefaultService.listLogs({ projectId, instanceId });
}
export function saveLog(projectId: string, instanceId: string, value: LogWrite, logId?: number) {
  return logId === undefined
    ? DefaultService.createLog({ projectId, instanceId, requestBody: value })
    : DefaultService.updateLog({ projectId, instanceId, logId, requestBody: value });
}
export function readLog(projectId: string, instanceId: string, logId: number, cursor?: string) {
  return DefaultService.readLog({ projectId, instanceId, logId, cursor });
}

import type { ChartPeriod } from './utils/chartPeriod';

export type ApiCheck = CheckPage['items'][number];

export const LOGIN_PATH = '/login';

// 세션이 거부되면 API 사용 전 재로그인 필요
export function isUnauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

OpenAPI.WITH_CREDENTIALS = true;
OpenAPI.CREDENTIALS = 'same-origin';
OpenAPI.HEADERS = async () => {
  let csrf = csrfCookie();
  if (!csrf) {
    await fetch('/login', { cache: 'no-store', credentials: 'same-origin' });
    csrf = csrfCookie();
  }
  const headers: Record<string, string> = csrf
    ? { 'X-XSRF-TOKEN': maskCsrfToken(decodeURIComponent(csrf.substring('XSRF-TOKEN='.length))) }
    : {};
  return headers;
};

function csrfCookie() {
  return document.cookie.split('; ').find((cookie) => cookie.startsWith('XSRF-TOKEN='));
}

function maskCsrfToken(token: string) {
  const tokenBytes = new TextEncoder().encode(token);
  const randomBytes = crypto.getRandomValues(new Uint8Array(tokenBytes.length));
  const combined = new Uint8Array(tokenBytes.length * 2);
  combined.set(randomBytes);
  combined.set(
    tokenBytes.map((byte, index) => byte ^ randomBytes[index]),
    tokenBytes.length,
  );
  return btoa(String.fromCharCode(...combined))
    .replaceAll('+', '-')
    .replaceAll('/', '_');
}

export function getSession(): Promise<SessionUser> {
  return DefaultService.getSession();
}

export function logout(): Promise<void> {
  return DefaultService.logout();
}

export function getDashboard(
  period: ChartPeriod = '24h',
  project = '',
  instance = '',
): Promise<Dashboard> {
  return DefaultService.getDashboard({ period, project, instance, includeHistory: false });
}

export function getProjects(): Promise<ProjectPage> {
  return DefaultService.listProjects({ page: 0, size: 200, sort: 'project_id,asc' });
}

export function getInstances(projectId: string): Promise<InstancePage> {
  return DefaultService.listInstances({ projectId, page: 0, size: 200 });
}

export function getResources(
  projectId: string,
  instanceId: string,
  period: ChartPeriod,
): Promise<ResourceResponse> {
  return DefaultService.getResources({
    projectId,
    instanceId,
    period,
    maxPoints: ['5m', '15m', '1h', '24h'].includes(period) ? 20000 : 1000,
  });
}

export function getDbPools(
  projectId: string,
  instanceId: string,
  period: ChartPeriod,
): Promise<DbPoolResponse> {
  return DefaultService.getDbPools({
    projectId,
    instanceId,
    period,
    maxPoints: ['5m', '15m', '1h', '24h'].includes(period) ? 20000 : 1000,
  });
}

export function getInternalChecks(
  projectId: string,
  instanceId: string,
  usage = '',
): Promise<CheckPage> {
  return DefaultService.listInternalChecks({
    projectId,
    instanceId,
    page: 0,
    size: 200,
    monitoringEnabled: usage === 'used' ? true : usage === 'unused' ? false : undefined,
  });
}

export async function getApiChecks(filters: Record<string, string>): Promise<CheckPage> {
  const load = (page: number) =>
    DefaultService.listApiChecks({
      page,
      size: 200,
      sort: 'checked_at,desc',
      status: statusFilter(filters.status),
      project: filters.project || undefined,
      instance: filters.instance || undefined,
      direction: directionFilter(filters.direction),
      name: filters.name || undefined,
      monitoringEnabled:
        filters.usage === 'used' ? true : filters.usage === 'unused' ? false : undefined,
    });
  const result = await load(0);
  // 상태 탭의 건수와 목록은 같은 범위의 점검 결과에서 계산한다.
  for (let page = 1; page * result.size < result.total && result.size > 0; page++) {
    const next = await load(page);
    result.items.push(...next.items);
  }
  return result;
}

export function runApiCheck(
  projectId: string,
  instanceId: string,
  checkId: string,
  preview?: boolean,
) {
  return DefaultService.runApiCheck({ projectId, instanceId, checkId, preview });
}

export function saveApiCheckUsage(check: ApiCheck, enabled: boolean): Promise<void> {
  return DefaultService.updateApiCheckUsage({
    projectId: check.project_id,
    instanceId: check.instance_id,
    checkId: check.check_id,
    requestBody: { enabled },
  });
}

export function saveCheckSettings(check: ApiCheck, settings: CheckSettingsWrite): Promise<void> {
  return DefaultService.updateCheckSettings({
    projectId: check.project_id,
    instanceId: check.instance_id,
    checkId: check.check_id,
    requestBody: settings,
  });
}

export function saveServiceProfile(check: ApiCheck, profile: ServiceProfile | null): Promise<void> {
  return DefaultService.updateServiceProfile({
    projectId: check.project_id,
    instanceId: check.instance_id,
    checkId: check.check_id,
    requestBody: { profile },
  });
}

export function getCertificates(
  filters: Record<string, string> = {},
  page = 0,
  size = 200,
): Promise<CertificatePage> {
  return DefaultService.listCertificates({
    instance: filters.instance || undefined,
    page,
    size,
    sort: 'hostname,asc',
    status: statusFilter(filters.status),
    project: filters.project || undefined,
  });
}

export function checkCertificate(id: number) {
  return DefaultService.checkCertificate({ id });
}

export function createProject(value: ProjectWrite) {
  return DefaultService.createProject({ requestBody: value }).then(() => undefined);
}

export function disableProject(projectId: string) {
  return DefaultService.disableProject({ projectId });
}

export function deleteProjectPermanently(projectId: string) {
  return DefaultService.deleteProjectPermanently({ projectId });
}

export function createInstance(projectId: string, value: InstanceWrite) {
  return DefaultService.createInstance({ projectId, requestBody: value }).then(() => undefined);
}

export function updateInstance(projectId: string, instanceId: string, value: InstanceUpdate) {
  return DefaultService.updateInstance({ projectId, instanceId, requestBody: value }).then(
    () => undefined,
  );
}

export function testInstance(projectId: string, instanceId: string) {
  return DefaultService.testInstance({ projectId, instanceId });
}

export function disableInstance(projectId: string, instanceId: string) {
  return DefaultService.disableInstance({ projectId, instanceId });
}

export function deleteInstancePermanently(projectId: string, instanceId: string) {
  return DefaultService.deleteInstancePermanently({ projectId, instanceId });
}

export function createCertificate(value: CertificateWrite) {
  return DefaultService.createCertificate({ requestBody: value }).then(() => undefined);
}

export function updateCertificate(id: number, value: CertificateWrite) {
  return DefaultService.updateCertificate({ id, requestBody: value }).then(() => undefined);
}

export function disableCertificate(id: number) {
  return DefaultService.disableCertificate({ id });
}

function statusFilter(value: string | undefined): Status | undefined {
  return Object.values(Status).includes(value as Status) ? (value as Status) : undefined;
}

function directionFilter(value: string | undefined): 'INTERNAL' | 'EXTERNAL' | undefined {
  return value === 'INTERNAL' || value === 'EXTERNAL' ? value : undefined;
}

export async function getUsers() {
  const first = await DefaultService.listUsers({ page: 0, size: 200 });
  const items = [...first.items];
  for (let page = 1; page * first.size < first.total; page++) {
    const next = await DefaultService.listUsers({ page, size: first.size });
    items.push(...next.items);
  }
  return items;
}
export function createUser(value: import('./generated').UserWrite) {
  return DefaultService.createUser({ requestBody: value });
}
export function updateUser(value: import('./generated').UserWrite) {
  return DefaultService.updateUser({ username: value.username, requestBody: value });
}
export function getAudit(
  page = 0,
  project = '',
  actor = '',
  size = 50,
  filters: Pick<
    Parameters<typeof DefaultService.listAudit>[0],
    'kind' | 'days' | 'outcome' | 'q' | 'ascending'
  > = {},
) {
  return DefaultService.listAudit({
    ...filters,
    page,
    size,
    project: project || undefined,
    actor: actor || undefined,
  });
}

export function getRuleWorkspace(
  projectId: string,
  kind: 'RESOURCE' | 'API' | 'SSL',
  instanceId?: string,
) {
  return DefaultService.getRuleWorkspace({ projectId, kind, instanceId });
}

export function saveRuleWorkspace(
  projectId: string,
  kind: 'API' | 'SSL',
  instanceId: string | undefined,
  requestBody: import('./generated').TargetRule,
) {
  return DefaultService.saveRuleWorkspace({ projectId, kind, instanceId, requestBody });
}

export function getIncidentRules(projectId: string, instanceId: string) {
  return DefaultService.getIncidentRules({ projectId, instanceId });
}

export function saveIncidentRules(
  projectId: string,
  instanceId: string,
  requestBody: import('./generated').IncidentRules,
) {
  return DefaultService.saveIncidentRules({ projectId, instanceId, requestBody });
}

export function getInstanceThresholds(projectId: string, instanceId: string) {
  return DefaultService.getInstanceThresholds({ projectId, instanceId });
}

export function saveInstanceThresholds(
  projectId: string,
  instanceId: string,
  value: import('./generated').InstanceThresholdWrite,
) {
  return DefaultService.saveInstanceThresholds({ projectId, instanceId, requestBody: value });
}

export function getInstanceThresholdCertificates(projectId: string, instanceId: string) {
  return DefaultService.getInstanceThresholdCertificates({ projectId, instanceId });
}

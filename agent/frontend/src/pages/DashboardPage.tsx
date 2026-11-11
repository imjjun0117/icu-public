import { Disclosure, PageTitle, Form, Select } from '../components/ui';

// 선택 프로젝트·인스턴스의 상태와 자원 차트 표시
import { chartPeriods, liveWindowMs, type ChartPeriod } from '../utils/chartPeriod';
import { Alert, Typography } from 'antd';
import { useState } from 'react';
import {
  DatabaseOutlined,
  DashboardOutlined,
  BlockOutlined,
  CodeOutlined,
  HddOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import UsageMeter from '../components/ui/UsageMeter';
import Surface from '../components/ui/Surface';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getDashboard, getResources, getDbPools } from '../api';
import type { DashboardProject, DashboardStatusCause, ResourceResponse } from '../generated';
import MetricChart, { type NamedMetricSeries } from '../components/MetricChart';
import ResourceUsage from '../components/ResourceUsage';
import ServiceInfoCard from '../components/ServiceInfoCard';
import { Empty, Failure, Loading } from '../components/QueryState';
import { formatCount, formatPercent } from '../utils/format';
import { checkFailure, checkName } from '../utils/checkPresentation';
import { ProjectSelector, useProjectScope } from '../components/ProjectScope';
import InstanceScope from '../components/InstanceScope';
import XlogOverview from '../components/XlogOverview';
import { usePermissions } from '../components/PermissionContext';
import './dashboard.css';

export default function DashboardPage() {
  return (
    <div className="dashboard-page ui-page ui-page--fluid ui-page--start">
      <DashboardContent />
    </div>
  );
}

function DashboardContent() {
  const { project } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const instance = params.get('instance') ?? '';
  const requestedPeriod = params.get('period') ?? '15m';
  const period: ChartPeriod = Object.hasOwn(chartPeriods, requestedPeriod)
    ? (requestedPeriod as ChartPeriod)
    : '15m';
  const permissions = usePermissions();
  const canReadIncidents =
    permissions.isAdmin ||
    Boolean(permissions.menus?.some((menu) => menu.menuId === 'incidents' && menu.canRead));
  const canReadProjects =
    permissions.isAdmin ||
    Boolean(permissions.menus?.some((menu) => menu.menuId === 'projects' && menu.canRead));
  const query = useQuery({
    queryKey: ['dashboard', period, project, instance],
    queryFn: () => getDashboard(period, project, instance),
    enabled: Boolean(project && instance),
    refetchInterval: liveWindowMs(period) ? 5_000 : 15_000,
  });
  const filters = (
    <>
      <PageTitle
        className="dashboard-heading"
        title="종합 현황"
        description={
          <>
            <span className="dashboard-desktop-intro">
              선택한 인스턴스의 상태를 확인하고 이상 근거에서 바로 조치로 이동합니다.
            </span>
            <span className="dashboard-mobile-intro">인스턴스 상태와 이상 근거를 확인합니다.</span>
          </>
        }
        descriptionClassName="dashboard-intro"
      />
      <div className="dashboard-mobile-scope-title">조회 범위</div>
      <Form layout="vertical" className="dashboard-scope-toolbar" aria-label="대시보드 조회 범위">
        <Form.Item label="프로젝트" htmlFor="dashboard-project-select">
          <ProjectSelector id="dashboard-project-select" ariaLabel="대시보드 프로젝트 필터" />
        </Form.Item>
        <InstanceScope
          key={project}
          project={project}
          instance={instance}
          defaultFirst
          onChange={(value) => {
            params.set('project', project);
            params.set('instance', value);
            setParams(params, { replace: true });
          }}
        />
        <Form.Item label="조회 기간" htmlFor="dashboard-period">
          <Select
            id="dashboard-period"
            aria-label="관제 조회 기간"
            aria-describedby="dashboard-period-help"
            value={period}
            onChange={(value) => {
              params.set('period', value);
              setParams(params);
            }}
            options={Object.entries(chartPeriods).map(([value, label]) => ({ value, label }))}
          />
        </Form.Item>
        <span id="dashboard-period-help" className="visually-hidden">
          최근 수집 데이터 기준
        </span>
        <span className="dashboard-mobile-refresh">
          {liveWindowMs(period) ? '5초마다 갱신' : '15초마다 갱신'}
        </span>
      </Form>
    </>
  );
  if (!project || !instance) {
    return (
      <>
        {filters}
        <Empty>프로젝트와 인스턴스를 선택하세요.</Empty>
      </>
    );
  }
  if (query.isPending) {
    return (
      <>
        {filters}
        <Loading />
      </>
    );
  }
  if (!query.data) {
    return (
      <>
        {filters}
        <Failure />
      </>
    );
  }
  const data = query.data;
  const selectedProject = data.projects.find((item) => item.project_id === project);
  const selectedInstance = selectedProject?.instances.find((item) => item.instance_id === instance);
  const causes = (data.status_causes ?? []).filter(
    (cause) =>
      cause.project_id === project && (!cause.instance_id || cause.instance_id === instance),
  );
  const balances = (data.service_balances ?? []).filter(
    (item) => item.project_id === project && item.instance_id === instance,
  );
  const scope = new URLSearchParams({ project, instance });
  return (
    <>
      {filters}
      {query.isError && (
        <Alert type="warning" showIcon message="갱신에 실패해 마지막 데이터를 표시합니다." />
      )}
      <div className="dashboard-summary" aria-label="선택 인스턴스 요약">
        <Surface className="dashboard-summary-card" bodyClassName="ui-kpi">
          <span className="ui-kpi__label">수집 상태</span>
          <strong
            className="ui-kpi__value ui-status"
            data-status={
              selectedInstance?.collection_status ?? selectedInstance?.status ?? 'UNKNOWN'
            }
          >
            {
              { UP: '정상', WARN: '수집 지연', DOWN: '수집 중단', UNKNOWN: '수집 전' }[
                selectedInstance?.collection_status ?? selectedInstance?.status ?? 'UNKNOWN'
              ]
            }
          </strong>
          <span className="ui-kpi__note dashboard-last-seen">
            최근{' '}
            <time title={selectedInstance?.last_seen_at ?? undefined}>
              {formatTime(selectedInstance?.last_seen_at)}
            </time>
          </span>
        </Surface>
        <Surface className="dashboard-summary-card" bodyClassName="ui-kpi">
          <span className="ui-kpi__label">실패 API</span>
          <strong
            className="ui-kpi__value ui-status"
            data-status={data.failed_api_count ? 'DOWN' : 'UP'}
          >
            {formatCount(data.failed_api_count)}
          </strong>
          <Link
            className="ui-kpi__note"
            aria-label={`실패 API ${data.failed_api_count}개 목록`}
            to={`/api-monitoring?${scope}&status=DOWN&usage=used`}
          >
            실패 요청 확인 →
          </Link>
        </Surface>
        <Surface className="dashboard-summary-card" bodyClassName="ui-kpi">
          <span className="ui-kpi__label">만료 예정 인증서</span>
          <strong className="ui-kpi__value dashboard-certificate-value">
            {formatCount(data.expiring_certificate_count)}
          </strong>
          <Link
            className="ui-kpi__note"
            aria-label={`만료 예정 인증서 ${data.expiring_certificate_count}개 목록`}
            to={`/certificates?${scope}&expiry=soon`}
          >
            인증서 목록 →
          </Link>
        </Surface>
        <Surface className="dashboard-summary-card" bodyClassName="ui-kpi">
          <span className="ui-kpi__label">확인 필요</span>
          <strong className="ui-kpi__value dashboard-attention-value">
            {formatCount(causes.length)}
          </strong>
          <a className="ui-kpi__note" href="#dashboard-issues" aria-label="확인 필요 항목 보기">
            이상 근거 보기 ↓
          </a>
        </Surface>
      </div>
      <div
        className={`dashboard-priority-grid${causes.length === 0 ? ' dashboard-priority-grid--clear' : ''}`}
      >
        <Surface
          id="dashboard-issues"
          tabIndex={-1}
          className="issue-panel"
          title={causes.length === 0 ? '확인할 항목 없음' : `확인 필요 ${causes.length}건`}
          action={
            canReadIncidents && (
              <Link to={`/incidents?${new URLSearchParams({ project, state: 'ACTIVE' })}`}>
                장애 관리대장 →
              </Link>
            )
          }
        >
          <div className="issue-scroll" role="region" tabIndex={0} aria-label="상태 이상 목록">
            {causes.length === 0 ? (
              <div className="dashboard-empty-state" role="status">
                <span className="dashboard-empty-state__icon" aria-hidden="true">
                  <CheckCircleOutlined />
                </span>
                <div>
                  <strong>현재 확인이 필요한 항목이 없습니다.</strong>
                  <p>새로운 이상 항목이 감지되면 여기에 표시됩니다.</p>
                </div>
              </div>
            ) : (
              causes.map((cause, index) => (
                <div
                  className="dashboard-issue-row"
                  data-status={cause.status}
                  key={`${cause.kind}-${cause.subject_id}-${index}`}
                >
                  <Typography.Text
                    className="dashboard-issue-severity"
                    type={
                      cause.status === 'DOWN'
                        ? 'danger'
                        : cause.status === 'WARN'
                          ? 'warning'
                          : 'secondary'
                    }
                  >
                    {cause.status === 'DOWN' ? '위험' : cause.status === 'WARN' ? '경고' : '미수집'}
                  </Typography.Text>
                  <div>
                    <Link className="dashboard-issue-subject" to={causeLink(cause)}>
                      {causeSubject(cause)}
                    </Link>
                    <Typography.Paragraph type="secondary">
                      <span>{causeCategory(cause)}</span> · <span>{causeReason(cause)}</span>
                    </Typography.Paragraph>
                  </div>
                  <time title={formatTime(cause.observed_at)}>
                    {cause.observed_at
                      ? new Date(cause.observed_at).toLocaleTimeString('ko-KR', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })
                      : '미수집'}
                  </time>
                </div>
              ))
            )}
          </div>
        </Surface>
        <Surface title="외부 서비스 정보" className="dashboard-external-service">
          {balances.length > 0 ? (
            <section className="service-balances" aria-label="선택 프로젝트 서비스 정보">
              <div className="service-balance-grid">
                {balances.map((check) => (
                  <ServiceInfoCard
                    key={check.check_id}
                    check={check}
                    embedded
                    showServer={false}
                    action={
                      <Link
                        to={`/api-monitoring?${scope}&check=${encodeURIComponent(check.check_id)}`}
                      >
                        요청 기록 확인 →
                      </Link>
                    }
                  />
                ))}
              </div>
            </section>
          ) : (
            <Typography.Text type="secondary">표시할 외부 서비스 정보가 없습니다.</Typography.Text>
          )}
        </Surface>
      </div>
      {selectedProject && selectedInstance ? (
        <InstanceDashboard
          key={`${project}/${instance}/${period}`}
          project={{ ...selectedProject, instances: [selectedInstance] }}
          period={period}
          canRead={canReadProjects}
          showXlog={
            permissions.isAdmin ||
            Boolean(permissions.menus?.some((menu) => menu.menuId === 'xlog' && menu.canRead))
          }
        />
      ) : (
        <Empty>선택한 인스턴스의 정보가 없습니다.</Empty>
      )}
    </>
  );
}

function InstanceDashboard({
  project,
  period,
  canRead,
  showXlog,
}: {
  project: DashboardProject;
  period: ChartPeriod;
  canRead: boolean;
  showXlog: boolean;
}) {
  const instance = project.instances[0];
  const [diskId, setDiskId] = useState('');
  const query = useQuery({
    queryKey: ['resources', project.project_id, instance.instance_id, period],
    queryFn: () => getResources(project.project_id, instance.instance_id, period),
    enabled: canRead,
    refetchInterval: liveWindowMs(period) ? 5_000 : 15_000,
    retry: false,
  });
  const pools = useQuery({
    queryKey: ['pools', project.project_id, instance.instance_id, period],
    queryFn: () => getDbPools(project.project_id, instance.instance_id, period),
    enabled: canRead,
    refetchInterval: liveWindowMs(period) ? 5_000 : 15_000,
    retry: false,
  });
  const resource = query.data;
  const latest = resource?.latest;
  const series = resourceSeries(project, [resource]);
  const diskOptions = new Map(series.disk.map((item) => [item.id, item.id ?? '디스크']));
  for (const disk of resource?.disks ?? []) {
    diskOptions.set(disk.path_id, disk.path_display);
  }
  const selectedDiskId = diskOptions.has(diskId) ? diskId : diskOptions.keys().next().value;
  const selectedDisk = resource?.disks?.find((disk) => disk.path_id === selectedDiskId);
  const selectedDiskSeries = series.disk.filter((item) => item.id === selectedDiskId);
  const diskSelector =
    diskOptions.size > 1 ? (
      <Select
        className="dashboard-disk-select"
        aria-label="디스크 볼륨"
        size="small"
        variant="borderless"
        value={selectedDiskId}
        onChange={setDiskId}
        options={[...diskOptions].map(([value, label]) => ({ value, label }))}
      />
    ) : undefined;
  const context = `${project.display_name} / ${instance.display_name}`;
  return (
    <section className="instance-dashboard" aria-label={context}>
      {resource && (resource.stale || query.isError) && (
        <Alert type="warning" showIcon message="마지막 정상 자원 데이터를 표시합니다." />
      )}
      <div className="instance-context" aria-label="인스턴스 상태">
        <Typography.Title level={2}>자원 추이 · {chartPeriods[period]}</Typography.Title>
        <Typography.Text type="secondary">
          최근 수집 <time>{formatTime(latest?.central_received_at ?? instance.last_seen_at)}</time>
        </Typography.Text>
      </div>
      {!canRead ? (
        <Alert type="info" showIcon title="인스턴스 자원 조회 권한이 없습니다." />
      ) : query.isPending ? (
        <Loading />
      ) : !resource ? (
        <Failure message="인스턴스 자원을 불러오지 못했습니다." />
      ) : (
        <div className="instance-chart-grid">
          <div className="dashboard-resource-grid">
            <Disclosure title="CPU" value={formatPercent(safeRatio(latest?.system_cpu_ratio, 1))}>
              <MetricChart
                dense
                liveWindow={liveWindowMs(period)}
                context={context}
                title="CPU"
                headingAction={
                  <Link
                    aria-label="CPU 상세 보기"
                    to={`/resources?${new URLSearchParams({ project: project.project_id, instance: instance.instance_id, period, tab: 'cpu' })}`}
                  >
                    상세
                  </Link>
                }
                headingIcon={<DashboardOutlined />}
                points={[]}
                series={series.cpu}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                summary={
                  <ResourceUsage
                    dense
                    capacityLabel="CPU"
                    used={latest?.system_cpu_ratio}
                    total={1}
                    unit="ratio"
                  />
                }
              />
            </Disclosure>
            <Disclosure
              title="RAM"
              value={formatPercent(
                safeRatio(latest?.physical_memory_used_bytes, latest?.physical_memory_total_bytes),
              )}
            >
              <MetricChart
                dense
                liveWindow={liveWindowMs(period)}
                context={context}
                title="RAM"
                headingAction={
                  <Link
                    aria-label="RAM 상세 보기"
                    to={`/resources?${new URLSearchParams({ project: project.project_id, instance: instance.instance_id, period, tab: 'memory' })}`}
                  >
                    상세
                  </Link>
                }
                headingIcon={<BlockOutlined />}
                points={[]}
                series={series.ram}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                summary={
                  <ResourceUsage
                    dense
                    used={latest?.physical_memory_used_bytes}
                    total={latest?.physical_memory_total_bytes}
                    capacityLabel="전체 RAM"
                  />
                }
              />
            </Disclosure>
            <Disclosure
              title="JVM Heap"
              value={formatPercent(safeRatio(latest?.heap_used_bytes, latest?.heap_max_bytes))}
            >
              <MetricChart
                dense
                liveWindow={liveWindowMs(period)}
                context={context}
                title="JVM Heap"
                headingAction={
                  <Link
                    aria-label="JVM Heap 상세 보기"
                    to={`/resources?${new URLSearchParams({ project: project.project_id, instance: instance.instance_id, period, tab: 'jvm' })}`}
                  >
                    상세
                  </Link>
                }
                headingIcon={<CodeOutlined />}
                points={[]}
                series={series.heap}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                summary={
                  <ResourceUsage
                    dense
                    used={latest?.heap_used_bytes}
                    total={latest?.heap_max_bytes}
                    capacityLabel="최대 힙"
                  />
                }
              />
            </Disclosure>
            <Disclosure
              title={
                diskOptions.size === 1 ? `디스크 ${diskOptions.get(selectedDiskId)}` : '디스크'
              }
              value={formatPercent(safeRatio(selectedDisk?.used_bytes, selectedDisk?.total_bytes))}
              action={diskSelector}
            >
              <MetricChart
                dense
                liveWindow={liveWindowMs(period)}
                context={context}
                title={
                  diskOptions.size === 1 ? `디스크 ${diskOptions.get(selectedDiskId)}` : '디스크'
                }
                headingIcon={<HddOutlined />}
                headingAction={
                  <>
                    <Link
                      aria-label="디스크 상세 보기"
                      to={`/resources?${new URLSearchParams({ project: project.project_id, instance: instance.instance_id, period, tab: 'disk', disk: selectedDiskId ?? '' })}`}
                    >
                      상세
                    </Link>
                    {diskSelector}
                  </>
                }
                points={[]}
                series={selectedDiskSeries}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                summary={
                  <ResourceUsage
                    dense
                    used={selectedDisk?.used_bytes}
                    total={selectedDisk?.total_bytes}
                    capacityLabel="전체 볼륨"
                  />
                }
              />
            </Disclosure>
          </div>
          {showXlog && (
            <XlogOverview compact project={project.project_id} instance={instance.instance_id} />
          )}
        </div>
      )}
      <Surface
        title={
          <span className="ui-icon-title">
            <span className="ui-title-icon">
              <DatabaseOutlined aria-hidden="true" />
            </span>
            DB Connection
          </span>
        }
        className="dashboard-pool-card"
        role="region"
        aria-label="DB Connection"
        action={
          canRead ? (
            <Link
              to={`/resources?${new URLSearchParams({ project: project.project_id, instance: instance.instance_id, period, tab: 'db' })}`}
            >
              풀 상세 →
            </Link>
          ) : undefined
        }
      >
        {!canRead ? (
          <Alert type="info" showIcon title="DB 연결 풀 조회 권한이 없습니다." />
        ) : pools.isPending ? (
          <Loading />
        ) : !pools.data ? (
          <Failure message="DB 연결 풀을 불러오지 못했습니다." />
        ) : (
          <>
            {(pools.data.stale || pools.isError) && (
              <Alert type="warning" showIcon message="마지막 정상 DB 풀 데이터를 표시합니다." />
            )}
            {!pools.data.items.length ? (
              <Empty>DB Pool 수집이 지원되지 않거나 수집된 풀이 없습니다.</Empty>
            ) : (
              <div className="dashboard-pool-grid">
                {pools.data.items.map((pool) => (
                  <section
                    className="dashboard-pool"
                    key={pool.pool_id}
                    aria-label={`${pool.name} 연결 풀`}
                  >
                    <header className="dashboard-pool-heading">
                      {safeRatio(pool.active, pool.max_size) != null && (
                        <span className="dashboard-pool-ratio">
                          사용률{' '}
                          <strong>{formatPercent(safeRatio(pool.active, pool.max_size))}</strong>
                        </span>
                      )}
                    </header>
                    <dl className="dashboard-pool-metrics">
                      <div>
                        <dt>사용 중 / 최대</dt>
                        <dd className="dashboard-pool-active">
                          {pool.active == null ? '미수집' : formatCount(pool.active)}
                          <span>
                            / {pool.max_size == null ? '미수집' : formatCount(pool.max_size)}
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt>유휴 연결</dt>
                        <dd data-missing={pool.idle == null}>
                          {pool.idle == null ? '미수집' : formatCount(pool.idle)}
                        </dd>
                      </div>
                      <div>
                        <dt>연결 대기</dt>
                        <dd data-missing={pool.waiters == null}>
                          {pool.waiters == null ? '미수집' : formatCount(pool.waiters)}
                        </dd>
                      </div>
                    </dl>
                    <UsageMeter
                      value={
                        safeRatio(pool.active, pool.max_size) == null
                          ? null
                          : safeRatio(pool.active, pool.max_size)! * 100
                      }
                      label={`${pool.name} DB 연결 사용률`}
                    />
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </Surface>
    </section>
  );
}

function resourceSeries(project: DashboardProject, resources: Array<ResourceResponse | undefined>) {
  const series: Record<'cpu' | 'ram' | 'heap' | 'disk', NamedMetricSeries[]> = {
    cpu: [],
    ram: [],
    heap: [],
    disk: [],
  };
  project.instances.forEach((instance, index) => {
    const resource = resources[index];
    const name = `${instance.display_name} (${instance.instance_id})`;
    const history = resource?.history ?? [];
    series.cpu.push({
      name,
      styleIndex: index,
      points: history.map((point) => ({
        sampled_at: point.sampled_at,
        value: safeNumber(point.system_cpu_ratio),
      })),
    });
    series.ram.push({
      name,
      styleIndex: index,
      points: history.map((point) => ({
        sampled_at: point.sampled_at,
        value: safeRatio(point.physical_memory_used_bytes, point.physical_memory_total_bytes),
      })),
    });
    series.heap.push({
      name,
      styleIndex: index,
      points: history.map((point) => ({
        sampled_at: point.sampled_at,
        value: safeRatio(point.heap_used_bytes, point.heap_max_bytes),
      })),
    });
    // 경로 합산 시 같은 디스크가 중복 계산될 수 있어 볼륨별로 표시
    const paths = new Map((resource?.disks ?? []).map((disk) => [disk.path_id, disk.path_display]));
    for (const point of resource?.disk_history ?? []) {
      if (!paths.has(point.path_id)) {
        paths.set(point.path_id, point.path_id);
      }
    }
    for (const [pathId, display] of paths) {
      series.disk.push({
        id: pathId,
        name: `${name} · ${display}`,
        styleIndex: series.disk.length,
        points: (resource?.disk_history ?? [])
          .filter((point) => point.path_id === pathId)
          .map((point) => ({
            sampled_at: point.sampled_at,
            value: safeRatio(point.used_bytes, point.total_bytes),
          })),
      });
    }
  });
  return series;
}

function safeNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}
function safeRatio(used: number | null | undefined, total: number | null | undefined) {
  return safeNumber(used) != null && safeNumber(total) != null && total! > 0
    ? used! / total!
    : null;
}
const metricNames: Record<string, string> = {
  SYSTEM_CPU: '시스템 CPU',
  JVM_HEAP: 'JVM Heap',
  PHYSICAL_MEMORY: '물리 메모리',
  DISK: '디스크',
  DB_POOL: 'DB 풀',
  CERTIFICATE_DAYS: '인증서 잔여일',
};
function causeReason(cause: DashboardStatusCause, includeSubject = true) {
  if (cause.kind === 'CERTIFICATE' && cause.result_code) {
    return `${cause.subject_name ?? '인증서'} · ${resultCode(cause.result_code)}`;
  }
  if (cause.kind === 'METRIC' || cause.kind === 'CERTIFICATE') {
    const value =
      cause.metric_key === 'CERTIFICATE_DAYS'
        ? `${cause.value}일`
        : formatPercent(cause.value ?? null);
    const warn =
      cause.metric_key === 'CERTIFICATE_DAYS'
        ? `${cause.warning_value}일`
        : formatPercent(cause.warning_value ?? null);
    const critical =
      cause.metric_key === 'CERTIFICATE_DAYS'
        ? `${cause.critical_value}일`
        : formatPercent(cause.critical_value ?? null);
    return `${metricNames[cause.metric_key ?? ''] ?? '지표'} ${value} (경고 ${warn}, 위험 ${critical})${cause.subject_name ? ` · ${cause.subject_name}` : ''}`;
  }
  if (cause.kind === 'CHECK') {
    const subject = includeSubject ? `${causeSubject(cause)} · ` : '';
    if (
      cause.check_category === 'API' &&
      cause.metric_key === 'API_LATENCY_MS' &&
      cause.value != null &&
      (!cause.result_code || cause.result_code === 'HTTP_ASSERTIONS_PASSED')
    ) {
      return `${includeSubject ? `${causeSubject(cause)} ` : ''}${cause.value}ms (경고 ${cause.warning_value}ms, 위험 ${cause.critical_value}ms)`;
    }
    return subject + resultCode(cause.result_code, cause.subject_id ?? '', true);
  }
  if (cause.kind === 'CLOCK_SKEW') {
    return 'Collector와 서버 시간 차이 감지';
  }
  if (cause.kind === 'PARTIAL_COLLECTION') {
    return '일부 항목 수집 실패';
  }
  if (cause.status === 'UNKNOWN') {
    return '아직 수집되지 않음';
  }
  if (!cause.result_code) {
    return cause.status === 'DOWN'
      ? '마지막 수집 이후 허용 시간 초과'
      : '수집이 일시적으로 지연되거나 누락됨';
  }
  return cause.status === 'DOWN'
    ? `수집 중단 · ${resultCode(cause.result_code)}`
    : `수집 일시 실패 · ${resultCode(cause.result_code)}`;
}
function resultCode(code?: string | null, checkId = '', isCheck = false) {
  const known: Record<string, string> = {
    ADDRESS_NOT_ALLOWED: '허용되지 않은 주소',
    ALLOWLIST_CONFIG_ERROR: '접속 허용 목록 설정 오류',
    AUTH_ERROR: 'Collector 인증 실패',
    REDIRECT_REJECTED: '리디렉션 거부',
    AGENT_TIMEOUT: '응답 시간 초과',
    AGENT_HTTP_ERROR: 'Collector HTTP 오류',
    IDENTITY_MISMATCH: 'Collector 식별 불일치',
    TLS_ERROR: 'TLS 연결 실패',
    DNS_ERROR: '호스트 이름 확인 실패',
    CONNECTION_ERROR: '연결 실패',
    TIMEOUT: '응답 시간 초과',
    CONNECTION_REFUSED: '연결 거부',
    HTTP_ERROR: 'HTTP 오류',
    AUTH_FAILED: '인증 실패',
    API_CHECK_ERROR: 'API 점검 실패',
    CERT_CHAIN_INVALID: '인증서 체인 오류',
    CERT_HOSTNAME_INVALID: '호스트 이름 불일치',
    CERT_SHA1_DETECTED: 'SHA-1 서명 감지',
    TLS_CHECK_FAILED: 'TLS 점검 실패',
  };
  return isCheck
    ? (code && known[code]) || checkFailure(code, checkId)
    : code
      ? (known[code] ?? '수집 결과 확인 필요')
      : '원인 코드 없음';
}
function causeCategory(cause: DashboardStatusCause) {
  return cause.kind === 'CHECK'
    ? cause.check_category === 'API'
      ? 'API 점검'
      : '내부 점검'
    : cause.kind === 'CERTIFICATE'
      ? 'SSL 인증서'
      : cause.kind === 'METRIC'
        ? '자원 사용량'
        : '서버 수집';
}
function causeSubject(cause: DashboardStatusCause) {
  if (cause.kind === 'METRIC') {
    return `${metricNames[cause.metric_key ?? ''] ?? causeCategory(cause)} 임계치 초과`;
  }
  return cause.kind === 'CHECK'
    ? checkName({ check_id: cause.subject_id ?? '', name: cause.subject_name ?? '점검' })
    : (cause.subject_name ?? causeCategory(cause));
}
function causeLink(cause: DashboardStatusCause) {
  return cause.kind === 'CHECK' && cause.check_category === 'API'
    ? '/api-monitoring'
    : cause.instance_id
      ? `/projects/${cause.project_id}/instances/${cause.instance_id}${cause.kind === 'CHECK' ? '?tab=internal-checks' : ''}`
      : cause.kind === 'CERTIFICATE'
        ? '/certificates'
        : `/projects/${cause.project_id}`;
}
function formatTime(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString('en-GB', { hourCycle: 'h23' }) : '시각 미수집';
}

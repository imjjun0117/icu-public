// 헤더의 프로젝트 범위 안에서 인스턴스 자원과 연결 풀 상세 조회
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Alert } from 'antd';
import {
  BlockOutlined,
  CodeOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  HddOutlined,
} from '@ant-design/icons';
import { getInstances } from '../../api';
import { useDashboardResources } from '../../hooks/useDashboardResources';
import {
  TabButton,
  Button,
  FactList,
  PanelLoading,
  UsageMeter,
  Select,
  Surface,
} from '../../components/ui';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import ChartPeriodSelect from '../../components/charts/ChartPeriodSelect';
import { useProjectScope } from '../../components/ProjectScope';
import MetricChart from '../../components/charts/MetricChart';
import ResourceUsage from '../../components/ResourceUsage';
import { Failure, RefreshFailure, Stale } from '../../components/QueryState';
import { chartPeriods, liveWindowMs, parseChartPeriod } from '../../utils/chartPeriod';
import {
  display,
  ratio,
  resourcePresentation,
  resourceTabs,
  type ResourceTab,
} from './presentation';
import './resources.css';

export function LegacyProjectsRoute() {
  const { projectId } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (projectId) {
    params.set('project', projectId);
  }
  return <Navigate replace to={`/resources?${params}`} />;
}

export default function ResourcesPage() {
  const { project } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const instanceId = params.get('instance') ?? '';
  const requestedTab = params.get('tab') ?? 'summary';
  const tab: ResourceTab = Object.hasOwn(resourceTabs, requestedTab)
    ? (requestedTab as ResourceTab)
    : 'summary';
  const period = parseChartPeriod(params.get('period'));
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set('project', project);
    next.set(key, value);
    setParams(next);
  };
  const instances = useQuery({
    queryKey: ['instances', project],
    queryFn: () => getInstances(project),
    enabled: Boolean(project),
  });
  const ready = Boolean(project && instanceId);
  const { resources: query, pools } = useDashboardResources({
    project,
    instance: instanceId,
    period,
    enabled: ready,
    includePools: tab === 'summary' || tab === 'db',
  });
  const instance = instances.data?.items.find((i) => i.instance_id === instanceId);
  const p = resourcePresentation(
    query.data,
    pools.data,
    instance,
    params.get('disk') ?? '',
    params.get('pool') ?? '',
  );
  const poolRatio = ratio(p.pool?.active, p.pool?.max_size);
  const facts = (items: string[][]) => (
    <FactList items={items.map(([label, value]) => [label, value] as const)} />
  );
  const open = (value: ResourceTab) => update('tab', value);
  const usage = (used: unknown, total: unknown, unit: 'ratio' | 'bytes', label: string) =>
    typeof used === 'number' && typeof total === 'number' && total > 0 ? (
      <ResourceUsage dense used={used} total={total} unit={unit} capacityLabel={label} />
    ) : (
      <div className="resource-missing-value">
        — <span>수집된 값 없음</span>
      </div>
    );
  const chartProps = {
    dense: true,
    emptyValue: '—',
    liveWindow: liveWindowMs(period),
    xKey: 'sampled_at',
    unit: 'ratio',
    points: p.history,
    yKey: tab,
    className: 'resource-detail-chart',
  };
  return (
    <DashboardFrame className="resource-page" title="자원 현황" scopeLabel="자원 조회 대상">
      <section className="resource-scope" aria-label="자원 조회 범위">
        <nav className="resource-tabs" aria-label="자원 분류">
          {Object.entries(resourceTabs).map(([key, label]) => (
            <TabButton
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => open(key as ResourceTab)}
            >
              {label}
            </TabButton>
          ))}
        </nav>
        <div className="resource-scope-fields">
          {(p.history.some((point) => point.rollup) ||
            p.diskHistory.some((point) => point.rollup) ||
            p.poolHistory.some((point) => point.rollup)) && (
            <small className="resource-rollup-label">집계 구간은 평균값</small>
          )}
          {tab === 'disk' ? (
            <Select
              aria-label="디스크 경로"
              id="resources-disk"
              value={p.disk?.path_id}
              placeholder="수집된 경로 없음"
              disabled={!query.data?.disks.length}
              onChange={(value) => update('disk', value)}
              options={
                query.data?.disks.map((d) => ({ value: d.path_id, label: d.path_display })) ?? []
              }
            />
          ) : tab === 'db' ? (
            <Select
              aria-label="연결 풀"
              id="resources-pool"
              value={p.pool?.pool_id}
              placeholder="수집된 연결 풀 없음"
              disabled={!pools.data?.items.length}
              onChange={(value) => update('pool', value)}
              options={
                pools.data?.items.map((pool) => ({ value: pool.pool_id, label: pool.name })) ?? []
              }
            />
          ) : null}
          <ChartPeriodSelect
            id="resources-period"
            label="조회 기간"
            value={period}
            onChange={(value) => update('period', value)}
          />
        </div>
      </section>
      {!ready ? (
        <DashboardScopeState project={project} />
      ) : query.isPending ? (
        <PanelLoading label="자원 현황" />
      ) : !query.data ? (
        <Failure message="자원 정보를 불러오지 못했습니다." />
      ) : (
        <>
          <Stale visible={query.data.stale} />
          <RefreshFailure
            visible={query.isError}
            updatedAt={query.dataUpdatedAt}
            retry={() => void query.refetch()}
          />
          {(tab === 'summary' || tab === 'db') && pools.isError && (
            <Alert
              type="warning"
              title="DB 연결 풀 정보를 불러오지 못했습니다."
              action={<Button onClick={() => void pools.refetch()}>다시 조회</Button>}
            />
          )}
          {tab === 'summary' ? (
            <div className="resource-summary-grid">
              <MetricChart
                dense
                emptyValue="—"
                title="CPU"
                headingIcon={<DashboardOutlined />}
                points={p.history}
                xKey="sampled_at"
                yKey="cpu"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="CPU 상세 보기" onClick={() => open('cpu')}>
                    상세
                  </Button>
                }
                summary={usage(p.latest.system_cpu_ratio, 1, 'ratio', '전체 CPU')}
              />
              <MetricChart
                dense
                emptyValue="—"
                title="RAM"
                headingIcon={<BlockOutlined />}
                points={p.history}
                xKey="sampled_at"
                yKey="memory"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button
                    intent="text"
                    aria-label="메모리 상세 보기"
                    onClick={() => open('memory')}
                  >
                    상세
                  </Button>
                }
                summary={usage(
                  p.latest.physical_memory_used_bytes,
                  p.latest.physical_memory_total_bytes,
                  'bytes',
                  p.memoryBasis,
                )}
              />
              <MetricChart
                dense
                emptyValue="—"
                title="JVM Heap"
                headingIcon={<CodeOutlined />}
                points={p.history}
                xKey="sampled_at"
                yKey="jvm"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="JVM 상세 보기" onClick={() => open('jvm')}>
                    상세
                  </Button>
                }
                summary={usage(
                  p.latest.heap_used_bytes,
                  p.latest.heap_max_bytes,
                  'bytes',
                  '최대 힙',
                )}
              />
              <MetricChart
                dense
                emptyValue="—"
                title={`디스크 ${p.disk?.path_display ?? ''}`}
                headingIcon={<HddOutlined />}
                points={p.diskHistory}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="디스크 상세 보기" onClick={() => open('disk')}>
                    상세
                  </Button>
                }
                summary={usage(p.disk?.used_bytes, p.disk?.total_bytes, 'bytes', '전체 볼륨')}
              />
              <MetricChart
                dense
                title="DB 연결 풀"
                headingIcon={<DatabaseOutlined />}
                emptyValue="—"
                points={p.poolHistory.map((point) => ({
                  sampled_at: point.sampled_at,
                  value: point.rollup
                    ? point.rollup.stats.pool_ratio.avg
                    : ratio(point.active, point.max_size),
                }))}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="DB 상세 보기" onClick={() => open('db')}>
                    상세
                  </Button>
                }
                summary={
                  pools.isPending ? (
                    <PanelLoading label="DB 연결 풀" />
                  ) : (
                    <div className="ui-usage">
                      <div className="ui-usage__heading">
                        <strong className="ui-usage__value">{display(poolRatio, 'ratio')}</strong>
                        <span className="ui-usage__detail">
                          사용 중 {display(p.pool?.active)} / {display(p.pool?.max_size)}
                        </span>
                      </div>
                      <UsageMeter
                        label="DB 연결 풀 사용률"
                        value={poolRatio == null ? null : poolRatio * 100}
                      />
                    </div>
                  )
                }
              />
              <Surface className="resource-runtime" title="수집 정보">
                {facts([
                  p.context[0],
                  p.context[1],
                  ['Java 버전', p.latest.java_version ?? '—'],
                  ['가동시간', display(p.latest.uptime_ms, 'duration')],
                  p.context[2],
                  p.context[p.context.length - 1],
                ])}
              </Surface>
            </div>
          ) : (
            <>
              <section className="resource-kpis" aria-label={`${resourceTabs[tab]} 핵심 지표`}>
                {p.definitions[tab].metrics.map(([label, value, detail]) => (
                  <Surface key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                    <small>{detail}</small>
                  </Surface>
                ))}
              </section>
              <div className="resource-detail-grid">
                <MetricChart
                  {...chartProps}
                  key={`${tab}/${period}/${p.disk?.path_id}/${p.pool?.pool_id}`}
                  title={p.definitions[tab].title}
                  points={tab === 'disk' ? p.diskHistory : tab === 'db' ? [] : p.history}
                  yKey={tab === 'disk' ? 'value' : tab}
                  unit={tab === 'db' ? '개' : 'ratio'}
                  capacity={tab === 'db' ? p.pool?.max_size : undefined}
                  showLegend={tab === 'db'}
                  series={
                    tab === 'db'
                      ? [
                          {
                            name: '사용 중',
                            points: p.poolHistory.map((point) => ({
                              sampled_at: point.sampled_at,
                              value: point.rollup ? point.rollup.stats.active.avg : point.active,
                            })),
                          },
                          {
                            name: '유휴 연결',
                            points: p.poolHistory.map((point) => ({
                              sampled_at: point.sampled_at,
                              value: point.rollup ? point.rollup.stats.idle.avg : point.idle,
                            })),
                          },
                        ]
                      : undefined
                  }
                  summary={
                    tab === 'db' ? undefined : <span>● 사용률 · {chartPeriods[period]}</span>
                  }
                  {...(tab === 'db' ? { yKey: 'value' } : {})}
                />
                <Surface className="resource-facts" title="자원 정보">
                  {facts(p.definitions[tab].facts)}
                </Surface>
              </div>
              <Surface className="resource-table-panel" title={p.definitions[tab].tableTitle}>
                <div className="resource-table-scroll">
                  <table className="resource-table" aria-label={p.definitions[tab].tableTitle}>
                    <thead>
                      <tr>
                        {p.definitions[tab].headers.map((h) => (
                          <th key={h} scope="col">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {p.definitions[tab].rows.map((row, index) => (
                        <tr key={index}>
                          {row.map((cell, i) => (
                            <td key={i}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!p.definitions[tab].rows.length && (
                  <p className="resource-empty">
                    {tab === 'db'
                      ? '수집된 연결 풀이 없습니다. 수집 설정을 확인하세요.'
                      : '수집된 경로가 없습니다.'}{' '}
                    <Link
                      to={`/settings/instances?${new URLSearchParams({ project, instance: instanceId })}`}
                    >
                      인스턴스 설정 →
                    </Link>
                  </p>
                )}
              </Surface>
            </>
          )}
          <p className="resource-footnote">
            미수집 지표는 0 대신 — 로 표시합니다. CPU 코어 수·운영체제는 현재 수집 항목에 포함되지
            않습니다.
          </p>
        </>
      )}
    </DashboardFrame>
  );
}

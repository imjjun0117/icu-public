// 헤더의 프로젝트 범위 안에서 인스턴스 자원과 연결 풀 상세 조회
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Alert } from 'antd';
import { getDbPools, getInstances, getResources } from '../api';
import { Button, FactList, Field, Select, Surface } from '../components/ui';
import InstanceScope from '../components/InstanceScope';
import { useProjectScope } from '../components/ProjectScope';
import MetricChart from '../components/MetricChart';
import ResourceUsage from '../components/ResourceUsage';
import { Empty, Failure, Loading, RefreshFailure, Stale } from '../components/QueryState';
import { chartPeriods, liveWindowMs, type ChartPeriod } from '../utils/chartPeriod';
import {
  display,
  resourcePresentation,
  resourceTabs,
  time,
  type ResourceTab,
} from './resources/presentation';
import './resources/resources.css';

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
  const requestedPeriod = params.get('period') ?? '15m';
  const period: ChartPeriod = Object.hasOwn(chartPeriods, requestedPeriod)
    ? (requestedPeriod as ChartPeriod)
    : '15m';
  const update = (key: string, value: string, replace = false) => {
    const next = new URLSearchParams(params);
    next.set('project', project);
    next.set(key, value);
    if (key === 'instance') {
      next.delete('disk');
      next.delete('pool');
    }
    setParams(next, { replace });
  };
  const instances = useQuery({
    queryKey: ['instances', project],
    queryFn: () => getInstances(project),
    enabled: Boolean(project),
  });
  const ready = Boolean(project && instanceId);
  const query = useQuery({
    queryKey: ['resources', project, instanceId, period],
    queryFn: () => getResources(project, instanceId, period),
    enabled: ready,
    retry: false,
    refetchInterval: liveWindowMs(period) ? 5000 : 15000,
  });
  const pools = useQuery({
    queryKey: ['db-pools', project, instanceId, period],
    queryFn: () => getDbPools(project, instanceId, period),
    enabled: ready && (tab === 'summary' || tab === 'db'),
    retry: false,
    refetchInterval: liveWindowMs(period) ? 5000 : 15000,
  });
  const instance = instances.data?.items.find((i) => i.instance_id === instanceId);
  const p = resourcePresentation(
    query.data,
    pools.data,
    instance,
    params.get('disk') ?? '',
    params.get('pool') ?? '',
  );
  const selection = tab === 'disk' || tab === 'db';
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
    <div className="resource-page">
      <Surface
        className={`resource-scope${selection ? ' resource-scope--selection' : ''}`}
        bodyClassName="resource-scope-fields"
        aria-label="자원 조회 범위"
        role="region"
      >
        <InstanceScope
          project={project}
          instance={instanceId}
          allowAll={false}
          defaultFirst
          onChange={(value) => update('instance', value, true)}
        />
        <Field id="resources-period" label="조회 기간">
          <Select
            id="resources-period"
            value={period}
            onChange={(value) => update('period', value)}
            options={Object.entries(chartPeriods).map(([value, label]) => ({ value, label }))}
          />
        </Field>
        {tab === 'disk' ? (
          <Field id="resources-disk" label="디스크 경로">
            <Select
              id="resources-disk"
              value={p.disk?.path_id}
              placeholder="수집된 경로 없음"
              disabled={!query.data?.disks.length}
              onChange={(value) => update('disk', value)}
              options={
                query.data?.disks.map((d) => ({ value: d.path_id, label: d.path_display })) ?? []
              }
            />
          </Field>
        ) : tab === 'db' ? (
          <Field id="resources-pool" label="연결 풀">
            <Select
              id="resources-pool"
              value={p.pool?.pool_id}
              placeholder="수집된 연결 풀 없음"
              disabled={!pools.data?.items.length}
              onChange={(value) => update('pool', value)}
              options={
                pools.data?.items.map((pool) => ({ value: pool.pool_id, label: pool.name })) ?? []
              }
            />
          </Field>
        ) : (
          <div
            className={`resource-collection-state${query.data?.stale ? ' resource-collection-state--stale' : ''}`}
          >
            <span>
              {query.data?.stale
                ? '● 수집 지연'
                : p.latest.central_received_at
                  ? '● 정상 수집'
                  : '수집 대기'}
            </span>
            <span>최근 {time(p.latest.central_received_at)}</span>
          </div>
        )}
      </Surface>
      <nav className="resource-tabs" aria-label="자원 분류">
        {Object.entries(resourceTabs).map(([key, label]) => (
          <Button
            key={key}
            intent={tab === key ? 'soft' : 'text'}
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => open(key as ResourceTab)}
          >
            {label}
          </Button>
        ))}
      </nav>
      {!ready ? (
        <Empty>헤더에서 프로젝트를 선택하고 인스턴스를 선택하세요.</Empty>
      ) : query.isPending ? (
        <Loading />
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
                points={p.history}
                xKey="sampled_at"
                yKey="cpu"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="CPU 상세 보기" onClick={() => open('cpu')}>
                    상세 →
                  </Button>
                }
                summary={usage(p.latest.system_cpu_ratio, 1, 'ratio', '전체 CPU')}
              />
              <MetricChart
                dense
                emptyValue="—"
                title="RAM"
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
                    상세 →
                  </Button>
                }
                summary={usage(
                  p.latest.physical_memory_used_bytes,
                  p.latest.physical_memory_total_bytes,
                  'bytes',
                  '전체 RAM',
                )}
              />
              <MetricChart
                dense
                emptyValue="—"
                title="JVM Heap"
                points={p.history}
                xKey="sampled_at"
                yKey="jvm"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="JVM 상세 보기" onClick={() => open('jvm')}>
                    상세 →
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
                points={p.diskHistory}
                xKey="sampled_at"
                yKey="value"
                unit="ratio"
                liveWindow={liveWindowMs(period)}
                headingAction={
                  <Button intent="text" aria-label="디스크 상세 보기" onClick={() => open('disk')}>
                    상세 →
                  </Button>
                }
                summary={usage(p.disk?.used_bytes, p.disk?.total_bytes, 'bytes', '전체 볼륨')}
              />
              <Surface className="resource-db-summary" title="DB Connection">
                <strong>
                  {display(p.pool?.active)} / {display(p.pool?.max_size)}
                </strong>
                <p>사용 중 / 최대 연결</p>
                {facts(p.definitions.db.facts.slice(3))}
                <Button intent="soft" onClick={() => open('db')}>
                  DB 상세 보기
                </Button>
              </Surface>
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
                              value: point.active,
                            })),
                          },
                          {
                            name: '유휴 연결',
                            points: p.poolHistory.map((point) => ({
                              sampled_at: point.sampled_at,
                              value: point.idle,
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
    </div>
  );
}

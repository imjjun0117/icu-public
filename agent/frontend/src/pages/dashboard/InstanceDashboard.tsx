import { Alert } from 'antd';
import { ExpandAltOutlined } from '@ant-design/icons';
import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExpandableSurface, PanelLoading, Segmented, TextButton } from '../../components/ui';
import ChartPeriodSelect from '../../components/charts/ChartPeriodSelect';
import { Failure, Stale } from '../../components/QueryState';
import ResourceUsage from '../../components/ResourceUsage';
import MetricChart, { type NamedMetricSeries } from '../../components/charts/MetricChart';
import XlogOverview from '../../components/xlog/XlogOverview';
import { useDashboardResources } from '../../hooks/useDashboardResources';
import type { DashboardProject, HistoryRollup, ResourceResponse } from '../../generated';
import { liveWindowMs, type ChartPeriod } from '../../utils/chartPeriod';
import { formatDateTime, formatPercent, memoryBasisLabel } from '../../utils/format';
import { formatTime, safeNumber, safeRatio } from './presentation';
import DashboardPools from './DashboardPools';

export default function InstanceDashboard({
  project,
  instance,
  period,
  canRead,
  showXlog,
}: {
  project: DashboardProject;
  instance: DashboardProject['instances'][number];
  period: ChartPeriod;
  canRead: boolean;
  showXlog: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const [mobileView, setMobileView] = useState('서버 자원 · DB');
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState('cpu');
  const comparison = !expanded;
  const probe = useRef<Probe | null>(null);
  const { resources: query, pools } = useDashboardResources({
    project: project.project_id,
    instance: instance.instance_id,
    period,
    enabled: canRead,
  });
  const resource = query.data;
  const latest = resource?.latest;
  const series = useMemo(
    () => resourceSeries(instance, resource),
    [instance.display_name, instance.instance_id, resource],
  );
  const selectedDisk = resource?.disks?.[0];
  const selectedDiskId = series.disk[0]?.id;
  const context = `${project.display_name} / ${instance.display_name}`;
  const meters = [
    {
      name: 'CPU',
      tab: 'cpu',
      used: latest?.system_cpu_ratio,
      total: 1,
      label: 'CPU',
      series: series.cpu,
    },
    {
      name: 'RAM',
      tab: 'memory',
      used: latest?.physical_memory_used_bytes,
      total: latest?.physical_memory_total_bytes,
      label: memoryBasisLabel(latest?.memory_basis),
      series: series.ram,
    },
    {
      name: 'JVM Heap',
      tab: 'jvm',
      used: latest?.heap_used_bytes,
      total: latest?.heap_max_bytes,
      label: '최대 힙',
      series: series.heap,
    },
    {
      name: '디스크',
      tab: 'disk',
      used: selectedDisk?.used_bytes,
      total: selectedDisk?.total_bytes,
      label: '전체 볼륨',
      series: series.disk,
    },
  ];
  const resourceUrl = (tab: string) => {
    const detail = new URLSearchParams({
      project: project.project_id,
      instance: instance.instance_id,
      period,
      tab,
    });
    if (tab === 'disk' && selectedDiskId) detail.set('disk', selectedDiskId);
    return '/resources?' + detail;
  };
  const windowMs = liveWindowMs(period);
  // 디스크와 서버 자원의 수집 시각이 달라도 네 차트가 같은 시간축을 사용한다.
  const range = useMemo(() => {
    const times = [...(resource?.history ?? []), ...(resource?.disk_history ?? [])]
      .map((pt) => Date.parse(pt.sampled_at))
      .filter(Number.isFinite);
    if (!times.length) return;
    const max = times.reduce((a, b) => Math.max(a, b), windowMs ? query.dataUpdatedAt : 0);
    const min = windowMs ? max - windowMs : times.reduce((a, b) => Math.min(a, b), max);
    return min < max ? { min, max } : undefined;
  }, [resource, windowMs, query.dataUpdatedAt]);
  return (
    <section className="instance-dashboard" aria-label={context}>
      {showXlog && canRead && (
        <Segmented
          className="dashboard-mobile-switch"
          block
          aria-label="종합 현황 보기"
          options={['서버 자원 · DB', 'XLog']}
          value={mobileView}
          onChange={setMobileView}
        />
      )}
      <div
        className="instance-chart-grid"
        data-mobile={
          showXlog && canRead ? (mobileView === 'XLog' ? 'requests' : 'resources') : undefined
        }
      >
        <div className="dashboard-primary">
          {!canRead ? (
            <Alert type="info" showIcon title="인스턴스 자원 조회 권한이 없습니다." />
          ) : (
            <ExpandableSurface
              className="dashboard-resources"
              aria-label="서버 자원"
              title={
                <>
                  <Link to={resourceUrl(expanded ? active : 'cpu')}>서버 자원</Link>
                  {(resource?.history?.some((point) => point.rollup) ||
                    resource?.disk_history?.some((point) => point.rollup)) && (
                    <small className="resource-rollup-label">집계 구간은 최댓값</small>
                  )}
                  <Stale visible={resource && (resource.stale || query.isError)}>
                    마지막 정상 데이터
                  </Stale>
                </>
              }
              action={
                <>
                  <ChartPeriodSelect
                    id="dashboard-period"
                    label="관제 조회 기간"
                    value={period}
                    onChange={(value) => {
                      params.set('period', value);
                      setParams(params);
                    }}
                  />
                  <Segmented
                    aria-label="차트 보기"
                    options={['비교', '확대']}
                    value={expanded ? '확대' : '비교'}
                    onChange={(value) => setExpanded(value === '확대')}
                  />
                </>
              }
            >
              {query.isPending ? (
                <PanelLoading label="서버 자원" />
              ) : !resource ? (
                <Failure message="인스턴스 자원을 불러오지 못했습니다." />
              ) : (
                <>
                  {comparison && (
                    <SampleReadout meters={meters} longRange={!windowMs} ref={probe} />
                  )}
                  {expanded && (
                    <div className="dashboard-resource-tabs">
                      {meters.map((meter) => (
                        <button
                          type="button"
                          key={meter.tab}
                          aria-pressed={meter.tab === active}
                          onClick={() => setActive(meter.tab)}
                        >
                          {meter.name}
                          <strong>{formatPercent(safeRatio(meter.used, meter.total))}</strong>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="dashboard-resource-grid" data-compare={Boolean(comparison)}>
                    {meters
                      .filter((m) => !expanded || active === m.tab)
                      .map((m) => {
                        const disk = m.tab === 'disk';
                        return (
                          <div key={m.tab} className="dashboard-resource">
                            <MetricChart
                              dense
                              comparison={comparison ? { last: disk, probe, range } : undefined}
                              liveWindow={windowMs}
                              context={context}
                              title={m.name}
                              headingAction={
                                <>
                                  <Link
                                    className="resource-detail"
                                    aria-label={m.name + ' 상세 보기'}
                                    to={resourceUrl(m.tab)}
                                  >
                                    상세
                                  </Link>
                                  {comparison && (
                                    <TextButton
                                      className="resource-enlarge"
                                      aria-label={m.name + ' 차트 확대'}
                                      title={m.name + ' 차트 확대'}
                                      onClick={() => {
                                        setActive(m.tab);
                                        setExpanded(true);
                                      }}
                                    >
                                      {m.name}
                                      <ExpandAltOutlined aria-hidden />
                                    </TextButton>
                                  )}
                                </>
                              }
                              points={[]}
                              series={m.series}
                              xKey="sampled_at"
                              yKey="value"
                              unit="ratio"
                              summary={
                                <ResourceUsage
                                  dense
                                  capacityLabel={m.label}
                                  used={m.used}
                                  total={m.total}
                                  unit={m.tab === 'cpu' ? 'ratio' : 'bytes'}
                                />
                              }
                            />
                          </div>
                        );
                      })}
                  </div>
                </>
              )}
            </ExpandableSurface>
          )}
          <DashboardPools pools={pools} canRead={canRead} detailUrl={resourceUrl('db')} />
        </div>
        {showXlog && (
          <div className="dashboard-requests">
            <XlogOverview
              compact
              recentMinutes={period === '5m' ? 5 : 15}
              project={project.project_id}
              instance={instance.instance_id}
            />
          </div>
        )}
      </div>
    </section>
  );
}

type Sample = {
  sampled_at: string;
  value: number | null;
  peakAt?: string | null;
  minutes?: number;
};
type ResourceSeries = Omit<NamedMetricSeries, 'points'> & { points: Sample[] };
type Probe = (time: number | null) => void;

function SampleReadout({
  meters,
  longRange,
  ref,
}: {
  meters: { name: string; series: ResourceSeries[] }[];
  longRange: boolean;
  ref: Ref<Probe>;
}) {
  const [at, setAt] = useState<number | null>(null);
  useImperativeHandle(ref, () => setAt, []);
  const values = useMemo(
    () =>
      meters.map(({ name, series }) => ({
        name,
        samples: new Map(
          (series[0]?.points ?? []).map(
            (point: Sample) => [Date.parse(point.sampled_at), point] as const,
          ),
        ),
      })),
    [meters],
  );
  if (at === null || !values.some((row) => row.samples.has(at))) return null;
  const date = new Date(at);
  const minutes = values.find((row) => row.samples.get(at)?.minutes)?.samples.get(at)?.minutes;
  return (
    <output className="sample-readout" aria-live="off" aria-label="선택한 시각의 사용률">
      <time dateTime={date.toISOString()}>
        {longRange && `${date.getMonth() + 1}/${date.getDate()} `}
        {minutes === 1440 ? '일 최대' : formatTime(date.toISOString())}
        {minutes && minutes !== 1440 && ' · 구간 최대'}
      </time>
      {values.map(({ name, samples }) => {
        const sample = samples.get(at);
        return (
          <span key={name}>
            {name} <b>{formatPercent(sample?.value ?? null)}</b>
            {sample?.peakAt &&
              ' · ' +
                (sample.minutes && sample.minutes > 1440
                  ? formatDateTime(sample.peakAt)
                  : formatTime(sample.peakAt))}
          </span>
        );
      })}
    </output>
  );
}

function peakSample(
  point: { sampled_at: string; rollup?: HistoryRollup },
  key: string,
  raw: number | null,
): Sample {
  const stats = point.rollup?.stats[key];
  return {
    sampled_at: point.sampled_at,
    value: stats ? stats.max : raw,
    peakAt: stats?.max_at,
    minutes: point.rollup?.minutes,
  };
}

function resourceSeries(
  instance: DashboardProject['instances'][number],
  resource?: ResourceResponse,
) {
  const series: Record<'cpu' | 'ram' | 'heap' | 'disk', ResourceSeries[]> = {
    cpu: [],
    ram: [],
    heap: [],
    disk: [],
  };
  const name = `${instance.display_name} (${instance.instance_id})`;
  const history = resource?.history ?? [];
  series.cpu.push({
    name,
    styleIndex: 0,
    points: history.map((point) =>
      peakSample(point, 'system_cpu_ratio', safeNumber(point.system_cpu_ratio)),
    ),
  });
  series.ram.push({
    name,
    styleIndex: 0,
    points: history.map((point) =>
      peakSample(
        point,
        'memory_ratio',
        safeRatio(point.physical_memory_used_bytes, point.physical_memory_total_bytes),
      ),
    ),
  });
  series.heap.push({
    name,
    styleIndex: 0,
    points: history.map((point) =>
      peakSample(point, 'heap_ratio', safeRatio(point.heap_used_bytes, point.heap_max_bytes)),
    ),
  });
  // 같은 디스크의 중복 집계를 피하고, 상세 화면에서도 동일한 첫 볼륨을 연다.
  const disk = resource?.disks?.[0];
  const pathId = disk?.path_id ?? resource?.disk_history?.[0]?.path_id;
  if (pathId) {
    series.disk.push({
      id: pathId,
      name: `${name} · ${disk?.path_display ?? pathId}`,
      styleIndex: 0,
      points: (resource?.disk_history ?? [])
        .filter((point) => point.path_id === pathId)
        .map((point) =>
          peakSample(point, 'disk_ratio', safeRatio(point.used_bytes, point.total_bytes)),
        ),
    });
  }
  return series;
}

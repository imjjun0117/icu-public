import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getInstances } from '../../api';
import { useSearchParams } from 'react-router-dom';
import {
  ClockCircleOutlined,
  SettingOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  ReloadOutlined,
  RightOutlined,
  SearchOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import { usePermissions } from '../../components/PermissionContext';
import {
  TabButton,
  Button,
  Input,
  Select,
  PageNavigation,
  PanelLoading,
} from '../../components/ui';
import { useXlog, useXlogPage, type XlogPoint } from '../../hooks/useXlog';
import XlogChart, { type XlogItem, type XlogZoom } from '../../components/xlog/XlogChart';
import XlogSettingsDialog from '../../components/xlog/XlogSettingsDialog';
import XlogRequestDialog from '../../components/xlog/XlogRequestDialog';
import XlogIpBlocks, { type IpBlockTarget } from '../../components/xlog/XlogIpBlocks';
import { formatRequestTime } from '../../components/xlog/xlogTime';
import './xlog-workspace.css';

const periods = [5, 15, 60, 360, 1440];
const sizes = [20, 50, 100];
const tabs = { all: '전체', errorsOnly: 'HTTP 오류', slow: '1초 초과' } as const;
const number = (n: number) => n.toLocaleString('ko-KR');

export default function XlogWorkspace({ project }: { project: string }) {
  const [params] = useSearchParams();
  const instance = params.get('instance') ?? '';
  const period = Number(params.get('minutes'));
  const minutes = periods.includes(period) ? period : 60;
  const instances = useQuery({
    queryKey: ['instances', project],
    queryFn: () => getInstances(project),
    enabled: false,
  });
  // 프로젝트 전환 직후 URL에 남은 이전 인스턴스로 요청하지 않도록 소속을 확인한다.
  const ready = Boolean(
    project && instance && instances.data?.items.some((item) => item.instance_id === instance),
  );
  return (
    <DashboardFrame className="xl-workspace" title="XLog" scopeLabel="XLog 조회 대상">
      {ready ? (
        <WorkspaceBody
          key={JSON.stringify([project, instance, minutes])}
          {...{ project, instance, minutes }}
        />
      ) : (
        <DashboardScopeState project={project} />
      )}
    </DashboardFrame>
  );
}

// 차트는 개별 점만 유지하고 요청 목록은 같은 조회 범위로 서버에서 정렬한다.
function WorkspaceBody({
  project,
  instance,
  minutes,
}: {
  project: string;
  instance: string;
  minutes: number;
}) {
  const { isAdmin, canWrite } = usePermissions();
  const [configuring, configure] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab =
    params.get('errorsOnly') === 'true'
      ? 'errorsOnly'
      : params.get('slow') === 'true'
        ? 'slow'
        : 'all';
  const path = params.get('path') ?? '';
  const [search, setSearch] = useState(path);
  const [zoom, setZoom] = useState<XlogZoom>();
  const query = useXlog(project, instance, minutes, '', false, zoom, path.trim());
  const [expanded, setExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, select] = useState<XlogPoint | XlogItem>();
  const [block, manage] = useState<IpBlockTarget>();
  const [sort, setSort] = useState({
    key: 'started_at' as 'started_at' | 'duration_ms',
    asc: false,
  });
  const requestedSize = Number(params.get('size'));
  const size = sizes.includes(requestedSize) ? requestedSize : 20;
  const requestedPage = Number(params.get('page') ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  function update(changes: Record<string, string>, replace = false) {
    const next = new URLSearchParams(params);
    next.delete('page');
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace });
  }
  useEffect(() => setSearch(path), [path]);
  useEffect(() => {
    if (search === path) return;
    const timer = setTimeout(() => update({ path: search }, true), 250);
    return () => clearTimeout(timer);
  }, [search, path, params]);
  function changeZoom(range?: XlogZoom) {
    setZoom(range);
    if (params.has('page')) update({}, true);
  }
  const items = query.data?.items;
  const stats = useMemo(() => {
    const all = zoom
      ? (items?.filter(
          ({ payload: p }) => p.started_at >= zoom.start && p.started_at <= zoom.end,
        ) ?? [])
      : (items ?? []);
    let errorsOnly = 0,
      slow = 0;
    for (const { payload } of all) {
      if (payload.status >= 400) errorsOnly++;
      if (payload.duration_ms > 1000) slow++;
    }
    const summary = query.data?.summary;
    let average = summary?.average_ms,
      p95 = summary?.p95_ms;
    if (all.length && zoom) {
      const times = all.map((x) => x.payload.duration_ms).sort((a, b) => a - b);
      average = times.reduce((a, b) => a + b, 0) / times.length;
      const pos = (times.length - 1) * 0.95;
      p95 = times[Math.floor(pos)] + (times[Math.ceil(pos)] - times[Math.floor(pos)]) * (pos % 1);
    }
    return { all: all.length, errorsOnly, slow, average, p95 };
  }, [items, zoom, query.data?.summary]);
  const dots = useMemo(
    () =>
      !items
        ? []
        : tab === 'all'
          ? items
          : items.filter(({ payload: p }) =>
              tab === 'slow' ? p.duration_ms > 1000 : p.status >= 400,
            ),
    [tab, items],
  );
  const list = useXlogPage(
    {
      project,
      instance,
      search: path.trim(),
      errorsOnly: tab === 'errorsOnly',
      slow: tab === 'slow',
      sort: sort.key,
      asc: sort.asc,
    },
    query.data,
    stats[tab],
    page,
    size,
    zoom,
  );
  const { rows, current, pageCount } = list;
  useEffect(() => {
    if (items && requestedPage !== current) update({ page: String(current) }, true);
  }, [items, requestedPage, current]);
  function heading(key: typeof sort.key, label: string) {
    const active = sort.key === key;
    return (
      <th scope="col" aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
        <button
          type="button"
          onClick={() => {
            setSort({ key, asc: active && !sort.asc });
            if (params.has('page')) update({}, true);
          }}
        >
          {label} <span aria-hidden="true">{active ? (sort.asc ? '↑' : '↓') : '↕'}</span>
        </button>
      </th>
    );
  }
  const count = stats.all;
  const errors = stats.errorsOnly;
  const latency = (ms?: number | null) =>
    count && ms != null ? (
      <>
        {number(Math.round(ms))}
        <small>ms</small>
      </>
    ) : (
      '—'
    );
  const noData = query.isPending
    ? '불러오는 중…'
    : query.isError && !items
      ? '조회 실패'
      : path || zoom || tab !== 'all'
        ? '조건에 맞는 요청이 없습니다.'
        : query.data?.enabled_projects === 0
          ? 'XLog 미사용'
          : query.data?.eligible_instances === 0
            ? '수집 대상 없음'
            : '수집된 요청이 없습니다.';
  return (
    <>
      {query.isError && (
        <div role="alert" className="xl-warning">
          {items ? '갱신에 실패해 마지막 기록을 표시합니다.' : '요청을 불러오지 못했습니다.'}
        </div>
      )}
      <section
        className="ui-surface xl-plot"
        data-expanded={expanded}
        aria-label="XLog 요청 응답시간 분포"
      >
        <section className="xl-summary" aria-label="XLog 요청 요약">
          <div>
            수집 요청<strong>{items ? number(count) : '—'}</strong>
          </div>
          <div>
            HTTP 오류
            <strong data-error={!!errors}>
              {items ? number(errors) : '—'}
              {!!count && <small>{((errors * 100) / count).toFixed(1)}%</small>}
            </strong>
          </div>
          <div>
            평균 응답시간<strong>{latency(stats.average)}</strong>
          </div>
          <div>
            P95 응답시간<strong>{latency(stats.p95)}</strong>
          </div>
        </section>
        <div className="xl-tools">
          <h2>응답시간 분포</h2>
          <div className="xl-legend">
            <span>2xx · 3xx</span>
            <span>4xx · 5xx</span>
          </div>
          {zoom && (
            <button className="xl-window" aria-label="선택 구간 해제" onClick={() => changeZoom()}>
              {formatRequestTime(zoom.start)} – {formatRequestTime(zoom.end)} ×
            </button>
          )}
          {query.data?.eligible_instances && !query.data.connected_instances ? (
            <span className="xl-warning">XLog 연결 끊김</span>
          ) : null}
          <div className="xl-actions">
            <Select
              aria-label="XLog 조회 기간"
              prefix={<ClockCircleOutlined />}
              variant="borderless"
              value={minutes}
              options={periods.map((value) => ({
                value,
                label: '최근 ' + (value < 60 ? value + '분' : value / 60 + '시간'),
              }))}
              onChange={(v) => update({ minutes: String(v) })}
            />
            <button
              className="dashboard-icon"
              aria-label={expanded ? '차트 축소' : '차트 확대'}
              title={expanded ? '차트 축소' : '차트 확대'}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            </button>
            <button
              className="dashboard-icon"
              aria-label="확대 초기화"
              title="확대 초기화"
              disabled={!zoom}
              onClick={() => changeZoom()}
            >
              <UndoOutlined />
            </button>
            <button
              className="dashboard-icon"
              aria-label="차트 새로고침"
              aria-busy={refreshing}
              title="차트 새로고침"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await query.refresh();
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              <ReloadOutlined />
            </button>
            <Button
              className="xl-settings-button"
              aria-label="수집 설정"
              icon={<SettingOutlined />}
              onClick={() => configure(true)}
            >
              수집 설정
            </Button>
          </div>
        </div>
        {dots.length ? (
          <XlogChart
            compact
            externalLegend
            items={dots}
            onSelect={select}
            zoom={zoom}
            onZoomChange={changeZoom}
            rangeMinutes={minutes}
            rangeEnd={
              query.data?.window_start != null
                ? query.data.window_start + minutes * 60000
                : query.dataUpdatedAt
            }
          />
        ) : (
          <div className="xl-empty xlog-scatter">
            {query.isPending ? <PanelLoading label="XLog" /> : noData}
          </div>
        )}
      </section>
      <section className="ui-surface xl-list" aria-label="XLog 요청 목록">
        <div className="xl-list-tools">
          <nav aria-label="요청 필터">
            {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => (
              <TabButton
                count={items ? number(stats[key]) : '–'}
                key={key}
                aria-pressed={tab === key}
                onClick={() =>
                  update({
                    errorsOnly: key === 'errorsOnly' ? 'true' : '',
                    slow: key === 'slow' ? 'true' : '',
                  })
                }
              >
                {tabs[key]}
              </TabButton>
            ))}
          </nav>
          <div className="xl-search">
            <Input
              aria-label="요청 경로 또는 IP 검색"
              placeholder="요청 경로 또는 IP 검색"
              prefix={<SearchOutlined />}
              allowClear
              maxLength={200}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {isAdmin && (
              <Button onClick={() => manage({ projectId: project, instanceId: instance })}>
                IP 차단 관리
              </Button>
            )}
          </div>
        </div>
        <div
          aria-busy={list.isFetching}
          className="xl-scroll"
          key={JSON.stringify([current, size, tab, path, sort, zoom])}
        >
          <table aria-label="XLog 요청 목록" className="xl-table">
            <colgroup>
              <col className="xl-time" />
              <col />
              <col className="xl-ip" />
              <col className="xl-http" />
              <col className="xl-duration" />
              <col className="xl-more" />
            </colgroup>
            <thead>
              <tr>
                {heading('started_at', '시각')}
                <th scope="col">요청 경로</th>
                <th scope="col" className="xl-ip">
                  요청 IP
                </th>
                <th scope="col">HTTP</th>
                {heading('duration_ms', '응답시간')}
                <th className="xl-more" aria-label="상세" />
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const p = item.payload;
                return (
                  <tr
                    key={item.id}
                    data-selected={item.id === selected?.id}
                    onClick={() => select(item)}
                  >
                    <td>{formatRequestTime(p.started_at)}</td>
                    <td>
                      <button
                        className="xl-path"
                        aria-label={p.method + ' ' + p.path}
                        title={p.method + ' ' + p.path}
                      >
                        <span>{p.method}</span> {p.path}
                      </button>
                    </td>
                    <td className="xl-ip" title={p.client_ip || undefined}>
                      {p.client_ip || '미수집'}
                    </td>
                    <td data-error={p.status >= 400}>{p.status}</td>
                    <td>
                      <div className="xl-ms">
                        <span className="xl-track">
                          <i style={{ width: Math.min(100, p.duration_ms / 100) + '%' }} />
                        </span>
                        {number(p.duration_ms)} ms
                      </div>
                    </td>
                    <td className="xl-more">
                      <RightOutlined aria-hidden />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.isError ? (
            <p role="alert" className="xl-empty">
              요청 목록을 불러오지 못했습니다.{' '}
              <Button onClick={() => void list.refetch()}>다시 조회</Button>
            </p>
          ) : (
            !rows.length && <p className="xl-empty">{list.loading ? '불러오는 중…' : noData}</p>
          )}
        </div>
        <footer className="xl-pager">
          <span aria-live="polite">총 {number(list.total)}건</span>
          <PageNavigation
            label="XLog 요청 페이지 이동"
            page={current}
            pageCount={pageCount}
            onChange={(page) => update({ page: String(page) })}
          />
          <Select
            aria-label="XLog 표시 개수"
            value={size}
            options={sizes.map((value) => ({ value, label: value + '개' }))}
            onChange={(v) => update({ size: String(v) })}
          />
        </footer>
      </section>
      {configuring && (
        <XlogSettingsDialog
          project={project}
          instance={instance}
          editable={canWrite}
          onClose={() => configure(false)}
        />
      )}
      {selected && (
        <XlogRequestDialog
          selected={selected}
          project={project}
          instance={instance}
          onClose={() => select(undefined)}
          onFilterIp={(ip) => {
            select(undefined);
            update({ path: ip, errorsOnly: '', slow: '' });
          }}
          onBlock={
            isAdmin
              ? (item) => {
                  select(undefined);
                  manage({
                    projectId: item.project_id,
                    instanceId: item.instance_id,
                    label: item.project_name + ' / ' + item.instance_name,
                    ip: item.payload.client_ip || undefined,
                  });
                }
              : undefined
          }
        />
      )}
      {isAdmin && block && <XlogIpBlocks target={block} onClose={() => manage(undefined)} />}
    </>
  );
}

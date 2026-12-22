import { Button, Checkbox, PanelLoading, Segmented, Surface, TextButton } from '../ui';
// 중앙 저장 이력으로 요청 분포와 수집 데이터 기준 요약 표시
import { useXlog, type XlogPoint } from '../../hooks/useXlog';
import { useQuery } from '@tanstack/react-query';
import { DefaultService } from '../../generated';
import { ReloadOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import XlogChart, { type XlogItem, type XlogZoom } from './XlogChart';
import XlogRequestList from './XlogRequestList';
import XlogIpBlocks, { type IpBlockTarget } from './XlogIpBlocks';
import { usePermissions } from '../PermissionContext';
import { formatRequestTime } from './xlogTime';
import { Alert, Card, Statistic, Typography, theme } from 'antd';
import { Empty, Failure, Loading } from '../QueryState';
import XlogRequestDialog from './XlogRequestDialog';

export default function XlogOverview({
  project = '',
  instance = '',
  minutes = 60,
  path = '',
  errorsOnly = false,
  detailed = false,
  compact = false,
  recentMinutes = 15,
}: {
  project?: string;
  instance?: string;
  minutes?: number;
  path?: string;
  errorsOnly?: boolean;
  detailed?: boolean;
  compact?: boolean;
  recentMinutes?: number;
}) {
  const { token } = theme.useToken();
  const [selected, select] = useState<XlogPoint | XlogItem>();
  const requestTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!selected && requestTrigger.current) {
      requestTrigger.current.focus({ preventScroll: true });
      requestTrigger.current = null;
    }
  }, [selected]);
  const { isAdmin } = usePermissions();
  const [blockTarget, setBlockTarget] = useState<IpBlockTarget>();
  const blockRequest = (item: XlogItem) => {
    setBlockTarget({
      projectId: item.project_id,
      instanceId: item.instance_id,
      label: `${item.project_name} / ${item.instance_name}`,
      ip: item.payload.client_ip || undefined,
    });
    select(undefined);
  };
  const choose = useCallback((item: XlogPoint | XlogItem) => select(item), []);
  const scope = JSON.stringify([project, instance, minutes, path, errorsOnly]);
  const [zoomSelection, setZoomSelection] = useState<{ scope: string; zoom?: XlogZoom }>({
    scope,
  });
  const zoom = zoomSelection.scope === scope ? zoomSelection.zoom : undefined;
  const onZoomChange = useCallback(
    (next?: XlogZoom) => setZoomSelection({ scope, zoom: next }),
    [scope],
  );
  useEffect(() => {
    // 조회 범위 변경 시 이전 시각 선택 폐기, 목록 페이지 이동에서는 유지
    setZoomSelection({ scope });
  }, [scope]);
  const query = useXlog(project, instance, minutes, path, errorsOnly, zoom);
  const [showErrors, setShowErrors] = useState(false);
  const [shortOnly, setShortOnly] = useState(false);
  const [recent, setRecent] = useState(false);
  const onCompactZoom = useCallback(
    (next?: XlogZoom) => {
      setRecent(false);
      onZoomChange(next);
    },
    [onZoomChange],
  );
  const visible = useMemo(() => {
    const items = query.data?.items ?? [];
    if (!compact || (!shortOnly && !showErrors)) return items;
    return items.filter(
      ({ payload }) =>
        (!shortOnly || payload.duration_ms <= 1000) && (!showErrors || payload.status >= 400),
    );
  }, [compact, query.data, shortOnly, showErrors]);
  const slowIds = useMemo(() => {
    if (!compact) return [];
    const end =
      query.data?.window_start != null
        ? query.data.window_start + minutes * 60_000
        : query.dataUpdatedAt;
    const start = recent ? end - recentMinutes * 60_000 : -Infinity;
    // 상위 6건만 유지해 전체 정렬과 동일한 요청의 반복 조회를 피한다.
    const top: XlogPoint[] = [];
    for (const item of visible) {
      const { started_at, duration_ms } = item.payload;
      if (started_at < start || (zoom && (started_at < zoom.start || started_at > zoom.end)))
        continue;
      const at = top.findIndex(
        (other) =>
          duration_ms > other.payload.duration_ms ||
          (duration_ms === other.payload.duration_ms && item.id > other.id),
      );
      if (at !== -1) top.splice(at, 0, item);
      else if (top.length < 6) top.push(item);
      if (top.length > 6) top.pop();
    }
    return top.map((item) => item.id);
  }, [
    compact,
    visible,
    zoom,
    recent,
    recentMinutes,
    query.data?.window_start,
    minutes,
    query.dataUpdatedAt,
  ]);
  const slowRows = useQuery({
    queryKey: ['xlog-slowest', project, instance, slowIds],
    queryFn: () => DefaultService.getXlogRows({ project, instance, ids: slowIds.join(',') }),
    enabled: !!slowIds.length,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const slowest = slowIds.flatMap((id) => slowRows.data?.filter((row) => row.id === id) ?? []);
  const compactPanel = (body: React.ReactNode) => (
    <Surface
      className="ui-xlog xlog-chart-card"
      bodyClassName="ui-xlog__body"
      role="region"
      aria-label="XLog 그래프"
      aria-busy={query.isPending}
      title={
        <Link title="요청 기록" to={`/xlog?${new URLSearchParams({ project, instance })}`}>
          XLog
        </Link>
      }
      action={<span>최근 {minutes < 60 ? `${minutes}분` : `${minutes / 60}시간`}</span>}
    >
      {body}
    </Surface>
  );
  if (query.isPending) {
    return compact ? compactPanel(<PanelLoading label="XLog" />) : <Loading />;
  }
  if (!query.data) {
    return <Failure />;
  }
  const { items, summary, enabled_projects, eligible_instances, connected_instances } = query.data;

  if (!detailed && !compact && !enabled_projects && !items.length) {
    return null;
  }
  const statistic = (title: string, value: number | string, suffix = '', error = false) =>
    compact || detailed ? (
      <div className={compact ? 'ui-xlog-kpi' : 'xlog-kpi'}>
        <strong className={error ? 'ui-status' : ''} data-status={error ? 'DOWN' : undefined}>
          {typeof value === 'number' ? value.toLocaleString('ko-KR') : value}
          {suffix && (compact ? <small> {suffix}</small> : ` ${suffix}`)}{' '}
          {compact && error && summary.count > 0 && (
            <small>{((100 * summary.errors) / summary.count).toFixed(2)}%</small>
          )}
        </strong>
        <span>{title}</span>
      </div>
    ) : (
      <Statistic
        title={title}
        value={value}
        suffix={suffix || undefined}
        styles={{
          content: {
            fontSize: token.fontSizeHeading3,
            color: error ? token.colorError : undefined,
          },
        }}
      />
    );
  const Section = detailed ? Surface : 'div';
  const content = (
    <>
      {!compact && !detailed && enabled_projects > 0 && (
        <p className="xlog-connection-status">
          {!eligible_instances
            ? 'XLog 수집에는 사용 중인 인스턴스의 웹소켓 설정이 필요합니다.'
            : connected_instances
              ? `웹소켓 연결 ${connected_instances}/${eligible_instances} · 연결된 서버의 요청 수집 중`
              : '웹소켓 연결 끊김 · 수집이 중단되어 저장된 요청만 표시합니다.'}
        </p>
      )}
      {query.isError && <Alert type="warning" title="갱신에 실패해 마지막 기록을 표시합니다." />}
      <Section
        role={detailed ? 'region' : undefined}
        aria-label={detailed ? 'XLog 요청 요약' : undefined}
        className={detailed ? 'xlog-summary-surface' : 'xlog-inline-surface'}
      >
        <div className={compact ? 'ui-xlog-summary' : 'xlog-kpis'}>
          <Link
            aria-label={`수집 요청 ${summary.count.toLocaleString()}건 보기`}
            to={`/xlog?${new URLSearchParams({ project, instance })}`}
          >
            {statistic(
              compact ? '요청 수' : '수집 요청',
              summary.count,
              compact || detailed ? '' : '건',
            )}
          </Link>
          <Link
            aria-label={`HTTP 오류 ${summary.errors.toLocaleString()}건 보기`}
            to={`/xlog?${new URLSearchParams({ project, instance, errorsOnly: 'true' })}`}
          >
            {statistic(
              'HTTP 오류',
              summary.errors,
              compact || detailed ? '' : '건',
              summary.errors > 0,
            )}
          </Link>
          {statistic(
            '평균 응답시간',
            summary.count && summary.average_ms != null ? Math.round(summary.average_ms) : '—',
            'ms',
          )}
          {statistic(
            'P95 응답시간',
            summary.count && summary.p95_ms != null ? Math.round(summary.p95_ms) : '—',
            'ms',
          )}
        </div>
      </Section>
      <Section
        {...(detailed
          ? {
              title: 'XLog · 요청 응답시간 분포',
              action:
                enabled_projects > 0 ? (
                  <span className="xlog-connection-status" role="status">
                    {!eligible_instances
                      ? '수집 대상 없음'
                      : connected_instances
                        ? `웹소켓 연결 ${connected_instances}/${eligible_instances}`
                        : '웹소켓 연결 끊김 · 저장된 요청 표시'}
                  </span>
                ) : undefined,
            }
          : {})}
        className={detailed ? 'xlog-plot-panel' : 'xlog-inline-surface xlog-distribution'}
        role={detailed ? 'region' : undefined}
        aria-label={detailed ? 'XLog 요청 응답시간 분포' : undefined}
      >
        {compact && (
          <div className="xlog-compact-plot-heading">
            <strong>응답시간 분포</strong>
            <div className="ui-metric__actions">
              <Segmented
                size="small"
                aria-label="응답시간 범위"
                options={[
                  {
                    label: <span title="로그 축 · 1ms 이하는 같은 높이에 표시">전체</span>,
                    value: 'all',
                  },
                  { label: '1초 이하', value: 'fast' },
                ]}
                value={shortOnly ? 'fast' : 'all'}
                onChange={(v) => setShortOnly(v === 'fast')}
              />
              <TextButton
                type="button"
                className="ui-metric__reset"
                aria-label="XLog 확대 초기화"
                title="확대 초기화"
                disabled={!zoom}
                onClick={() => onZoomChange(undefined)}
              >
                <ReloadOutlined aria-hidden="true" />
              </TextButton>
            </div>
          </div>
        )}
        {visible.length ? (
          <XlogChart
            key={scope}
            items={visible}
            shortOnly={shortOnly}
            onSelect={choose}
            compact={compact}
            rangeMinutes={minutes}
            rangeEnd={
              query.data.window_start != null
                ? query.data.window_start + minutes * 60000
                : query.dataUpdatedAt
            }
            zoom={zoom}
            onZoomChange={compact ? onCompactZoom : onZoomChange}
          />
        ) : (
          <>
            <Empty>
              {items.length
                ? '조건에 맞는 요청이 없습니다.'
                : enabled_projects
                  ? '수집된 요청이 없습니다. 인스턴스의 웹소켓 연결 상태와 조회 기간을 확인하세요.'
                  : 'XLog 미사용입니다. 저장된 이력은 조회할 수 있습니다.'}
            </Empty>
            {!compact && zoom && (
              <Button onClick={() => onZoomChange(undefined)}>확대 초기화</Button>
            )}
          </>
        )}
        {detailed && minutes > 60 && (
          <Button disabled={query.isFetching} onClick={() => void query.refresh()}>
            새로고침
          </Button>
        )}
        {!compact && !detailed && (
          <p className="xlog-data-note">
            최근 {minutes < 60 ? `${minutes}분` : `${minutes / 60}시간`}의 보관 중인 수집 데이터
            전체 기준 · 점을 클릭하면 요청 정보를 확인합니다.
          </p>
        )}
      </Section>
      {compact && items.length > 0 && (
        <section className="slow-requests" aria-label="응답시간이 긴 요청">
          <div className="slow-toolbar">
            <h4>느린 요청</h4>
            {zoom ? (
              <TextButton
                className="clear-window"
                aria-label="선택 구간 해제"
                onClick={() => onZoomChange(undefined)}
              >
                {formatRequestTime(zoom.start)} – {formatRequestTime(zoom.end)} ×
              </TextButton>
            ) : (
              recentMinutes < minutes && (
                <Checkbox checked={recent} onChange={(e) => setRecent(e.target.checked)}>
                  최근 {recentMinutes}분
                </Checkbox>
              )
            )}
            <Checkbox checked={showErrors} onChange={(e) => setShowErrors(e.target.checked)}>
              오류만
            </Checkbox>
          </div>
          <div className="slow-columns" aria-hidden="true">
            <span>시각</span>
            <span>요청 경로</span>
            <span>HTTP</span>
            <span>응답시간</span>
          </div>
          {slowRows.isError && <p role="alert">느린 요청을 불러오지 못했습니다.</p>}
          {!slowRows.isError && slowest.length === 0 && visible.length > 0 && (
            <p>{slowIds.length && slowRows.isPending ? '불러오는 중…' : '해당 요청 없음'}</p>
          )}
          {slowest.map((item) => (
            <button
              className="ui-data-row"
              key={item.id}
              type="button"
              onClick={(event) => {
                requestTrigger.current = event.currentTarget;
                choose(item);
              }}
            >
              <time>{formatRequestTime(item.payload.started_at)}</time>
              <span className="request-path" title={item.payload.path}>
                <span>{item.payload.method}</span> {item.payload.path}
              </span>
              <span className="request-code" data-error={item.payload.status >= 400}>
                <span className="visually-hidden">HTTP </span>
                {item.payload.status}
              </span>
              <span className="request-ms">
                {item.payload.duration_ms >= 1000 ? (
                  <>
                    {(item.payload.duration_ms / 1000).toFixed(2)} <small>초</small>
                  </>
                ) : (
                  <>
                    {item.payload.duration_ms.toLocaleString('ko-KR')} <small>ms</small>
                  </>
                )}
              </span>
            </button>
          ))}
        </section>
      )}
      {detailed && (
        <XlogRequestList
          key={JSON.stringify([project, instance, minutes, path, errorsOnly])}
          project={project}
          instance={instance}
          data={query.data}
          zoom={zoom}
          path={path}
          errorsOnly={errorsOnly}
          onSelect={choose}
          onBlock={isAdmin ? blockRequest : undefined}
        />
      )}
      {selected && (
        <XlogRequestDialog
          selected={selected}
          project={project}
          instance={instance}
          onClose={() => select(undefined)}
          onBlock={isAdmin ? blockRequest : undefined}
        />
      )}
      {isAdmin && blockTarget && (
        <XlogIpBlocks target={blockTarget} onClose={() => setBlockTarget(undefined)} />
      )}
    </>
  );
  if (detailed) {
    return <div className="xlog-overview xlog-detailed">{content}</div>;
  }
  if (compact) return compactPanel(content);
  return (
    <Card
      size="small"
      styles={{ header: { paddingInline: token.padding }, body: { padding: token.padding } }}
      className={compact ? 'metric-chart-card xlog-chart-card' : 'xlog-overview'}
      role={compact ? 'region' : undefined}
      aria-label={compact ? 'XLog 그래프' : undefined}
      title={
        <Typography.Title level={compact ? 3 : 2} style={{ fontSize: token.fontSizeLG, margin: 0 }}>
          XLog{' '}
          <Typography.Text type="secondary" style={{ fontSize: token.fontSizeSM, fontWeight: 400 }}>
            {compact ? `최근 ${minutes / 60}시간` : '요청 응답시간'}
          </Typography.Text>
        </Typography.Title>
      }
      extra={
        <Link className="ui-detail-link" to={`/xlog?${new URLSearchParams({ project, instance })}`}>
          요청 기록
        </Link>
      }
    >
      {content}
    </Card>
  );
}

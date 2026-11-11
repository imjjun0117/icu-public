import { Button } from './ui';
// 중앙 저장 이력으로 요청 분포와 수집 데이터 기준 요약 표시
import { DotChartOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DefaultService } from '../generated';
import Surface from './ui/Surface';
import XlogChart, { type XlogItem, type XlogZoom } from './XlogChart';
import { ProDescriptions } from '@ant-design/pro-components';
import XlogRequestList from './XlogRequestList';
import { formatRequestDateTime } from './xlogTime';
import { Alert, Card, Modal, Statistic, Typography, theme } from 'antd';
import { Empty, Failure, Loading } from './QueryState';

export default function XlogOverview({
  project = '',
  instance = '',
  minutes = 60,
  path = '',
  errorsOnly = false,
  detailed = false,
  compact = false,
}: {
  project?: string;
  instance?: string;
  minutes?: number;
  path?: string;
  errorsOnly?: boolean;
  detailed?: boolean;
  compact?: boolean;
}) {
  const { token } = theme.useToken();
  const [selected, select] = useState<XlogItem>();
  const beforeId = 0;
  const choose = useCallback((item: XlogItem) => select(item), []);
  const scope = JSON.stringify([project, instance, minutes, path, errorsOnly, beforeId]);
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
  const query = useQuery({
    queryKey: ['xlog', project, instance, minutes, path, errorsOnly, beforeId],
    queryFn: () =>
      DefaultService.getXlog({ project, instance, minutes, path, errorsOnly, beforeId }),
    refetchInterval: beforeId === 0 ? 5000 : false,
    retry: false,
  });
  if (query.isPending) {
    return <Loading />;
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
          {suffix && ` ${suffix}`}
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
            {statistic('수집 요청', summary.count, compact || detailed ? '' : '건')}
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
          {statistic('평균 응답시간', summary.count ? Math.round(summary.average_ms) : '—', 'ms')}
          {statistic('P95 응답시간', summary.count ? Math.round(summary.p95_ms) : '—', 'ms')}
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
        className={detailed ? 'xlog-plot-panel' : 'xlog-inline-surface'}
        role={detailed ? 'region' : undefined}
        aria-label={detailed ? 'XLog 요청 응답시간 분포' : undefined}
      >
        {compact && (
          <div className="xlog-compact-plot-heading">
            <strong>요청 응답시간 분포</strong>
            <span>ms</span>
          </div>
        )}
        {items.length ? (
          <XlogChart
            key={scope}
            items={items}
            onSelect={choose}
            compact={compact}
            rangeMinutes={minutes}
            rangeEnd={query.dataUpdatedAt}
            zoom={zoom}
            onZoomChange={onZoomChange}
          />
        ) : (
          <>
            <Empty>
              {enabled_projects
                ? '수집된 요청이 없습니다. 인스턴스의 웹소켓 연결 상태와 조회 기간을 확인하세요.'
                : 'XLog 미사용입니다. 저장된 이력은 조회할 수 있습니다.'}
            </Empty>
            {zoom && <Button onClick={() => onZoomChange(undefined)}>확대 초기화</Button>}
          </>
        )}
        {compact && (
          <div className="xlog-compact-note">
            <p>최근 {minutes < 60 ? `${minutes}분` : `${minutes / 60}시간`}의 수집 데이터 기준</p>
            <p>점을 선택하면 요청 정보를 확인할 수 있습니다.</p>
          </div>
        )}
        {!compact && !detailed && (
          <p className="xlog-data-note">
            최근 {minutes < 60 ? `${minutes}분` : `${minutes / 60}시간`}의 보관 중인 수집 데이터
            기준 · 차트 최대 1,000건 · 점을 클릭하면 요청 정보를 확인합니다.
          </p>
        )}
      </Section>
      {detailed && (
        <XlogRequestList
          key={JSON.stringify([project, instance, minutes, path, errorsOnly])}
          project={project}
          instance={instance}
          minutes={minutes}
          path={path}
          errorsOnly={errorsOnly}
          onSelect={choose}
        />
      )}
      {selected && (
        <Modal
          open
          title="요청 정보"
          onCancel={() => select(undefined)}
          footer={<Button onClick={() => select(undefined)}>닫기</Button>}
        >
          <ProDescriptions
            column={1}
            bordered
            dataSource={{
              scope: `${selected.project_name} / ${selected.instance_name}`,
              started: formatRequestDateTime(selected.payload.started_at),
              request: `${selected.payload.method} ${selected.payload.path}`,
              duration: `${selected.payload.duration_ms} ms`,
              status: selected.payload.status,
            }}
            columns={[
              { title: '프로젝트 / 인스턴스', dataIndex: 'scope' },
              { title: '시각', dataIndex: 'started' },
              { title: '요청', dataIndex: 'request' },
              { title: '응답시간', dataIndex: 'duration' },
              { title: 'HTTP 결과', dataIndex: 'status' },
            ]}
          />
        </Modal>
      )}
    </>
  );
  if (detailed) {
    return <div className="xlog-overview xlog-detailed">{content}</div>;
  }
  if (compact) {
    return (
      <Surface
        className="ui-xlog xlog-chart-card"
        bodyClassName="ui-xlog__body"
        role="region"
        aria-label="XLog 그래프"
      >
        <header className="ui-xlog__header">
          <h3 className="ui-icon-title">
            <span className="ui-title-icon" aria-hidden="true">
              <DotChartOutlined />
            </span>
            <span>XLog</span>
          </h3>
          <span>최근 {minutes < 60 ? `${minutes}분` : `${minutes / 60}시간`}</span>
          <Link to={`/xlog?${new URLSearchParams({ project, instance })}`}>요청 기록 →</Link>
        </header>
        {content}
      </Surface>
    );
  }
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
      extra={<Link to={`/xlog?${new URLSearchParams({ project, instance })}`}>요청 기록 →</Link>}
    >
      {content}
    </Card>
  );
}

// 외부 서비스의 잔여량 및 응답 지표 표시
import { useId, useState, type ReactNode } from 'react';
import { DownOutlined } from '@ant-design/icons';
import { TextButton, UsageMeter } from '../ui';
import type { ApiCheck } from '../../api';
import type { ServiceMetric } from '../../generated';
import { Card, Collapse, Tag, Typography, theme } from 'antd';

export default function ServiceInfoCard({
  check,
  action,
  showServer = true,
  embedded = false,
}: {
  check: ApiCheck;
  action?: ReactNode;
  showServer?: boolean;
  embedded?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const { token } = theme.useToken();
  const info = check.service_info;
  if (!info) {
    return null;
  }
  const unused = check.monitoring_enabled === false;
  const color = unused
    ? 'grey'
    : info.status === 'DOWN'
      ? 'red'
      : info.status === 'WARN'
        ? 'orange'
        : info.status === 'UP'
          ? 'green'
          : 'grey';
  const label = unused
    ? '미사용 · 마지막 기록'
    : info.status === 'DOWN'
      ? '정보 위험'
      : info.status === 'WARN'
        ? '정보 경고'
        : info.status === 'UP'
          ? '정보 정상'
          : '정보 미확인';
  if (embedded) {
    const priority = info.metrics.filter(
      (m) => m.key === 'balance' || m.key.endsWith('_remaining_estimate'),
    );
    const summary = (priority.some((m) => m.key !== 'balance') ? priority : info.metrics).slice(
      0,
      4,
    );
    const hasDetails =
      info.description ||
      summary.length < info.metrics.length ||
      summary.some((m) => m.warning != null || m.critical != null);
    const status = unused ? 'UNKNOWN' : check.status;
    return (
      <section className="dashboard-service-info" aria-label={`서비스 정보 · ${info.title}`}>
        <header className="dashboard-service-heading">
          <h3>{info.title}</h3>
          <span className="ui-status dashboard-service-status" data-status={status}>
            {unused
              ? '미사용 · 마지막 기록'
              : {
                  UP: info.status === 'UP' ? '정상' : '점검 정상',
                  DOWN: '점검 실패',
                  WARN: '점검 경고',
                  UNKNOWN: '결과 미확인',
                }[status]}
          </span>
          {!unused && info.status !== 'UP' && (
            <span className="ui-status" data-status={info.status}>
              {label}
            </span>
          )}
        </header>
        <dl className="service-summary">
          {summary.map((metric) => (
            <Metric key={metric.key} metric={metric} unused={unused} compact />
          ))}
        </dl>
        <div className="service-actions">
          {action}
          {hasDetails && (
            <TextButton
              aria-controls={detailsId}
              aria-expanded={expanded}
              aria-label={info.title + (expanded ? ' 상세 접기' : ' 상세 보기')}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? '접기' : '상세'} <DownOutlined aria-hidden />
            </TextButton>
          )}
        </div>
        {hasDetails && (
          <div id={detailsId} hidden={!expanded} className="service-details">
            {expanded && (
              <>
                <dl className="service-info-metrics">
                  {info.metrics.map((metric) => (
                    <Metric key={metric.key} metric={metric} unused={unused} />
                  ))}
                </dl>
                {info.description && <p className="service-balance-note">{info.description}</p>}
              </>
            )}
          </div>
        )}
      </section>
    );
  }
  return (
    <Card
      size="small"
      variant="outlined"
      styles={{ header: { paddingInline: token.padding }, body: { padding: token.padding } }}
      role="region"
      aria-label={`서비스 정보 · ${info.title} · ${check.project_name ?? check.project_id} / ${check.instance_name ?? check.instance_id}`}
      title={<h3 style={{ fontSize: token.fontSizeLG, margin: 0 }}>{info.title}</h3>}
      extra={<Tag color={color === 'grey' ? 'default' : color}>{label}</Tag>}
    >
      {showServer && (
        <Typography.Paragraph type="secondary">
          {check.project_name ?? check.project_id} / {check.instance_name ?? check.instance_id}
        </Typography.Paragraph>
      )}
      <dl className="service-info-metrics">
        {info.metrics.slice(0, 4).map((metric) => (
          <Metric key={metric.key} metric={metric} unused={unused} />
        ))}
      </dl>
      {info.metrics.length > 4 && (
        <Collapse
          items={[
            {
              key: 'more',
              label: `추가 항목 ${info.metrics.length - 4}개 보기`,
              children: (
                <dl className="service-info-metrics">
                  {info.metrics.slice(4).map((metric) => (
                    <Metric key={metric.key} metric={metric} unused={unused} />
                  ))}
                </dl>
              ),
            },
          ]}
        />
      )}
      <p className="service-balance-note">{info.description}</p>
      <p className="service-balance-note">
        {info.metrics.length}개 항목 중 {info.collected}개 수집 · 정보 경고는 표시 항목의 기준이며
        API 요청 상태와 별도로 표시합니다.
      </p>
      <footer>
        <span>
          마지막 조회{' '}
          <time dateTime={check.checked_at ?? undefined}>
            {check.checked_at ? new Date(check.checked_at).toLocaleString('ko-KR') : '기록 없음'}
          </time>
        </span>
        {action}
      </footer>
    </Card>
  );
}

function Metric({
  metric,
  unused,
  compact = false,
}: {
  metric: ServiceMetric;
  unused: boolean;
  compact?: boolean;
}) {
  const color =
    unused || metric.status === 'UNKNOWN'
      ? 'grey'
      : metric.status === 'DOWN'
        ? 'red'
        : metric.status === 'WARN'
          ? 'orange'
          : undefined;
  const label =
    metric.status === 'DOWN' ? '위험 기준' : metric.status === 'WARN' ? '경고 기준' : '미수집';
  const format = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 4 });
  const value =
    metric.value == null
      ? '미수집'
      : typeof metric.value === 'number'
        ? Number.isFinite(metric.value)
          ? format(metric.value)
          : '미수집'
        : typeof metric.value === 'boolean'
          ? metric.value
            ? '예'
            : '아니요'
          : metric.value;
  return (
    <div className="service-info-metric">
      <dt title={metric.label}>
        {compact ? metric.label.replace(' 예상 발송 가능 건수', ' 발송 가능') : metric.label}
      </dt>
      <dd>
        {value}
        {value !== '미수집' && metric.unit && (
          <span className="service-info-unit">{metric.unit}</span>
        )}
      </dd>
      {compact &&
        metric.unit === '%' &&
        typeof metric.value === 'number' &&
        metric.value >= 0 &&
        metric.value <= 100 && (
          <UsageMeter label={metric.label + ' ' + metric.value + '%'} value={metric.value} />
        )}
      {color && (unused || value !== '미수집' || metric.status !== 'UNKNOWN') && (
        <Tag color={color === 'grey' ? 'default' : color}>{unused ? '마지막 기록' : label}</Tag>
      )}
      {!compact && (metric.warning != null || metric.critical != null) && (
        <small>
          {metric.warning != null &&
            `경고 ${format(metric.warning)}${metric.unit} ${metric.direction === 'HIGH' ? '이상' : '이하'}`}
          {metric.warning != null && metric.critical != null && ' · '}
          {metric.critical != null &&
            `위험 ${format(metric.critical)}${metric.unit} ${metric.direction === 'HIGH' ? '이상' : '이하'}`}
        </small>
      )}
    </div>
  );
}

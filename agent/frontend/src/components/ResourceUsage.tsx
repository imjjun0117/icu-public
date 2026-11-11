// 사용량·전체 용량·사용률 표시
import { byteUnitFor, formatBytes, formatPercent } from '../utils/format';
import UsageMeter from './ui/UsageMeter';
import { Progress, Typography, theme } from 'antd';

export default function ResourceUsage({
  used,
  total,
  capacityLabel = '전체',
  unit = 'bytes',
  label,
  valueLabel,
  dense = false,
}: {
  used?: number | null;
  total?: number | null;
  capacityLabel?: string;
  unit?: 'bytes' | 'ratio';
  label?: string;
  valueLabel?: string;
  dense?: boolean;
}) {
  const { token } = theme.useToken();
  const usage = typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used : null;
  const capacity = typeof total === 'number' && Number.isFinite(total) && total > 0 ? total : null;
  const ratio = usage != null && capacity != null ? usage / capacity : null;
  const byteUnit = byteUnitFor(capacity ?? usage ?? 0);
  if (dense) {
    return (
      <div className="ui-usage">
        {label && <span className="ui-usage__label">{label}</span>}
        <div className="ui-usage__heading">
          <strong className="ui-usage__value">{formatPercent(ratio)}</strong>
          <span
            className="ui-usage__detail"
            aria-label={valueLabel}
            title={
              unit === 'ratio'
                ? '전체 CPU 기준 사용률'
                : `${formatBytes(usage, byteUnit)} / ${formatBytes(capacity, byteUnit)} · ${capacityLabel}`
            }
          >
            {unit === 'ratio'
              ? '전체 CPU 기준 사용률'
              : `${formatBytes(usage, byteUnit)} / ${formatBytes(capacity, byteUnit)} · ${capacityLabel}`}
          </span>
        </div>
        <UsageMeter
          value={ratio == null ? null : ratio * 100}
          label={`${label ?? capacityLabel} 사용률`}
        />
      </div>
    );
  }
  return (
    <div className="resource-usage">
      {label && <span className="resource-usage-label">{label}</span>}
      <div className="resource-usage-heading">
        <div className="resource-usage-value" aria-label={valueLabel}>
          <Typography.Text
            strong
            style={{ fontSize: dense ? token.fontSizeLG : token.fontSizeHeading3 }}
          >
            {unit === 'ratio' ? formatPercent(usage) : formatBytes(usage, byteUnit)}
          </Typography.Text>
          {unit === 'bytes' && <span> / {formatBytes(capacity, byteUnit)}</span>}
        </div>
        {unit === 'bytes' && <span className="resource-usage-percent">{formatPercent(ratio)}</span>}
      </div>
      {ratio != null && (
        <Progress
          percent={Math.min(100, ratio * 100)}
          strokeColor={token.colorPrimary}
          size={{ height: 5 }}
          strokeLinecap="butt"
          showInfo={false}
          aria-label={`${label ?? capacityLabel} 사용률`}
          aria-valuetext={formatPercent(ratio)}
        />
      )}
      <Typography.Text type="secondary" className="resource-usage-note">
        {unit === 'ratio' ? (
          '전체 CPU 기준 사용률'
        ) : (
          <>
            {capacityLabel} {formatBytes(capacity, byteUnit)}
            {usage != null && capacity != null && (
              <> · 여유 {formatBytes(Math.max(0, capacity - usage), byteUnit)}</>
            )}
          </>
        )}
      </Typography.Text>
    </div>
  );
}

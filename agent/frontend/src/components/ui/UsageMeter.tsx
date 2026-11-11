// 수집된 유효한 비율만 막대로 표시하며 미수집 값을 0으로 대체하지 않음
import type { CSSProperties } from 'react';
import '../../styles/ui.css';

export default function UsageMeter({
  value,
  label,
  size = 'small',
}: {
  value: number | null;
  label: string;
  size?: 'small' | 'medium';
}) {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  const percent = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`ui-meter ui-meter--${size}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${value.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`}
      style={{ '--ui-meter-value': `${percent}%` } as CSSProperties}
    >
      <span />
    </div>
  );
}

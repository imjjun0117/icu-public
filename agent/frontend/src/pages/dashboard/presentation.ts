export function safeNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

// 미수집 값과 실제 사용률 0%를 구분한다.
export function safeRatio(used?: number | null, total?: number | null) {
  const value = safeNumber(used);
  const capacity = safeNumber(total);
  return value !== null && capacity ? value / capacity : null;
}

export function formatTime(value?: string | null) {
  return value ? new Date(value).toLocaleTimeString('en-GB', { hourCycle: 'h23' }) : '시각 미수집';
}

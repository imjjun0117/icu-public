import type { IncidentRule, ResourceResponse, DbPoolResponse } from '../../../generated';

type Point = [number, number | null];
function ratio(used: number | null, total: number | null) {
  return used != null && total && total > 0 ? (used / total) * 100 : null;
}

export function ruleSamples(
  metric: IncidentRule['metric'],
  resources: ResourceResponse | undefined,
  pools: DbPoolResponse | undefined,
  subject: string,
) {
  if (metric === 'DB_POOL')
    return (pools?.history ?? [])
      .filter((p) => p.pool_id === subject)
      .map<Point>((p) => [Date.parse(p.sampled_at), ratio(p.active, p.max_size)]);
  if (metric === 'DISK')
    return (resources?.disk_history ?? [])
      .filter((p) => p.path_id === subject)
      .map<Point>((p) => [Date.parse(p.sampled_at), ratio(p.used_bytes, p.total_bytes)]);
  return (resources?.history ?? []).map<Point>((p) => [
    Date.parse(p.sampled_at),
    metric === 'SYSTEM_CPU'
      ? p.system_cpu_ratio == null
        ? null
        : p.system_cpu_ratio * 100
      : metric === 'PHYSICAL_MEMORY'
        ? ratio(p.physical_memory_used_bytes, p.physical_memory_total_bytes)
        : metric === 'JVM_HEAP'
          ? ratio(p.heap_used_bytes, p.heap_max_bytes)
          : 0,
  ]);
}

// 수집 공백은 자원 사용률의 연속 구간을 끊고, 수집 중단 규칙에서만 별도로 측정한다.
export function previewRule(
  samples: Point[],
  rule: IncidentRule,
  gapSeconds: number,
  from: number,
  now: number,
) {
  const points: Point[] = [];
  const matches: [number, number][] = [];
  const missing = rule.metric === 'COLLECTION';
  const limit =
    rule.enabled && Number.isInteger(rule.minutes) && rule.minutes >= 1 && rule.minutes <= 1440
      ? missing
        ? rule.minutes
        : rule.percent != null && rule.percent >= 0.01 && rule.percent <= 100
          ? rule.percent
          : null
      : null;
  let start: number | undefined;
  let last: number | undefined;
  function finish() {
    if (start != null && last != null && last - start >= rule.minutes * 60000)
      matches.push([start, last]);
    start = undefined;
  }
  function gap(at: number) {
    if (last == null || at < from || at <= last) return;
    const minutes = (at - last) / 60000;
    if (last < from) points.push([from, (from - last) / 60000]);
    points.push([at === now ? at : at - 1, minutes]);
    if (limit != null && minutes >= limit) matches.push([Math.max(from, last), at]);
  }
  for (const [at, value] of samples) {
    if (at > now) break;
    if (at < from) {
      last = at;
      continue;
    }
    if (missing) {
      gap(at);
    } else {
      if (last != null && at - last > gapSeconds * 1000) {
        finish();
        points.push([at - 1, null]);
      }
      if (limit != null && value != null && value >= limit) start ??= at;
      else finish();
    }
    points.push([at, value]);
    last = at;
  }
  if (missing) gap(now);
  else finish();
  const values = points.flatMap(([, v]) => (v == null ? [] : [v]));
  const current = missing
    ? points.at(-1)?.[1]
    : last != null && now - last <= gapSeconds * 1000
      ? points.at(-1)?.[1]
      : null;
  return {
    points,
    matches,
    limit,
    current,
    average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
    maximum: values.length ? Math.max(...values) : null,
  };
}

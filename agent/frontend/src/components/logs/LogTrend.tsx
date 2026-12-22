import { useMemo } from 'react';
import type { LogBuffer, LogEntry } from './logEntries';

export function formatTime(time: number) {
  return new Date(time).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

export default function LogTrend({
  entries,
  batches,
  selected,
  onSelect,
}: {
  entries: LogEntry[];
  batches: LogBuffer['batches'];
  selected?: number;
  onSelect: (start?: number) => void;
}) {
  const bars = useMemo(() => {
    const groups = new Map(batches.map((b) => [b.start, { ...b, total: 0, error: 0, warn: 0 }]));
    for (const entry of entries) {
      if (entry.batch === undefined) continue;
      const group = groups.get(entry.batch);
      if (!group) continue;
      group.total++;
      if (entry.level === 'ERROR' || entry.level === 'FATAL') group.error++;
      if (entry.level === 'WARN') group.warn++;
    }
    return [...groups.values()].filter((b) => b.total);
  }, [batches, entries]);
  const max = Math.max(1, ...bars.map((b) => b.total));
  if (!bars.length) return null;
  return (
    <div className="log-trend">
      <div className="log-trend-bars" role="group" aria-label="수신 시각별 로그 수">
        {bars.map((b) => {
          const label =
            formatTime(b.time) +
            ' 수신 · 전체 ' +
            b.total +
            '건 · 경고 ' +
            b.warn +
            '건 · 오류 ' +
            b.error +
            '건';
          return (
            <button
              key={b.start}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={selected === b.start}
              onClick={() => onSelect(selected === b.start ? undefined : b.start)}
            >
              {[b.total - b.error - b.warn, b.warn, b.error].map((count, index) => (
                <span key={index} hidden={!count} style={{ height: (100 * count) / max + '%' }} />
              ))}
            </button>
          );
        })}
      </div>
      <div className="log-trend-axis">
        {bars.map((bar, i) => (
          <span key={bar.start}>
            {(i === 0 ||
              i === bars.length - 1 ||
              (i % Math.ceil(bars.length / 8) === 0 &&
                bars.length - i > Math.ceil(bars.length / 8))) &&
              formatTime(bar.time)}
          </span>
        ))}
      </div>
    </div>
  );
}

import { memo, type RefObject, type UIEventHandler } from 'react';
import type { LogEntry } from './logEntries';

type Match = { id: number; start: number; end: number };

function marked(raw: string, match: Match) {
  return (
    <>
      {raw.slice(0, match.start)}
      <mark>{raw.slice(match.start, match.end)}</mark>
      {raw.slice(match.end)}
    </>
  );
}

// 표에 표시되는 필드는 제자리에서 강조하고 숨겨진 스레드·예외가 일치하면 원문을 보여 준다.
function tableFields(entry: LogEntry, hit?: Match) {
  const stamp = entry.stamp.match(/\d\d:\d\d:\d\d(?:[.,]\d+)?/)?.[0] ?? '';
  const fields = [stamp, entry.level, entry.logger, entry.message];
  if (!hit) return fields;
  const line = entry.raw.split('\n', 1)[0].trimEnd();
  const offsets = [
    line.indexOf(stamp),
    line.indexOf(entry.level),
    line.lastIndexOf(entry.logger, line.length - entry.message.length),
    line.length - entry.message.length,
  ];
  const index = fields.findIndex(
    (value, i) =>
      value && offsets[i] >= 0 && offsets[i] <= hit.start && hit.end <= offsets[i] + value.length,
  );
  if (index < 0) return [stamp, entry.level, entry.logger, marked(entry.raw.trimEnd(), hit)];
  return fields.map((value, i) =>
    i === index
      ? marked(value, { ...hit, start: hit.start - offsets[i], end: hit.end - offsets[i] })
      : value,
  );
}

function terminalLine(entry: LogEntry) {
  const { raw, stamp, level, thread, logger } = entry;
  // 원문을 다시 조립하지 않고 인식한 부분에만 색상을 적용한다.
  let offset = 0;
  const parts = [stamp, level, thread && '[' + thread + ']', logger].map((token, i) => {
    if (!token) return null;
    const pos = raw.indexOf(token, offset);
    if (pos < 0) return null;
    const before = raw.slice(offset, pos);
    offset = pos + token.length;
    return (
      <span key={i}>
        {before}
        <span className={['log-stamp', 'log-severity', 'log-thread', 'log-logger'][i]}>
          {token}
        </span>
      </span>
    );
  });
  return (
    <>
      {parts}
      {raw.slice(offset)}
    </>
  );
}

export default memo(function LogOutput({
  entries,
  terminal,
  color,
  match,
  selected,
  wrap,
  outputRef,
  onScroll,
  onSelect,
  onReset,
}: {
  entries: LogEntry[];
  terminal: boolean;
  color: boolean;
  match?: Match;
  selected?: number;
  wrap: boolean;
  outputRef: RefObject<HTMLDivElement | null>;
  onScroll: UIEventHandler<HTMLDivElement>;
  onSelect: (id: number) => void;
  onReset: () => void;
}) {
  return (
    <div
      ref={outputRef}
      tabIndex={0}
      aria-label={terminal ? '로그 원문' : '로그 목록'}
      className={
        'live-log-output' +
        (wrap ? ' live-log-output--wrap' : '') +
        (terminal && !color ? ' log-plain' : '')
      }
      onScroll={onScroll}
      onClick={(event) => {
        const row = (event.target as HTMLElement).closest<HTMLElement>('[data-entry]');
        if (row && !window.getSelection()?.toString()) onSelect(Number(row.dataset.entry));
      }}
    >
      {!terminal && (
        <div className="log-columns">
          <span className="log-number" title="현재 버퍼 내 순번">
            #
          </span>
          <span>시각</span>
          <span>레벨</span>
          <span>로거</span>
          <span>메시지</span>
        </div>
      )}
      {entries.map((entry) => {
        const hit = match?.id === entry.id ? match : undefined;
        const props = {
          'data-entry': entry.id,
          'data-level': entry.level,
          className: 'live-log-line' + (selected === entry.id ? ' log-selected' : ''),
        };
        if (terminal)
          return (
            <div {...props} key={entry.id}>
              {hit ? marked(entry.raw, hit) : color ? terminalLine(entry) : entry.raw}
            </div>
          );
        const [stamp, level, logger, message] = tableFields(entry, hit);
        return (
          <button type="button" {...props} aria-pressed={selected === entry.id} key={entry.id}>
            <span className="log-number">{entry.number}</span>
            <span className="log-stamp" title={entry.stamp}>
              {stamp || '—'}
            </span>
            <span>
              <b className="log-severity">{level || '기타'}</b>
            </span>
            <span className="log-logger" title={entry.logger}>
              {logger || '—'}
            </span>
            <span className="log-message">{message}</span>
          </button>
        );
      })}
      {!entries.length && (
        <p className="log-no-match">
          선택한 조건에 맞는 로그가 없습니다.{' '}
          <button type="button" onClick={onReset}>
            필터 초기화
          </button>
        </p>
      )}
    </div>
  );
});

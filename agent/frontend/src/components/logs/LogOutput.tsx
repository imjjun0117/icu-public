// 원문을 실행하지 않고 줄 번호·로그 레벨·현재 검색 결과만 표시
import { useEffect, useRef, type RefObject, type UIEventHandler } from 'react';

export function appendLogText(previous: string, next: string, reset: boolean) {
  const text = (reset ? next : previous + next).slice(-131072);
  const lines = text.split('\n');
  return lines.length > 2000 ? lines.slice(-2000).join('\n') : text;
}

export type LogMatch = { start: number; end: number };

export function findLogMatches(text: string, search: string): LogMatch[] {
  if (!search) {
    return [];
  }
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(text.matchAll(new RegExp(escaped, 'giu')), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

export default function LogOutput({
  text,
  match,
  outputRef,
  onScroll,
  wrap,
}: {
  text: string;
  match?: LogMatch;
  outputRef: RefObject<HTMLPreElement | null>;
  onScroll: UIEventHandler<HTMLPreElement>;
  wrap: boolean;
}) {
  const active = useRef<HTMLElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [match?.start, match?.end]);
  let offset = 0;
  return (
    <pre
      ref={outputRef}
      className={`live-log-output${wrap ? ' live-log-output--wrap' : ''}`}
      tabIndex={0}
      aria-label="로그 원문"
      onScroll={onScroll}
    >
      <code>
        {text.split('\n').map((line, index, lines) => {
          const start = offset;
          offset += line.length + 1;
          const level = /\b(ERROR|FATAL|WARN|INFO|DEBUG|TRACE)\b/.exec(line);
          const hitStart = match ? Math.max(0, match.start - start) : -1;
          const hitEnd = match ? Math.min(line.length, match.end - start) : -1;
          const hasMatch = hitStart < hitEnd;
          const boundaries = [
            ...new Set([
              0,
              line.length,
              ...(level ? [level.index, level.index + level[0].length] : []),
              ...(hasMatch ? [hitStart, hitEnd] : []),
            ]),
          ].sort((a, b) => a - b);
          return (
            <span className="live-log-line" key={index}>
              <span className="live-log-line-number" aria-hidden="true">
                {index + 1}
              </span>
              <span className="live-log-line-text">
                {boundaries.slice(0, -1).map((position, part) => {
                  const end = boundaries[part + 1];
                  const value = line.slice(position, end);
                  if (hasMatch && position >= hitStart && end <= hitEnd) {
                    return (
                      <mark ref={active} key={position}>
                        {value}
                      </mark>
                    );
                  }
                  const isLevel =
                    level && position >= level.index && end <= level.index + level[0].length;
                  return (
                    <span
                      key={position}
                      className={
                        isLevel
                          ? `live-log-level live-log-level--${level[0].toLowerCase()}`
                          : undefined
                      }
                    >
                      {value}
                    </span>
                  );
                })}
                {index < lines.length - 1 ? '\n' : null}
              </span>
            </span>
          );
        })}
      </code>
    </pre>
  );
}

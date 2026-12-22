export function appendLogText(previous: string, next: string, reset: boolean) {
  const text = (reset ? next : previous + next).slice(-131072);
  const lines = text.split('\n');
  return lines.length > 2000 ? lines.slice(-2000).join('\n') : text;
}

export type LogBuffer = {
  text: string;
  start: number;
  batches: { start: number; time: number }[];
};
export const emptyBuffer: LogBuffer = { text: '', start: 0, batches: [] };

// 잘린 앞부분과 관계없이 같은 원문 위치를 행 식별자로 사용한다.
export function receiveLog(
  previous: LogBuffer,
  next: string,
  reset: boolean,
  time: number,
): LogBuffer {
  if (!next && !reset) return previous;
  const text = appendLogText(previous.text, next, reset);
  const offset = previous.start + previous.text.length;
  const start = offset + next.length - text.length;
  const batches = reset ? [] : previous.batches.slice();
  if (next) batches.push({ start: offset, time });
  while (batches.length > 1 && batches[1].start <= start) batches.shift();
  return { text, start, batches: batches.slice(-60) };
}

export type LogEntry = {
  id: number;
  number: number;
  raw: string;
  stamp: string;
  level: string;
  thread: string;
  logger: string;
  message: string;
  batch?: number;
};

const continuation =
  /^\s*(?:at\s+\S+\(|Caused by:|Suppressed:|\.\.\. \d+ more\b|(?:[\w$]+\.)+[\w$]*(?:Exception|Error)\b)/;
const severity = /\b(ERROR|FATAL|WARN|INFO|DEBUG|TRACE)\b/;
const timestamp =
  /(?:\d{4}[-/]\d{2}[-/]\d{2}[ T])?\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d\d:\d\d)?/;

export function parseLogs({ text, start, batches }: LogBuffer) {
  const entries: LogEntry[] = [];
  let index = -1;
  let id = start;
  for (const raw of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    while (index + 1 < batches.length && batches[index + 1].start <= id) index++;
    const previous = entries.at(-1);
    if (previous && continuation.test(raw)) {
      previous.raw += raw;
    } else {
      const line = raw.replace(/\r?\n$/, '');
      const level = severity.exec(line);
      const stamp = timestamp.exec(line)?.[0] ?? '';
      let after = level ? line.slice(level.index + level[0].length).trimStart() : '';
      if (level && line[level.index - 1] === '[') after = after.replace(/^\]\s*/, '');
      after = after.replace(/^\d+\s+---\s*/, '');
      const thread =
        /^\[([^\]]{1,160})\]\s*/.exec(after) ??
        /\[([^\]]{1,160})\]\s*$/.exec(line.slice(0, level?.index));
      const rest = after.replace(/^\[[^\]]{1,160}\]\s*/, '');
      const logger = /^([\w.$-]+)\s+(?:-|:)\s+/.exec(rest);
      const message = logger ? rest.slice(logger[0].length) : rest;
      entries.push({
        id,
        number: entries.length + 1,
        raw,
        stamp,
        level: level?.[0] ?? '',
        thread: thread?.[1] ?? '',
        logger: logger?.[1] ?? '',
        message: message || line,
        batch: batches[index]?.start,
      });
    }
    id += raw.length;
  }
  return entries;
}

export function findLogMatches(entries: LogEntry[], search: string) {
  const matches: { id: number; start: number; end: number }[] = [];
  if (!search) return matches;
  const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  for (const entry of entries) {
    for (const match of entry.raw.matchAll(pattern)) {
      matches.push({ id: entry.id, start: match.index, end: match.index + match[0].length });
    }
  }
  return matches;
}

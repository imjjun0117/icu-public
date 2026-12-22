import { expect, test } from 'vitest';
import { emptyBuffer, findLogMatches, parseLogs, receiveLog } from './logEntries';

test('표에서 공백으로 정렬한 로그 레벨의 괄호만 제거하고 원문은 유지한다', () => {
  const raw = '2026-12-22 09:22:36,834 [INFO ] (DcpInterceptor.java:20) - 값 [UTF-8]\n';
  const text = raw + '[WARN ] [main] app.Api - 값 ]\nINFO ] 본문\n[ERROR] 오류\n';
  const rows = parseLogs(receiveLog(emptyBuffer, text, false, 1));
  expect(rows).toMatchObject([
    { level: 'INFO', message: '(DcpInterceptor.java:20) - 값 [UTF-8]', raw },
    { level: 'WARN', thread: 'main', logger: 'app.Api', message: '값 ]' },
    { level: 'INFO', message: '] 본문' },
    { level: 'ERROR', message: '오류' },
  ]);
});

test('수신 경계에서 잘린 헤더와 예외를 원문 순서대로 합친다', () => {
  const first = '2026-12-21 14:29:55.253 ERR';
  const second =
    'OR [http-7] api.KiprisClient - 응답 지연\r\njava.net.SocketTimeoutException: Timeout\r\n    at api.Client.call(Client.java:42)\r\nCaused by: java.io.IOException\r\n';
  const initial = receiveLog(emptyBuffer, first, false, 1);
  const buffer = receiveLog(initial, second + 'INFO done\n', false, 2);
  const rows = parseLogs(buffer);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    id: 0,
    stamp: '2026-12-21 14:29:55.253',
    level: 'ERROR',
    thread: 'http-7',
    logger: 'api.KiprisClient',
    message: '응답 지연',
    raw: first + second,
    batch: 0,
  });
  expect(rows[1].batch).toBe(first.length);
  expect(findLogMatches(rows, '[HTTP-7]')[0].id).toBe(rows[0].id);
  expect(parseLogs(receiveLog(buffer, 'unknown <b>line</b>\n', true, 3))).toMatchObject([
    { raw: 'unknown <b>line</b>\n', level: '', message: 'unknown <b>line</b>' },
  ]);
});

test('앞부분이 잘리면 남은 행의 식별자를 유지하고 수신 이력은 60회로 한정한다', () => {
  let buffer = receiveLog(emptyBuffer, '0\n'.repeat(1998) + 'INFO keep\n', false, 1);
  const id = parseLogs(buffer).at(-1)?.id;
  for (let time = 2; time <= 68; time++) buffer = receiveLog(buffer, 'WARN next\n', false, time);
  expect(buffer.batches).toHaveLength(60);
  expect(parseLogs(buffer).find((row) => row.raw === 'INFO keep\n')?.id).toBe(id);
  expect(receiveLog(buffer, '', false, 69)).toBe(buffer);
  expect(receiveLog(buffer, '', true, 70).batches).toEqual([]);
});

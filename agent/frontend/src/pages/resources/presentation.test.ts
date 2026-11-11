import { expect, test } from 'vitest';
import { available, display, number, ratio, statistics } from './presentation';

test('미수집·유효하지 않은 값과 실제 0을 구분한다', () => {
  expect(display(null)).toBe('—');
  expect(display(0, 'ratio')).toBe('0%');
  expect(display(0, 'bytes')).toBe('0 B');
  expect(ratio(null, 100)).toBeNull();
  expect(ratio(0, 100)).toBe(0);
  expect(ratio(1, 0)).toBeNull();
  expect(number(Number.NaN)).toBeNull();
  expect(number(-1)).toBeNull();
  expect(available(null, 100)).toBeNull();
  expect(available(40, 100)).toBe(60);
});

test('통계는 유효 표본만 계산하고 최근 미수집 값을 이전 값으로 바꾸지 않는다', () => {
  expect(statistics([0.4, null, 0.8, null])).toEqual([null, 0.4, 0.8, 0.6000000000000001]);
  expect(statistics([])).toEqual([null, null, null, null]);
});

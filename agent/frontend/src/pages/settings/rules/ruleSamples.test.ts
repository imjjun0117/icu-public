import { expect, test } from 'vitest';
import { IncidentRule } from '../../../generated';
import { previewRule } from './ruleSamples';

const cpu = { metric: IncidentRule.metric.SYSTEM_CPU, percent: 90, minutes: 5, enabled: true };
const samples = Array.from({ length: 8 }, (_, i): [number, number] => [i * 60000, 90]);
test('경계값 포함, 지속 시간과 공백 확인', () => {
  expect(previewRule(samples, cpu, 60, 0, 420000).matches).toEqual([[0, 420000]]);
  expect(previewRule(samples, { ...cpu, minutes: 8 }, 60, 0, 420000).matches).toEqual([]);
  expect(
    previewRule(
      samples.filter((_, i) => i !== 4),
      cpu,
      60,
      0,
      420000,
    ).matches,
  ).toEqual([]);
  expect(previewRule(samples, { ...cpu, enabled: false }, 60, 0, 420000).matches).toEqual([]);
});
test('수집 중단은 마지막 수신부터 계산하며 최초 수신 전에는 판정하지 않는다', () => {
  const gap = { ...cpu, metric: IncidentRule.metric.COLLECTION, percent: null };
  expect(previewRule([], gap, 60, 0, 420000).matches).toEqual([]);
  expect(
    previewRule(
      [
        [0, 0],
        [120000, 0],
      ],
      gap,
      60,
      0,
      420000,
    ).matches,
  ).toEqual([[120000, 420000]]);
});

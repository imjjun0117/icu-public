import { expect, test } from 'vitest';
import {
  available,
  display,
  number,
  ratio,
  resourcePresentation,
  statistics,
} from './presentation';
import type { MetricLatest } from '../../generated';

function memory(latest: MetricLatest) {
  return resourcePresentation(
    { latest, history: [], disks: [], disk_history: [], stale: false },
    undefined,
    undefined,
    '',
    '',
  ).definitions.memory;
}

test('Linux RAM과 SWAP 사용률을 별도 용량으로 표시한다', () => {
  const mb = 1024 ** 2;
  const result = memory({
    memory_basis: 'MEM_AVAILABLE',
    physical_memory_used_bytes: 20145 * mb,
    physical_memory_total_bytes: 31996 * mb,
    swap_used_bytes: 4189 * mb,
    swap_total_bytes: 4194 * mb,
    memory_basis_changed_at: '2026-12-23T01:57:00Z',
  });
  expect(result.metrics[0]).toEqual(['사용률', '63%', '호스트 · MemAvailable']);
  expect(result.metrics[2][0]).toBe('가용 메모리');
  expect(result.metrics[2][1]).toBe('11.57 GB');
  expect(Object.fromEntries(result.facts)['SWAP 사용률']).toBe('99.9%');
  expect(Object.fromEntries(result.facts)['RAM 기준 변경']).toContain('2026-12-23');
});

test('스왑 미수집과 비활성 상태를 구분하고 컨테이너의 잔여 한도를 표시한다', () => {
  expect(Object.fromEntries(memory({}).facts)['SWAP 사용률']).toBe('—');
  expect(memory({ memory_basis: 'MXBEAN' }).metrics[2][0]).toBe('여유 메모리');
  const limited = memory({ memory_basis: 'CGROUP_V2', swap_total_bytes: 0, swap_used_bytes: 0 });
  expect(limited.metrics[0][2]).toContain('cgroup v2');
  expect(limited.metrics[2][0]).toBe('한도까지 남은 용량');
  expect(Object.fromEntries(limited.facts)['SWAP 사용률']).toBe('미사용');
});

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

test('원본과 집계가 섞이면 표본 수로 평균을 계산하고 원본 최댓값을 유지한다', () => {
  expect(
    statistics(
      [0.5, 0.1],
      [
        { avg: 0.5, count: 3, sum: 1.5, min: 0, max: 0.9, max_at: '2026-10-01T00:01:00Z' },
        undefined,
      ],
    ),
  ).toEqual([0.1, 0, 0.9, 0.4]);
});

test('DB별 연결 상태를 구분하고 이전 Collector의 빈 값은 정상으로 표시하지 않는다', () => {
  const items = [
    { pool_id: 'main', name: '업무', connection_state: 'UP', active: 3 },
    { pool_id: 'history', name: '이력', connection_state: 'TIMEOUT', active: 2 },
    { pool_id: 'old', name: '기존', active: 1 },
  ];
  const result = resourcePresentation(
    undefined,
    { items, history: [] } as unknown as import('../../generated').DbPoolResponse,
    undefined,
    '',
    'history',
  );
  expect(result.definitions.db.rows.map((row) => row[1])).toEqual(['정상', '시간 초과', '—']);
  expect(result.definitions.db.facts).toContainEqual(['연결 상태', '시간 초과']);
});

test('디스크 사용량과 앱이 실제로 쓸 수 있는 공간은 따로 표시한다', () => {
  const disks = [
    { path_id: 'app', used_bytes: 250, total_bytes: 1000, available_bytes: 700 },
    { path_id: 'legacy', used_bytes: 300, total_bytes: 1000 },
    { path_id: 'quota', used_bytes: 250, total_bytes: 1000, available_bytes: 0 },
  ];
  const result = resourcePresentation(
    {
      disks,
      history: [],
      disk_history: [],
    } as unknown as import('../../generated').ResourceResponse,
    undefined,
    undefined,
    'app',
    '',
  );
  expect(result.definitions.disk.rows.map((r) => r[3])).toEqual(['700 B', '700 B', '0 B']);
  expect(result.definitions.disk.facts).toContainEqual(['최근 사용률', '25%']);
});

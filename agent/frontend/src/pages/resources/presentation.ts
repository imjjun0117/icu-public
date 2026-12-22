// 수집값을 표시용 지표로 변환하며 미수집을 0과 구분
import { formatBytes, formatCount, formatDuration, formatPercent } from '../../utils/format';
import type { ResourceResponse, DbPoolResponse, HistoryRollup, Instance } from '../../generated';

export const resourceTabs = {
  summary: '요약',
  cpu: 'CPU',
  memory: '메모리',
  jvm: 'JVM',
  disk: '디스크',
  db: 'DB',
} as const;
export type ResourceTab = keyof typeof resourceTabs;
export function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}
export function ratio(used: unknown, total: unknown) {
  const u = number(used),
    t = number(total);
  return u != null && t != null && t > 0 ? u / t : null;
}
export function display(value: unknown, unit: 'bytes' | 'ratio' | 'count' | 'duration' = 'count') {
  const n = number(value);
  if (n == null) {
    return '—';
  }
  return unit === 'bytes'
    ? formatBytes(n)
    : unit === 'ratio'
      ? formatPercent(n)
      : unit === 'duration'
        ? formatDuration(n)
        : formatCount(n);
}
export function available(used: unknown, total: unknown) {
  const u = number(used),
    t = number(total);
  return u == null || t == null ? null : Math.max(0, t - u);
}
export function time(value?: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    : '—';
}
export function statistics(
  values: (number | null)[],
  summaries: (HistoryRollup['stats'][string] | undefined)[] = [],
) {
  let count = 0,
    sum = 0,
    min = Infinity,
    max = -Infinity;
  values.forEach((value, index) => {
    const stats = summaries[index];
    if (value == null || stats?.count === 0) return;
    count += stats?.count ?? 1;
    sum += stats?.sum ?? value;
    min = Math.min(min, stats?.min ?? value);
    max = Math.max(max, stats?.max ?? value);
  });
  return [
    values.at(-1) ?? null,
    count ? min : null,
    count ? max : null,
    count ? sum / count : null,
  ];
}
export function resourcePresentation(
  data: ResourceResponse | undefined,
  pools: DbPoolResponse | undefined,
  instance: Instance | undefined,
  diskId: string,
  poolId: string,
) {
  const latest = data?.latest ?? {};
  const disk = data?.disks.find((d) => d.path_id === diskId) ?? data?.disks[0];
  const pool = pools?.items.find((p) => p.pool_id === poolId) ?? pools?.items[0];
  const history = [...(data?.history ?? [])]
    .sort((a, b) => Date.parse(a.sampled_at) - Date.parse(b.sampled_at))
    .map((p) => ({
      ...p,
      cpu: number(p.system_cpu_ratio),
      memory: p.rollup
        ? p.rollup.stats.memory_ratio.avg
        : ratio(p.physical_memory_used_bytes, p.physical_memory_total_bytes),
      jvm: p.rollup ? p.rollup.stats.heap_ratio.avg : ratio(p.heap_used_bytes, p.heap_max_bytes),
    }));
  const diskHistory = (data?.disk_history ?? [])
    .filter((p) => p.path_id === disk?.path_id)
    .map((p) => ({
      ...p,
      value: p.rollup ? p.rollup.stats.disk_ratio.avg : ratio(p.used_bytes, p.total_bytes),
    }));
  const summary = (key: string, values: (number | null)[]) =>
    statistics(
      values,
      history.map((p) => p.rollup?.stats[key]),
    );
  const poolHistory = (pools?.history ?? []).filter((p) => p.pool_id === pool?.pool_id);
  const metrics = {
    cpu: number(latest.system_cpu_ratio),
    memory: ratio(latest.physical_memory_used_bytes, latest.physical_memory_total_bytes),
    jvm: ratio(latest.heap_used_bytes, latest.heap_max_bytes),
    disk: ratio(disk?.used_bytes, disk?.total_bytes),
    db: number(pool?.active),
  };
  const bytePair = (u: unknown, t: unknown) => `${display(u, 'bytes')} / ${display(t, 'bytes')}`;
  const context: [string, string][] = [
    ['인스턴스', instance?.display_name ?? '—'],
    ['호스트', instance?.host_name ?? '—'],
    ['수집 상태', data?.stale ? '수집 지연' : latest.central_received_at ? '정상' : '미수집'],
    ['수집 주기', instance ? `${instance.poll_interval_seconds}초` : '—'],
    ['최근 수집', time(latest.central_received_at)],
  ];
  const definitions = {
    cpu: {
      title: 'CPU 사용률 추이',
      metrics: [
        ['시스템 CPU', display(metrics.cpu, 'ratio'), '전체 CPU 기준 사용률'],
        ['프로세스 CPU', display(latest.process_cpu_ratio, 'ratio'), '현재 Java 프로세스'],
        ['논리 프로세서', '—', '현재 수집 항목에 포함되지 않습니다'],
      ],
      facts: [
        ...context.slice(0, 2),
        ['운영체제', '—'],
        ['논리 프로세서', '—'],
        ['프로세스 CPU', display(latest.process_cpu_ratio, 'ratio')],
        context.at(-1)!,
      ],
      headers: ['지표', '최근', '최소', '최대', '평균'],
      rows: [
        [
          '시스템 CPU',
          ...summary(
            'system_cpu_ratio',
            history.map((p) => p.cpu),
          ).map((v) => display(v, 'ratio')),
        ],
        [
          '프로세스 CPU',
          ...summary(
            'process_cpu_ratio',
            history.map((p) => number(p.process_cpu_ratio)),
          ).map((v) => display(v, 'ratio')),
        ],
      ],
      tableTitle: '조회 구간 통계',
    },
    memory: {
      title: '물리 메모리 사용률 추이',
      metrics: [
        ['사용률', display(metrics.memory, 'ratio'), '물리 메모리 기준'],
        [
          '사용 중',
          display(latest.physical_memory_used_bytes, 'bytes'),
          `전체 ${display(latest.physical_memory_total_bytes, 'bytes')}`,
        ],
        [
          '가용 메모리',
          display(
            available(latest.physical_memory_used_bytes, latest.physical_memory_total_bytes),
            'bytes',
          ),
          '전체 − 사용 중',
        ],
      ],
      facts: [
        ['전체 메모리', display(latest.physical_memory_total_bytes, 'bytes')],
        ['사용 중', display(latest.physical_memory_used_bytes, 'bytes')],
        [
          '가용 메모리',
          display(
            available(latest.physical_memory_used_bytes, latest.physical_memory_total_bytes),
            'bytes',
          ),
        ],
        ['최근 사용률', display(metrics.memory, 'ratio')],
        ...context.slice(-2),
      ],
      headers: ['구분', '최근', '최소', '최대', '평균'],
      rows: [
        [
          '물리 메모리 사용률',
          ...summary(
            'memory_ratio',
            history.map((p) => p.memory),
          ).map((v) => display(v, 'ratio')),
        ],
        [
          '사용 중 메모리',
          ...summary(
            'physical_memory_used_bytes',
            history.map((p) => number(p.physical_memory_used_bytes)),
          ).map((v) => display(v, 'bytes')),
        ],
      ],
      tableTitle: '조회 구간 통계',
    },
    jvm: {
      title: 'JVM Heap 사용률 추이',
      metrics: [
        [
          'Heap 사용률',
          display(metrics.jvm, 'ratio'),
          bytePair(latest.heap_used_bytes, latest.heap_max_bytes),
        ],
        ['Non-Heap', display(latest.non_heap_used_bytes, 'bytes'), '현재 사용량'],
        [
          '실행 스레드',
          display(latest.thread_live_count),
          `최대 ${display(latest.thread_peak_count)}`,
        ],
      ],
      facts: [
        ['Java 버전', latest.java_version ?? '—'],
        ['PID', display(latest.pid)],
        ['가동시간', display(latest.uptime_ms, 'duration')],
        ['GC 누적 횟수', display(latest.gc_count)],
        ['GC 누적 시간', latest.gc_time_ms == null ? '—' : `${display(latest.gc_time_ms)} ms`],
        context.at(-1)!,
      ],
      headers: ['영역', '사용 중', '최대', '상태'],
      rows: [
        [
          'Heap',
          display(latest.heap_used_bytes, 'bytes'),
          display(latest.heap_max_bytes, 'bytes'),
          latest.heap_used_bytes == null ? '미수집' : '수집됨',
        ],
        [
          'Non-Heap',
          display(latest.non_heap_used_bytes, 'bytes'),
          '—',
          latest.non_heap_used_bytes == null ? '미수집' : '수집됨',
        ],
      ],
      tableTitle: 'JVM 메모리 영역',
    },
    disk: {
      title: '디스크 사용률 추이',
      metrics: [
        ['선택 경로', disk?.path_display ?? '—', '경로별로 사용량을 확인합니다'],
        ['사용률', display(metrics.disk, 'ratio'), bytePair(disk?.used_bytes, disk?.total_bytes)],
        [
          '가용 용량',
          display(available(disk?.used_bytes, disk?.total_bytes), 'bytes'),
          '선택한 볼륨 기준',
        ],
      ],
      facts: [
        ['선택 경로', disk?.path_display ?? '—'],
        ['전체 용량', display(disk?.total_bytes, 'bytes')],
        ['사용 중', display(disk?.used_bytes, 'bytes')],
        ['가용 용량', display(available(disk?.used_bytes, disk?.total_bytes), 'bytes')],
        ['최근 사용률', display(metrics.disk, 'ratio')],
        context.at(-1)!,
      ],
      headers: ['경로', '사용 중', '전체', '가용', '사용률'],
      rows: (data?.disks ?? []).map((d) => [
        d.path_display,
        display(d.used_bytes, 'bytes'),
        display(d.total_bytes, 'bytes'),
        display(available(d.used_bytes, d.total_bytes), 'bytes'),
        display(ratio(d.used_bytes, d.total_bytes), 'ratio'),
      ]),
      tableTitle: '경로별 사용량',
    },
    db: {
      title: 'DB Connection 추이',
      metrics: [
        [
          '사용 중 / 최대',
          `${display(pool?.active)} / ${display(pool?.max_size)}`,
          '선택한 연결 풀 기준',
        ],
        ['유휴 연결', display(pool?.idle), '반환되어 대기 중인 연결'],
        ['연결 대기', display(pool?.waiters), '연결을 기다리는 요청'],
      ],
      facts: [
        ['선택한 풀', pool?.name ?? '—'],
        ['최대 연결', display(pool?.max_size)],
        ['사용 중', display(pool?.active)],
        ['유휴 연결', display(pool?.idle)],
        ['연결 대기', display(pool?.waiters)],
        ['최대 대기', pool?.max_wait_ms == null ? '—' : `${display(pool.max_wait_ms)} ms`],
      ],
      headers: ['연결 풀', '사용 중', '유휴', '최대', '연결 대기'],
      rows: (pools?.items ?? []).map((p) => [
        p.name,
        display(p.active),
        display(p.idle),
        display(p.max_size),
        display(p.waiters),
      ]),
      tableTitle: '연결 풀별 현재 상태',
    },
  };
  return { latest, disk, pool, history, diskHistory, poolHistory, metrics, definitions, context };
}

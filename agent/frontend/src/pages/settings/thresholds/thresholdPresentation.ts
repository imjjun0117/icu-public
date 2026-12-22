// 장애 규칙과 인스턴스 임계치에서 공유하는 항목·단위 표시
import type { InstanceThresholdMetricKey as MetricKey } from '../../../generated';

export const descriptions: Record<
  MetricKey,
  { name: string; unit: string; factor: number; help: string }
> = {
  CERTIFICATE_DAYS: {
    name: 'SSL 인증서 만료',
    unit: '일',
    factor: 1,
    help: '남은 일수가 기준 이하이면 경고·위험으로 표시',
  },
  SYSTEM_CPU: { name: 'CPU 사용률', unit: '%', factor: 100, help: '서버 전체 CPU 사용률' },
  PHYSICAL_MEMORY: {
    name: 'RAM 사용률',
    unit: '%',
    factor: 100,
    help: '서버 전체 RAM에서 사용 중인 비율',
  },
  JVM_HEAP: {
    name: 'JVM Heap 사용률',
    unit: '%',
    factor: 100,
    help: 'JVM 최대 Heap에서 사용 중인 비율',
  },
  DISK: { name: '디스크 사용률', unit: '%', factor: 100, help: '등록된 디스크에 각각 적용' },
  DB_POOL: {
    name: 'DB Pool 사용률',
    unit: '%',
    factor: 100,
    help: '최대 연결 수에서 사용 중인 비율',
  },
  API_LATENCY_MS: {
    name: 'API 응답시간',
    unit: '초',
    factor: 0.001,
    help: '응답시간이 기준 이상이면 경고·위험으로 표시',
  },
};

export type ThresholdDraft = {
  originalKey?: MetricKey;
  certificateTargetId?: number | null;
  metricKey: MetricKey | '';
  warning: string;
  critical: string;
  emails: string;
};
export function displayed(value: number, key: MetricKey) {
  return Number((value * descriptions[key].factor).toFixed(6));
}

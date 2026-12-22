import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getResources, getDbPools } from '../../../api';
import { Select } from '../../../components/ui';
import MetricChart from '../../../components/charts/MetricChart';
import type { IncidentRule } from '../../../generated';
import { previewRule, ruleSamples } from './ruleSamples';

const time = (at: number) =>
  new Date(at).toLocaleTimeString('ko-KR', { hour12: false, hour: '2-digit', minute: '2-digit' });
export default function RulePreview({
  project,
  instance,
  rule,
  title,
  gapSeconds,
}: {
  project: string;
  instance: string;
  rule: IncidentRule;
  title: string;
  gapSeconds: number;
}) {
  const [hours, setHours] = useState(1);
  const [target, setTarget] = useState('');
  const pool = rule.metric === 'DB_POOL';
  const missing = rule.metric === 'COLLECTION';
  const period = hours === 1 && !missing ? '1h' : '24h';
  const resources = useQuery({
    queryKey: ['resources', project, instance, period],
    queryFn: () => getResources(project, instance, period),
    enabled: !pool,
    refetchInterval: 30000,
    retry: false,
  });
  const pools = useQuery({
    queryKey: ['pools', project, instance, period],
    queryFn: () => getDbPools(project, instance, period),
    enabled: pool,
    refetchInterval: 30000,
    retry: false,
  });
  const query = pool ? pools : resources;
  const subjects = pool
    ? (pools.data?.items ?? []).map((p) => ({ value: p.pool_id, label: p.name }))
    : rule.metric === 'DISK'
      ? (resources.data?.disks ?? []).map((d) => ({ value: d.path_id, label: d.path_display }))
      : [];
  const subject = subjects.find((s) => s.value === target)?.value ?? subjects[0]?.value ?? '';
  const now = query.dataUpdatedAt;
  const from = now - hours * 3600000;
  const samples = ruleSamples(rule.metric, resources.data, pools.data, subject);
  if (missing && !samples.length && resources.data?.latest?.central_received_at) {
    samples.push([Date.parse(resources.data.latest.central_received_at), 0]);
  }
  const data = previewRule(samples, rule, gapSeconds, from, now);
  const unit = missing ? '분' : '%';
  const fmt = (value?: number | null) => (value == null ? '—' : Number(value.toFixed(1)) + unit);
  const empty = query.isPending
    ? '불러오는 중…'
    : query.isError
      ? '수집 이력을 불러오지 못했습니다.'
      : data.maximum == null
        ? '수집 이력이 없습니다.'
        : '';
  return (
    <section className="ir-preview">
      <div className="ir-heading">
        <h2>{missing ? '수집 중단' : title + ' 사용률'}</h2>
        {subjects.length > 0 && (
          <Select
            size="small"
            aria-label="미리보기 대상"
            value={subject}
            options={subjects}
            onChange={setTarget}
          />
        )}
        <Select
          aria-label="조회 기간"
          variant="borderless"
          size="small"
          value={hours}
          onChange={setHours}
          options={[1, 6, 24].map((value) => ({ value, label: '최근 ' + value + '시간' }))}
        />
      </div>
      <dl>
        {(
          [
            ['현재', data.current],
            ['평균', data.average],
            ['최대', data.maximum],
          ] as const
        ).map(([key, v]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{fmt(v)}</dd>
          </div>
        ))}
      </dl>
      <div className="ir-caption">
        {missing ? '미수신 시간 (분)' : '사용률 (%)'}
        {data.limit != null && <span>기준 {fmt(data.limit)}</span>}
      </div>
      {empty ? (
        <div className="ir-plot">{empty}</div>
      ) : (
        <MetricChart
          className="ir-plot"
          title={title + ' 추이'}
          points={data.points}
          xKey="0"
          yKey="1"
          unit={unit}
          capacity={missing ? data.limit : 100}
          reference={{ from, to: now, limit: data.limit, intervals: data.matches }}
        />
      )}
      <div className="ir-result">
        <span>조건 충족 구간</span>
        <strong>
          {!rule.enabled
            ? '사용 안 함'
            : data.limit == null
              ? '기준 확인 필요'
              : empty
                ? '—'
                : data.matches.map(([a, b]) => time(a) + ' – ' + time(b)).join(' / ') ||
                  '해당 구간 없음'}
        </strong>
      </div>
    </section>
  );
}

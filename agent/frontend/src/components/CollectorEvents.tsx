import { Button, Form, Input, Select } from './ui';
// 중앙에 저장된 요청 요약과 조회한 로그 기록 표시
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DefaultService } from '../generated';
import { Card, Space } from 'antd';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Empty, Failure, Loading } from './QueryState';

type CollectorEvent = Awaited<
  ReturnType<typeof DefaultService.getCollectorEvents>
>['items'][number];
const columns: ProColumns<CollectorEvent>[] = [
  { title: '시각', render: (_, item) => new Date(item.payload.started_at ?? 0).toLocaleString() },
  { title: '요청', render: (_, item) => `${item.payload.method} ${item.payload.path}` },
  { title: '처리 시간', render: (_, item) => `${item.payload.duration_ms} ms` },
  { title: 'HTTP 결과', render: (_, item) => item.payload.status },
];

export default function CollectorEvents({
  projectId,
  instanceId,
  kind = 'XLOG',
}: {
  projectId: string;
  instanceId: string;
  kind?: 'XLOG' | 'LOG';
}) {
  const [beforeId, setBeforeId] = useState(0);
  const query = useQuery({
    queryKey: ['collector-events', projectId, instanceId, kind, beforeId],
    queryFn: () => DefaultService.getCollectorEvents({ projectId, instanceId, kind, beforeId }),
    refetchInterval: beforeId === 0 ? 5000 : false,
    retry: false,
  });
  if (query.isPending) {
    return <Loading />;
  }
  if (!query.data) {
    return <Failure />;
  }
  const items = query.data.items;
  if (kind === 'LOG') {
    return <StoredLogEvents items={items} beforeId={beforeId} setBeforeId={setBeforeId} />;
  }
  const maxDuration = Math.max(1, ...items.map((item) => item.payload.duration_ms ?? 0));
  const start = Math.min(...items.map((item) => item.payload.started_at ?? 0));
  const end = Math.max(...items.map((item) => item.payload.started_at ?? 0));
  return (
    <section className="collector-events">
      {kind === 'XLOG' && (
        <>
          <p>웹 요청의 시작 시각·처리 시간·HTTP 결과입니다. SQL 추적은 포함하지 않습니다.</p>
          {items.length > 0 && (
            <svg
              className="xlog-chart"
              viewBox="0 0 1000 240"
              role="img"
              aria-label="XLog 요청 처리 시간 분포"
            >
              <text x="5" y="18">
                {maxDuration} ms
              </text>
              <line x1="70" x2="985" y1="210" y2="210" stroke="currentColor" opacity="0.3" />
              {items.map((item) => (
                <circle
                  key={item.id}
                  cx={
                    75 +
                    (((item.payload.started_at ?? start) - start) / Math.max(1, end - start)) * 900
                  }
                  cy={205 - ((item.payload.duration_ms ?? 0) / maxDuration) * 175}
                  r="4"
                  fill={(item.payload.status ?? 200) >= 400 ? '#ef6262' : '#a78bfa'}
                >
                  <title>
                    {item.payload.method} {item.payload.path}: {item.payload.duration_ms} ms ·{' '}
                    {item.payload.status}
                  </title>
                </circle>
              ))}
              <text x="75" y="235">
                {new Date(start).toLocaleTimeString()}
              </text>
              <text x="890" y="235">
                {new Date(end).toLocaleTimeString()}
              </text>
            </svg>
          )}
        </>
      )}
      {items.length === 0 ? (
        <Empty />
      ) : kind === 'XLOG' ? (
        <ProTable<CollectorEvent>
          aria-label="XLog 요청 목록"
          rowKey="id"
          columns={columns}
          dataSource={items}
          search={false}
          options={false}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      ) : (
        items.map((item) => (
          <article key={item.id}>
            <time>{new Date(item.received_at).toLocaleString()}</time>
            <pre className="log-output">{item.payload.text}</pre>
          </article>
        ))
      )}
      <Space wrap>
        <Button onClick={() => setBeforeId(0)}>최신 기록</Button>
        <Button disabled={items.length < 100} onClick={() => setBeforeId(items.at(-1)?.id ?? 0)}>
          이전 기록
        </Button>
      </Space>
    </section>
  );
}

// 수집 원문에서 확인되는 수준·소스를 표시하고 선택 이벤트의 원문 유지
function StoredLogEvents({
  items,
  beforeId,
  setBeforeId,
}: {
  items: CollectorEvent[];
  beforeId: number;
  setBeforeId: (value: number) => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [period, setPeriod] = useState('all');
  const [selected, setSelected] = useState<number>();
  const visible = items.filter(
    (item) =>
      (item.payload.text ?? '').toLowerCase().includes(keyword.toLowerCase()) &&
      (period === 'all' ||
        new Date(item.received_at).getTime() >= Date.now() - Number(period) * 60_000),
  );
  const current = visible.find((item) => item.id === selected) ?? visible[0];
  return (
    <div className="stored-log-events">
      <Card size="small" className="monitor-filter-card monitor-compact-filter">
        <Form className="query-filters">
          <Form.Item label="종류">
            <Select
              id="stored-log-kind-filter"
              aria-label="저장 로그 종류"
              value="LOG"
              options={[{ value: 'LOG', label: 'LOG' }]}
            />
          </Form.Item>
          <Form.Item label="기간">
            <Select
              id="stored-log-period-filter"
              aria-label="저장 로그 기간"
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'all', label: '전체 기간' },
                { value: '60', label: '최근 1시간' },
                { value: '1440', label: '최근 24시간' },
              ]}
            />
          </Form.Item>
          <Form.Item label="키워드">
            <Input
              aria-label="저장 로그 검색"
              placeholder="검색"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </Form.Item>
        </Form>
      </Card>
      <Card size="small" title="저장된 로그 이벤트" className="monitor-list-card">
        <ProTable<CollectorEvent>
          aria-label="저장된 로그 이벤트"
          rowKey="id"
          cardProps={false}
          columns={[
            {
              title: '시각',
              render: (_, item) => (
                <Button type="link" onClick={() => setSelected(item.id)}>
                  {new Date(item.received_at).toLocaleString('ko-KR')}
                </Button>
              ),
            },
            { title: '종류', render: () => 'LOG' },
            {
              title: '수준',
              render: (_, item) =>
                (item.payload.text ?? '').match(/\b(ERROR|WARN|INFO|DEBUG|TRACE|FATAL)\b/)?.[1] ??
                '미수집',
            },
            {
              title: '소스',
              render: (_, item) => (item.payload.text ?? '').match(/\[([^\]]+)\]/)?.[1] ?? '미수집',
            },
            {
              title: '요약',
              render: (_, item) => (item.payload.text ?? '').split('\n')[0].slice(0, 160),
            },
          ]}
          dataSource={visible}
          search={false}
          options={false}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      </Card>
      <Card size="small" title="선택한 이벤트 · 원문" className="monitor-list-card">
        <pre className="stored-log-raw" tabIndex={0} aria-label="저장된 로그 원문">
          {current?.payload.text ?? '표시할 로그가 없습니다.'}
        </pre>
      </Card>
      <Space wrap>
        <span>
          조회 페이지의 {visible.length}건{beforeId > 0 ? ' · 이전 기록' : ''}
        </span>
        <Button onClick={() => setBeforeId(0)}>최신 기록</Button>
        <Button disabled={items.length < 100} onClick={() => setBeforeId(items.at(-1)?.id ?? 0)}>
          이전 기록
        </Button>
      </Space>
    </div>
  );
}

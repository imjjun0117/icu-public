import { Form, Input, Select } from '../components/ui';
// 프로젝트의 인스턴스 목록 조회 화면
import { Card } from 'antd';
import { useState } from 'react';
import SummaryCards from '../components/SummaryCards';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getInstances } from '../api';
import type { Instance } from '../generated';
import { Empty, Failure, Loading, RefreshFailure } from '../components/QueryState';
import PageBackLink from '../components/PageBackLink';
import StatusLabel from '../components/StatusLabel';

function ratio(value?: number | null) {
  return value == null ? '미지원' : `${Math.round(value * 100)}%`;
}

export default function InstancesPage() {
  const { projectId = '' } = useParams();
  const [search, setSearch] = useState('');
  const [host, setHost] = useState('');
  const [status, setStatus] = useState('');
  const query = useQuery({
    queryKey: ['instances', projectId],
    queryFn: () => getInstances(projectId),
    refetchInterval: 15_000,
    enabled: Boolean(projectId),
  });
  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError && !query.data) {
    return <Failure />;
  }
  const instances = query.data?.items ?? [];
  const visible = instances.filter(
    (item) =>
      `${item.display_name} ${item.instance_id}`.toLowerCase().includes(search.toLowerCase()) &&
      (!host || item.host_name === host) &&
      (!status || item.status === status),
  );
  const checkCounts = instances
    .map((item) => item.internal_checks?.match(/(\d+)\/(\d+)/))
    .filter(Boolean);
  const columns: ProColumns<Instance>[] = [
    {
      title: '인스턴스',
      render: (_, instance) => (
        <Link to={`/projects/${projectId}/instances/${instance.instance_id}`}>
          {instance.display_name} / {instance.instance_id}
        </Link>
      ),
    },
    { title: '호스트', render: (_, instance) => instance.host_name || '미지원' },
    { title: '시스템 CPU', render: (_, instance) => ratio(instance.system_cpu_ratio) },
    { title: 'JVM Heap', render: (_, instance) => ratio(instance.heap_ratio) },
    { title: 'DB Pool Active/Max', render: (_, instance) => instance.db_pool || '미지원' },
    { title: '내부 점검', render: (_, instance) => instance.internal_checks || '0/0' },
    {
      title: '최근 수집',
      render: (_, instance) =>
        instance.last_seen_at ? new Date(instance.last_seen_at).toLocaleString() : '미수집',
    },
    { title: '상태', render: (_, instance) => <StatusLabel status={instance.status} /> },
    {
      title: '설정',
      render: (_, instance) => (
        <Link to={`/projects/${projectId}/instances/${instance.instance_id}?tab=thresholds`}>
          임계치 관리
        </Link>
      ),
    },
  ];
  return (
    <>
      <Card size="small" title="필터" className="monitor-filter-card monitor-compact-filter">
        <Form className="query-filters" aria-label="인스턴스 목록 필터">
          <Input
            aria-label="인스턴스 검색"
            placeholder="인스턴스 검색"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            id="instance-host-filter"
            aria-label="호스트 필터"
            value={host}
            onChange={setHost}
            options={[
              { value: '', label: '호스트 전체' },
              ...[
                ...new Set(
                  instances
                    .map((item) => item.host_name)
                    .filter((value): value is string => Boolean(value)),
                ),
              ].map((value) => ({ value, label: value })),
            ]}
          />
          <Select
            id="instance-status-filter"
            aria-label="인스턴스 상태"
            value={status}
            onChange={setStatus}
            options={[
              { value: '', label: '상태 전체' },
              { value: 'UP', label: '정상' },
              { value: 'WARN', label: '주의' },
              { value: 'DOWN', label: '장애' },
              { value: 'UNKNOWN', label: '미수집' },
            ]}
          />
        </Form>
      </Card>
      <SummaryCards
        label="인스턴스 요약"
        items={[
          { label: '등록 인스턴스', value: instances.length, note: projectId },
          {
            label: '정상 인스턴스',
            value: instances.filter((i) => i.status === 'UP').length,
            note: '현재 상태 기준',
            tone: 'success',
          },
          {
            label: '확인 필요',
            value: instances.filter((i) => i.status !== 'UP').length,
            note: '조치 필요',
            tone: 'error',
          },
          {
            label: '내부 점검',
            value: checkCounts.length
              ? `${checkCounts.reduce((n, m) => n + Number(m![1]), 0)}/${checkCounts.reduce((n, m) => n + Number(m![2]), 0)}`
              : '미수집',
            note: '정상 / 전체',
            tone: 'brand',
          },
        ]}
      />
      <PageBackLink to="/projects?project=">프로젝트 목록으로</PageBackLink>
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      <Card
        size="small"
        title="인스턴스 목록"
        className="monitor-list-card"
        extra={`${visible.length}건 · 15초마다 갱신`}
      >
        {instances.length === 0 ? (
          <Empty>
            등록된 인스턴스가 없습니다. <Link to="/settings/instances">인스턴스 등록 →</Link>
          </Empty>
        ) : (
          <ProTable<Instance>
            aria-label="인스턴스 목록"
            rowKey="instance_id"
            columns={columns}
            dataSource={visible}
            cardProps={false}
            search={false}
            options={false}
            pagination={false}
            scroll={{ x: 'max-content' }}
          />
        )}
      </Card>
    </>
  );
}

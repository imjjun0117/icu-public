import { Form, Input, Select } from '../components/ui';
// 프로젝트 목록에서 검색·상태·정렬 후 인스턴스 상세로 이동
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Card } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getProjects } from '../api';
import type { Project } from '../generated';
import { Empty, Failure, Loading, RefreshFailure } from '../components/QueryState';
import StatusLabel from '../components/StatusLabel';
import SummaryCards from '../components/SummaryCards';

const columns: ProColumns<Project>[] = [
  {
    title: '프로젝트명',
    dataIndex: 'display_name',
    render: (_, item) => <Link to={`/projects/${item.project_id}`}>{item.display_name}</Link>,
  },
  { title: '프로젝트 ID', dataIndex: 'project_id' },
  {
    title: '정상 인스턴스',
    render: (_, item) => `${item.up_instances ?? 0}/${item.total_instances ?? 0}`,
  },
  { title: '상태', render: (_, item) => <StatusLabel status={item.status} /> },
  {
    title: '최근 수집',
    render: (_, item) =>
      item.last_seen_at ? new Date(item.last_seen_at).toLocaleString('ko-KR') : '미수집',
  },
];
export default function ProjectsPage() {
  const query = useQuery({ queryKey: ['projects'], queryFn: getProjects, refetchInterval: 15_000 });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('recent');
  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError && !query.data) {
    return <Failure />;
  }
  const projects = query.data?.items ?? [];
  const visible = projects
    .filter(
      (item) =>
        `${item.display_name} ${item.project_id}`.toLowerCase().includes(search.toLowerCase()) &&
        (!status || item.status === status),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.display_name.localeCompare(b.display_name, 'ko')
        : sort === 'status'
          ? ['DOWN', 'WARN', 'UNKNOWN', 'UP'].indexOf(a.status) -
            ['DOWN', 'WARN', 'UNKNOWN', 'UP'].indexOf(b.status)
          : (b.last_seen_at ?? '').localeCompare(a.last_seen_at ?? ''),
    );
  const latest = projects
    .map((item) => item.last_seen_at)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  return (
    <>
      <Card size="small" title="필터" className="monitor-filter-card monitor-compact-filter">
        <Form className="query-filters" aria-label="프로젝트 목록 필터">
          <Input
            aria-label="프로젝트명 검색"
            placeholder="프로젝트명 검색"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            id="project-status-filter"
            aria-label="프로젝트 상태"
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
          <Select
            id="project-sort-filter"
            aria-label="프로젝트 정렬"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'recent', label: '최근 수집' },
              { value: 'name', label: '이름순' },
              { value: 'status', label: '장애·경고 우선' },
            ]}
          />
        </Form>
      </Card>
      <SummaryCards
        label="프로젝트 요약"
        items={[
          {
            label: '전체 프로젝트',
            value: query.data?.total ?? projects.length,
            note: '등록된 프로젝트',
          },
          {
            label: '정상 인스턴스',
            value: `${projects.reduce((n, p) => n + (p.up_instances ?? 0), 0)}/${projects.reduce((n, p) => n + (p.total_instances ?? 0), 0)}`,
            note: '표시된 프로젝트 기준',
            tone: 'success',
          },
          {
            label: '점검 필요',
            value: projects.filter((p) => p.status !== 'UP').length,
            note: '지연·실패 프로젝트',
            tone: 'error',
          },
          {
            label: '마지막 수집',
            value: latest
              ? new Date(latest).toLocaleTimeString('ko-KR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })
              : '미수집',
            note: '15초 주기',
            tone: 'brand',
          },
        ]}
      />
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      <Card
        size="small"
        title="프로젝트별 자원 현황"
        className="monitor-list-card"
        extra={`${visible.length}건 · 15초마다 갱신`}
      >
        {projects.length === 0 ? (
          <Empty>
            등록된 프로젝트가 없습니다. <Link to="/settings/projects">프로젝트 등록 →</Link>
          </Empty>
        ) : (
          <ProTable<Project>
            aria-label="프로젝트 목록"
            rowKey="project_id"
            columns={columns}
            dataSource={visible}
            cardProps={false}
            search={false}
            options={false}
            pagination={{ pageSize: 20, hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }}
          />
        )}
      </Card>
    </>
  );
}

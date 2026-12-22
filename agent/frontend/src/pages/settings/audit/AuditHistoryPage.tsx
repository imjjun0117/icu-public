import { TabButton, Surface, Button, Input, PageNavigation, Select } from '../../../components/ui';
// 사용자 접근 및 설정 변경 이력 조회 화면
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, useRef, useCallback } from 'react';
import { DashboardFrame } from '../../../components/DashboardFrame';
import { Grid } from 'antd';
import './audit.css';
import { ArrowUpOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons';
import type { AuditEntry } from '../../../generated';
import { getAudit, getProjects } from '../../../api';
import { Failure, Loading, RefreshFailure } from '../../../components/QueryState';
import { actions, entities, fields, outcomes, valueText } from './auditPresentation';
import { useSearchParams } from 'react-router-dom';
import { formatDateTime } from '../../../utils/format';

const kinds = { changes: '설정 변경', logs: '로그 조회', requests: '요청 처리', all: '전체' };
type Kind = keyof typeof kinds;

function describe(entry: AuditEntry) {
  const before = entry.before_values ?? {};
  const after = entry.after_values ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  const values = entry.after_values ?? before;
  const target =
    values.display_name ||
    values.hostname ||
    values.name ||
    values.username ||
    values.host ||
    entry.target_id;
  const action =
    entry.entity_type === 'REQUEST'
      ? entry.action + ' 요청'
      : (entities[entry.entity_type] ?? entry.entity_type) +
        ' ' +
        (actions[entry.action] ?? entry.action);
  const summary =
    keys.length === 1
      ? (fields[keys[0]] ?? keys[0]) +
        '  ' +
        valueText(before[keys[0]]) +
        ' → ' +
        valueText(after[keys[0]])
      : keys.map((key) => fields[key] ?? key).join(' · ');
  return { target, action, summary, keys, before, after };
}

function AuditRow({
  entry,
  project,
  open,
  columns,
  toggle,
}: {
  entry: AuditEntry;
  project: string;
  open: boolean;
  columns: number;
  toggle: () => void;
}) {
  const { target, action, summary, keys, before, after } = describe(entry);
  const time = formatDateTime(entry.occurred_at);
  const fullTime = time + ':' + String(new Date(entry.occurred_at).getSeconds()).padStart(2, '0');
  return (
    <>
      <tr className="audit-row" data-open={open} onClick={toggle}>
        <td>
          <time dateTime={entry.occurred_at} title={fullTime}>
            {time.slice(5).replace('-', '.')}
          </time>
        </td>
        <td title={entry.actor}>{entry.actor}</td>
        <td title={project}>{project}</td>
        <td title={target}>{target || '—'}</td>
        <td>
          <button
            type="button"
            aria-expanded={open}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
          >
            {action}
          </button>
          <small>{target || project}</small>
        </td>
        <td title={summary}>{summary || '—'}</td>
        <td>
          <span className="audit-outcome" data-result={entry.outcome}>
            {outcomes[entry.outcome] ?? entry.outcome}
          </span>
        </td>
        <td>
          <RightOutlined rotate={open ? 90 : 0} aria-hidden />
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={columns} className="audit-detail">
            <div>
              <dl>
                <dt>시각</dt>
                <dd>{fullTime}</dd>
                <dt>작업자</dt>
                <dd>{entry.actor}</dd>
                <dt>프로젝트</dt>
                <dd>{project}</dd>
                <dt>대상</dt>
                <dd>{entry.target_id || target || '—'}</dd>
              </dl>
              {keys.length > 0 && (
                <table aria-label="변경 전후">
                  <thead>
                    <tr>
                      <th>항목</th>
                      <th>변경 전</th>
                      <th aria-label="변경 방향" />
                      <th>변경 후</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map((key) => (
                      <tr key={key}>
                        <th scope="row">{fields[key] ?? key}</th>
                        <td>{valueText(before[key])}</td>
                        <td>→</td>
                        <td>{valueText(after[key])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

const defaults = {
  project: '',
  kind: 'changes' as Kind,
  days: 7,
  outcome: '',
  q: '',
  ascending: false,
};
export default function AuditHistoryPage() {
  const { md, xl } = Grid.useBreakpoint();
  const [params] = useSearchParams();
  const project = params.get('project');
  const [filters, setFilters] = useState<typeof defaults>(
    project ? { ...defaults, project, kind: 'all', days: 0 } : defaults,
  );
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [opened, setOpened] = useState<number>();
  const scroll = useRef<HTMLDivElement>(null);
  const navigate = useCallback((next: number) => {
    setOpened(undefined);
    setPage(next);
    if (scroll.current) scroll.current.scrollTop = 0;
  }, []);
  const change = (patch: Partial<typeof defaults>) => {
    navigate(0);
    setFilters((current) => ({ ...current, ...patch }));
  };
  useEffect(() => {
    if (search.trim() === filters.q) return;
    const timer = window.setTimeout(() => {
      navigate(0);
      setFilters((current) => ({ ...current, q: search.trim() }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, filters.q, navigate]);
  const query = useQuery({
    queryKey: ['audit', page, size, filters],
    queryFn: () =>
      getAudit(page, filters.project, '', size, {
        kind: filters.kind,
        days: filters.days || undefined,
        q: filters.q || undefined,
        outcome: filters.outcome || undefined,
        ascending: filters.ascending,
      }),
    refetchInterval: opened === undefined ? 15_000 : false,
    refetchOnWindowFocus: opened === undefined,
  });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const names = new Map(projects.data?.items.map((item) => [item.project_id, item.display_name]));
  const { data } = query;
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  useEffect(() => {
    if (data && page >= pages) navigate(pages - 1);
  }, [data, page, pages, navigate]);

  return (
    <DashboardFrame className="audit-workspace" title="변경 이력" scope="none">
      <Surface className="audit-panel" bodyClassName="audit-body">
        <div className="audit-bar">
          <div role="group" aria-label="이력 유형" className="audit-tabs">
            {(Object.keys(kinds) as Kind[]).map((kind) => (
              <TabButton
                count={
                  data?.counts?.[kind]?.toLocaleString() ??
                  (data && kind === filters.kind ? total.toLocaleString() : '–')
                }
                key={kind}
                aria-pressed={kind === filters.kind}
                onClick={() => change({ kind })}
              >
                {kinds[kind]}
              </TabButton>
            ))}
          </div>
          <div className="audit-filters">
            <Select
              aria-label="프로젝트"
              value={filters.project}
              onChange={(project) => change({ project })}
              options={[
                { value: '', label: '전체 프로젝트' },
                ...Array.from(names, ([value, label]) => ({ value, label })),
              ]}
            />
            <Select
              aria-label="기간"
              value={filters.days}
              onChange={(days) => change({ days })}
              options={[
                { value: 1, label: '오늘' },
                { value: 7, label: '최근 7일' },
                { value: 30, label: '최근 30일' },
                { value: 0, label: '전체 기간' },
              ]}
            />
            <Select
              aria-label="결과"
              value={filters.outcome}
              onChange={(outcome) =>
                change({ outcome, ...(outcome && outcome !== 'SUCCESS' ? { kind: 'all' } : {}) })
              }
              options={[
                { value: '', label: '결과 전체' },
                ...Object.entries(outcomes).map(([value, label]) => ({ value, label })),
              ]}
            />
            <Input
              aria-label="작업자 또는 대상 검색"
              placeholder="작업자 · 대상 검색"
              prefix={<SearchOutlined />}
              allowClear
              maxLength={500}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button
              onClick={() => {
                setSearch('');
                change(defaults);
              }}
            >
              초기화
            </Button>
          </div>
        </div>
        {projects.isError && <Failure message="프로젝트 목록을 불러오지 못했습니다." />}
        <RefreshFailure
          visible={query.isRefetchError}
          updatedAt={query.dataUpdatedAt}
          retry={() => void query.refetch()}
        />
        <div className="audit-scroll" ref={scroll}>
          <table className="audit-list" aria-label="변경 이력">
            <thead>
              <tr>
                <th aria-sort={filters.ascending ? 'ascending' : 'descending'}>
                  <button type="button" onClick={() => change({ ascending: !filters.ascending })}>
                    시각 <ArrowUpOutlined rotate={filters.ascending ? 0 : 180} />
                  </button>
                </th>
                <th>작업자</th>
                <th>프로젝트</th>
                <th>대상</th>
                <th>작업</th>
                <th>변경 내용</th>
                <th>결과</th>
                <th aria-label="상세" />
              </tr>
            </thead>
            <tbody>
              {data?.items.map((entry) => (
                <AuditRow
                  columns={xl ? 8 : md ? 7 : 3}
                  key={entry.audit_id}
                  entry={entry}
                  project={
                    entry.project_id ? (names.get(entry.project_id) ?? entry.project_id) : '—'
                  }
                  open={opened === entry.audit_id}
                  toggle={() => setOpened(opened === entry.audit_id ? undefined : entry.audit_id)}
                />
              ))}
            </tbody>
          </table>
          {query.isPending ? (
            <Loading />
          ) : query.isLoadingError ? (
            <Failure />
          ) : (
            !total && <p role="status">조건에 맞는 이력이 없습니다.</p>
          )}
        </div>
        <footer className="audit-footer">
          <span>
            {data && (
              <>
                총 <strong>{total.toLocaleString()}</strong>건{' '}
                {total > 0 && (
                  <>
                    {' '}
                    · {(page * size + 1).toLocaleString()}–
                    {(page * size + data.items.length).toLocaleString()}건
                  </>
                )}
              </>
            )}
          </span>
          <PageNavigation
            page={page + 1}
            pageCount={pages}
            onChange={(next) => navigate(next - 1)}
            label="변경 이력 페이지 이동"
            disabled={!data}
          />
          <div>
            <span className="audit-refresh">
              {opened === undefined ? '15초마다 갱신' : '자동 갱신 일시정지'}
            </span>
            <Select
              aria-label="페이지당 표시 개수"
              value={size}
              onChange={(value) => {
                setSize(value);
                navigate(0);
              }}
              options={[10, 20, 50].map((value) => ({ value, label: value + '개씩' }))}
            />
          </div>
        </footer>
      </Surface>
    </DashboardFrame>
  );
}

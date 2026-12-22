import { PageTitle, TextButton, Pagination } from '../../components/ui';

// 장애 관리대장의 요약·상태 필터·목록을 Figma 기준으로 배치
import { ReloadOutlined } from '@ant-design/icons';
import { Grid } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getIncidents } from '../../api';
import { Incident } from '../../generated';
import { useProjectScope } from '../../components/ProjectScope';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import Surface from '../../components/ui/Surface';
import { incidentDuration, incidentTime, incidentTitle, observationSummary } from './presentation';
import './incident-list.css';

const PAGE_SIZE = 50;
const listStates: Record<Incident['state'], string> = {
  OPEN: '진행 중',
  ACKNOWLEDGED: '확인됨',
  IN_PROGRESS: '조치 중',
  RECOVERED: '복구됨',
  MONITORING_STOPPED: '감시 중지',
};
const listKinds: Record<Incident['kind'], string> = {
  COLLECTION: '수집 상태',
  METRIC: '자원 지표',
  CHECK: 'API · 내부 점검',
  CERTIFICATE: '인증서',
};
const STATE_OPTIONS = [
  { value: 'ACTIVE', label: '현재 목록' },
  { value: 'ACKNOWLEDGED', label: '확인됨' },
  { value: 'IN_PROGRESS', label: '조치 중' },
  { value: 'RECOVERED', label: '복구됨' },
  { value: '', label: '전체 이력' },
];

export default function IncidentLedgerPage() {
  const { project } = useProjectScope();
  const screens = Grid.useBreakpoint();
  const compact = !screens.md;
  const [params, setParams] = useSearchParams();
  const requested = params.get('state') ?? 'ACTIVE';
  const state =
    requested === '' || requested === 'ACTIVE'
      ? requested
      : (Object.values(Incident.state).find((value) => value === requested) ?? 'ACTIVE');
  const page = Math.max(0, Number.parseInt(params.get('page') ?? '0', 10) || 0);
  const query = useQuery({
    queryKey: ['incidents', project, state, page],
    queryFn: () => getIncidents(project, state, page),
    refetchInterval: 15_000,
  });
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (key !== 'page') {
      next.delete('page');
    }
    setParams(next);
  };
  const items = query.data?.items ?? [];
  const count = (value: Incident['state']) => items.filter((item) => item.state === value).length;
  const visibleStates = STATE_OPTIONS.filter(
    (option) => !compact || option.value !== 'RECOVERED' || state === 'RECOVERED',
  );
  // 기존 단일 상태 링크는 유지하고 기본 목록에는 시안의 다섯 탭만 표시
  if (state === 'OPEN' || state === 'MONITORING_STOPPED') {
    visibleStates.splice(1, 0, { value: state, label: listStates[state] });
  }
  const size = query.data?.size || PAGE_SIZE;
  const first = items.length ? page * size + 1 : 0;
  const last = first ? first + items.length - 1 : 0;

  return (
    <div className="incident-ledger ui-page ui-page--fluid ui-page--start">
      <Link
        to={`/incidents?project=${encodeURIComponent(project)}&instance=${encodeURIComponent(params.get('instance') ?? '')}`}
      >
        장애 관리로 돌아가기
      </Link>
      <PageTitle
        className="incident-ledger-heading"
        title="장애 관리대장"
        description={
          compact
            ? '처리할 장애와 진행 상태를 확인하세요.'
            : '담당 미지정 항목을 먼저 확인하고, 각 장애의 판정 근거와 조치 기록을 살펴보세요.'
        }
      />
      {query.data && (
        <Surface className="incident-ledger-summary" role="region" aria-label="장애 처리 현황">
          <dl className="incident-summary-grid" aria-describedby="incident-count-scope">
            <div className="incident-summary-total">
              <dt>{compact && state === 'ACTIVE' ? '진행 중' : '현재 목록'}</dt>
              <dd>{query.data.total.toLocaleString('ko-KR')}건</dd>
            </div>
            <div className="incident-summary-unassigned">
              <dt>담당 미지정</dt>
              <dd>{items.filter((item) => !item.assignee).length}건</dd>
            </div>
            <div className="incident-summary-open">
              <dt>진행 중</dt>
              <dd>
                <TextButton onClick={() => change('state', 'OPEN')} aria-label="미확인만 보기">
                  {count(Incident.state.OPEN)}건
                </TextButton>
              </dd>
            </div>
            <div className="incident-summary-progress">
              <dt>조치 중</dt>
              <dd>{count(Incident.state.IN_PROGRESS)}건</dd>
            </div>
            <div className="incident-summary-acknowledged">
              <dt>확인됨</dt>
              <dd>{count(Incident.state.ACKNOWLEDGED)}건</dd>
            </div>
          </dl>
          <p className="incident-summary-mobile">
            확인됨 {count(Incident.state.ACKNOWLEDGED)}
            <span> · </span>
            조치 중 {count(Incident.state.IN_PROGRESS)}
            <span> · </span>
            복구됨 {count(Incident.state.RECOVERED)}
          </p>
        </Surface>
      )}
      <Surface className="incident-ledger-toolbar" role="region" aria-label="장애 상태 및 새로고침">
        <div className="incident-state-filters" role="group" aria-label="장애 상태 필터">
          {visibleStates.map(({ value, label }) => (
            <button
              key={value}
              className={`ui-button ui-control incident-state-filter${state === value ? ' ui-control--selected' : ''}`}
              aria-pressed={state === value}
              onClick={() => change('state', value)}
            >
              <span>{compact && value === 'ACTIVE' ? '진행 중' : label}</span>
            </button>
          ))}
        </div>
        <TextButton
          className="ui-control incident-ledger-refresh"
          aria-busy={query.isFetching}
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <ReloadOutlined spin={query.isFetching} aria-hidden="true" />
          <span>새로고침</span>
        </TextButton>
      </Surface>
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      {query.isPending ? (
        <Loading />
      ) : !query.data ? (
        <Failure />
      ) : (
        <Surface className="incident-ledger-list" role="region" aria-label="장애 목록">
          {!items.length ? (
            <Empty>
              선택한 조건의 장애가 없습니다. 기능 적용 이후 감지한 경고·위험부터 기록합니다.
            </Empty>
          ) : compact ? (
            <div className="incident-ledger-cards">
              {items.map((item) => (
                <article key={item.incident_id} className="ui-surface incident-ledger-card">
                  <div className="incident-ledger-card-top">
                    <span className="incident-list-state" data-state={item.state}>
                      {listStates[item.state]}
                    </span>
                    <IncidentDetected item={item} compact />
                  </div>
                  <IncidentContent item={item} compact />
                </article>
              ))}
            </div>
          ) : (
            <div
              className="incident-ledger-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="장애 표 스크롤"
            >
              <table className="incident-ledger-table" aria-label="장애 관리대장">
                <colgroup>
                  <col className="incident-col-state" />
                  <col />
                  <col className="incident-col-detected" />
                  <col className="incident-col-assignee" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">처리 상태</th>
                    <th scope="col">장애 내용 · 대상</th>
                    <th scope="col">최초 감지 · 지속 시간</th>
                    <th scope="col">담당자 · 배정 여부</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.incident_id} data-state={item.state}>
                      <td className="incident-list-state-cell">
                        <span className="incident-list-state" data-state={item.state}>
                          {listStates[item.state]}
                        </span>
                        <span className="incident-list-kind">{listKinds[item.kind]}</span>
                      </td>
                      <td>
                        <IncidentContent item={item} />
                      </td>
                      <td className="incident-list-detected">
                        <IncidentDetected item={item} />
                      </td>
                      <td className="incident-list-assignee" data-unassigned={!item.assignee}>
                        {item.assignee ?? '담당 미지정'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer className="incident-ledger-footer">
            <p id="incident-count-scope">
              {query.data.total
                ? `${first}–${last} / 전체 ${query.data.total.toLocaleString('ko-KR')}건`
                : '0건'}
              {' 표시 · 판정 근거와 담당자를 확인하세요'}
              {query.data.total > items.length && <span> · 요약 상태 수치는 현재 페이지 기준</span>}
            </p>
            <Pagination
              size="small"
              current={page + 1}
              pageSize={size}
              total={query.data.total}
              showSizeChanger={false}
              hideOnSinglePage={compact}
              onChange={(current) => change('page', String(current - 1))}
            />
          </footer>
        </Surface>
      )}
    </div>
  );
}

function IncidentContent({ item, compact = false }: { item: Incident; compact?: boolean }) {
  return (
    <div className="incident-list-content">
      <Link
        className="incident-list-title"
        to={`/incidents/${item.incident_id}?${new URLSearchParams({ project: item.project_id })}`}
      >
        {incidentTitle(item)}
        <span aria-hidden="true"> ↗</span>
      </Link>
      <p className="incident-list-target">
        {item.project_name} / {item.instance_name ?? '프로젝트 공통'}
      </p>
      <p className="incident-list-evidence">{observationSummary(item.latest_observation)}</p>
      {compact && <span className="visually-hidden">담당자 {item.assignee ?? '미지정'}</span>}
    </div>
  );
}

function IncidentDetected({ item, compact = false }: { item: Incident; compact?: boolean }) {
  const opened = new Date(item.opened_at);
  const today = opened.toDateString() === new Date().toDateString();
  return (
    <span title={incidentTime(item.opened_at)}>
      <time dateTime={item.opened_at}>
        {opened.toLocaleString('ko-KR', {
          ...(today ? {} : { month: '2-digit', day: '2-digit' }),
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        })}
      </time>
      {' · '}
      {incidentDuration(item).replace(/\s+\d+초$/, '')}
      {item.closed_at ? ' 후 종료' : compact ? '' : ' 경과'}
    </span>
  );
}

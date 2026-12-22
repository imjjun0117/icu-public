import { TabButton, Button, Input, Select, PageNavigation } from '../../components/ui';
import './api-monitoring.css';
import { Alert } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { getApiChecks, runApiCheck, saveApiCheckUsage, type ApiCheck } from '../../api';
import ApiCheckDetail, { checkName, CheckStatus } from './ApiCheckDetail';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import { useManualRerunPolling } from '../../hooks/useManualRerunPolling';
import { scheduleLabel, automaticEnabled } from '../../utils/checkPresentation';
import { useProjectScope } from '../../components/ProjectScope';
import { formatDateTime } from '../../utils/format';

const tabs = { ALL: '전체', DOWN: '실패', UP: '정상', WARN: '경고', UNKNOWN: '미수집' };
const pageSize = 20;
function keyOf(check: ApiCheck) {
  return [check.project_id, check.instance_id, check.check_id].join('/');
}
export default function ApiMonitoringPage() {
  const { project: scopedProject } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const filters = {
    project: scopedProject || params.get('project') || '',
    instance: params.get('instance') ?? '',
    direction: params.get('direction') ?? '',
    name: params.get('name') ?? '',
    usage: params.get('usage') ?? '',
  };
  const requestedStatus = params.get('status') || 'ALL';
  const status = Object.hasOwn(tabs, requestedStatus) ? requestedStatus : 'ALL';
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set('project', filters.project);
    if (key !== 'page') next.delete('page');
    next.delete('check');
    next.delete('checkInstance');
    setParams(next, { replace: key === 'name' });
  }
  const query = useQuery({
    queryKey: ['api-checks', filters],
    enabled: Boolean(filters.project && filters.instance),
    queryFn: () => getApiChecks(filters),
    refetchInterval: 15_000,
  });
  const items = query.data?.items ?? [];
  const matches = (item: ApiCheck, tab: string) =>
    tab === 'ALL' || (item.monitoring_enabled !== false && item.status === tab);
  const checks = items.filter((c) => matches(c, status));
  const explicit = params.get('check');
  const target = explicit
    ? checks.findIndex(
        (c) =>
          c.check_id === explicit &&
          c.project_id === filters.project &&
          c.instance_id === (params.get('checkInstance') ?? filters.instance),
      )
    : -1;
  const requested = Number(params.get('page'));
  const pageCount = Math.max(1, Math.ceil(checks.length / pageSize));
  const page =
    target >= 0
      ? Math.floor(target / pageSize) + 1
      : Math.min(pageCount, Number.isInteger(requested) && requested > 0 ? requested : 1);
  const visible = checks.slice((page - 1) * pageSize, page * pageSize);
  const current = explicit
    ? checks[target]
    : (visible.find((c) => matches(c, 'DOWN')) ?? visible[0]);
  const choose = (item: ApiCheck) => {
    const next = new URLSearchParams(params);
    next.set('project', item.project_id);
    next.set('checkInstance', item.instance_id);
    next.set('check', item.check_id);
    setParams(next);
  };
  const filtered =
    filters.direction ||
    filters.name ||
    filters.usage ||
    status !== 'ALL' ||
    (explicit && target < 0);
  return (
    <DashboardFrame className="api-monitoring-page" title="API 모니터링" scopeLabel="API 조회 대상">
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      <section className="ui-surface api-list-panel" aria-label="API 점검 목록">
        <div className="api-tools">
          <nav aria-label="점검 결과" className="api-tabs">
            {Object.entries(tabs).map(([k, label]) => {
              const count = items.filter((c) => matches(c, k)).length;
              if ((k === 'WARN' || k === 'UNKNOWN') && !count && status !== k) return null;
              return (
                <TabButton
                  count={query.data ? count : '–'}
                  key={k}
                  aria-pressed={status === k}
                  onClick={() => filter('status', k === 'ALL' ? '' : k)}
                >
                  {label}
                </TabButton>
              );
            })}
          </nav>
          <div className="api-filters">
            <Input
              id="api-name-filter"
              aria-label="API 이름"
              allowClear
              placeholder="API 이름 검색"
              prefix={<SearchOutlined />}
              value={filters.name}
              onChange={(event) => filter('name', event.target.value)}
            />
            <Select
              aria-label="내외부 필터"
              value={filters.direction}
              onChange={(v) => filter('direction', v)}
              options={[
                { value: '', label: '내외부 전체' },
                { value: 'INTERNAL', label: '내부 API' },
                { value: 'EXTERNAL', label: '외부 API' },
              ]}
            />
            <Select
              aria-label="사용 여부 필터"
              value={filters.usage}
              onChange={(v) => filter('usage', v)}
              options={[
                { value: '', label: '사용 여부 전체' },
                { value: 'used', label: '사용 API' },
                { value: 'unused', label: '미사용 API' },
              ]}
            />
            {filtered && (
              <Button
                intent="text"
                onClick={() => setParams({ project: filters.project, instance: filters.instance })}
              >
                필터 초기화
              </Button>
            )}
            <Button
              aria-label="새로고침"
              title="새로고침"
              icon={<ReloadOutlined />}
              onClick={() => void query.refetch()}
            />
          </div>
        </div>
        {!filters.project || !filters.instance ? (
          <DashboardScopeState project={filters.project} />
        ) : query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <Failure />
        ) : !visible.length ? (
          <Empty>조건에 맞는 API가 없습니다.</Empty>
        ) : (
          <>
            <div className="api-scroll" key={page}>
              <table className="api-check-table" aria-label="API 점검 목록">
                <thead>
                  <tr>
                    {[
                      '점검 결과',
                      'API 이름',
                      '구분',
                      '점검 방식',
                      'HTTP',
                      '응답 시간',
                      '마지막 점검',
                    ].map((t) => (
                      <th key={t} scope="col">
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item) => (
                    <tr
                      key={keyOf(item)}
                      aria-selected={current === item}
                      onClick={() => choose(item)}
                    >
                      <td>
                        <CheckStatus check={item} />
                      </td>
                      <td>
                        <button type="button" aria-pressed={current === item}>
                          {checkName(item)}
                        </button>
                      </td>
                      <td>
                        {item.direction === 'EXTERNAL'
                          ? '외부'
                          : item.direction === 'INTERNAL'
                            ? '내부'
                            : '—'}
                      </td>
                      <td title={scheduleLabel(item)}>
                        {item.monitoring_enabled === false
                          ? '중지'
                          : !automaticEnabled(item)
                            ? '수동'
                            : item.automatic_allowed === false
                              ? '자동 일시 중지'
                              : '자동'}
                      </td>
                      <td>{item.http?.status_code ?? '—'}</td>
                      <td>
                        {item.duration_ms == null ? (
                          '—'
                        ) : (
                          <>
                            {item.duration_ms.toLocaleString('ko-KR')} <span>ms</span>
                          </>
                        )}
                      </td>
                      <td>
                        {item.checked_at ? (
                          <time dateTime={item.checked_at}>
                            {formatDateTime(item.checked_at, false)}
                          </time>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PageNavigation
              page={page}
              pageCount={pageCount}
              label="API 점검 페이지 이동"
              onChange={(v) => filter('page', String(v))}
            />
          </>
        )}
      </section>
      {current ? (
        <SelectedCheck key={keyOf(current)} check={current} refresh={query.refetch} />
      ) : explicit && checks.length > 0 ? (
        <Empty>선택한 API가 현재 목록에 없습니다.</Empty>
      ) : null}
    </DashboardFrame>
  );
}
function SelectedCheck({ check, refresh }: { check: ApiCheck; refresh: () => Promise<unknown> }) {
  const client = useQueryClient();
  const polling = useManualRerunPolling(check.checked_at, refresh);
  const rerun = useMutation({
    mutationFn: () => runApiCheck(check.project_id, check.instance_id, check.check_id),
    onSuccess: () => {
      polling.start();
      void client.invalidateQueries({ queryKey: ['api-checks'] });
    },
  });
  const usage = useMutation({
    mutationFn: () => saveApiCheckUsage(check, check.monitoring_enabled === false),
    onSuccess: async () => {
      polling.reset();
      await Promise.all(
        ['api-checks', 'dashboard', 'projects', 'instances'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <>
      {rerun.isError && <Alert type="error" title="재점검 요청에 실패했습니다." />}
      {usage.isError && (
        <Alert type="error" title="사용 여부를 저장하지 못했습니다. 기존 설정을 유지합니다." />
      )}
      <ApiCheckDetail
        check={check}
        run={() => rerun.mutate()}
        running={rerun.isPending}
        waiting={polling.isPolling}
        timedOut={polling.didTimeOut}
        toggleUsage={() => usage.mutate()}
        savingUsage={usage.isPending}
      />
    </>
  );
}

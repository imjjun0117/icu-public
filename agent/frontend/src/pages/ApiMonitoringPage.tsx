import { Button, Field, Input, Select, Surface, PageNavigation } from '../components/ui';
import './api-monitoring.css';
// 프로젝트별 API 점검 및 서비스 지표 조회 화면
import { Alert } from 'antd';
import { usePermissions } from '../components/PermissionContext';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getApiChecks, getInstances, runApiCheck, saveApiCheckUsage, type ApiCheck } from '../api';
import ApiCheckDetail, { checkName } from './ApiCheckDetail';
import { Empty, Failure, Loading, RefreshFailure } from '../components/QueryState';
import StatusLabel, { statusLabels } from '../components/StatusLabel';
import { useManualRerunPolling } from '../hooks/useManualRerunPolling';
import CheckSettingsButton from '../components/CheckSettingsButton';
import { scheduleLabel } from '../utils/checkPresentation';
import ServiceSettingsButton from '../components/ServiceSettingsButton';
import { ProjectSelector, useProjectScope } from '../components/ProjectScope';

const initialFilters = {
  project: '',
  instance: '',
  direction: '',
  status: '',
  name: '',
  usage: '',
};

export default function ApiMonitoringPage() {
  const { project: scopedProject } = useProjectScope();
  const { canWrite } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = {
    ...initialFilters,
    project: scopedProject || searchParams.get('project') || '',
    instance: searchParams.get('instance') ?? '',
    direction: searchParams.get('direction') ?? '',
    status: searchParams.get('status') ?? '',
    name: searchParams.get('name') ?? '',
    usage: searchParams.get('usage') ?? '',
  };
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set(key, value);
    next.set('project', filters.project);
    next.delete('page');
    next.delete('check');
    next.delete('checkInstance');
    setSearchParams(next, { replace: key === 'name' });
    setSelected(undefined);
  };
  const resetFilters = () => {
    setSearchParams(filters.project ? { project: filters.project } : {});
    setSelected(undefined);
  };
  const [selected, setSelected] = useState<ApiCheck>();
  const client = useQueryClient();
  const instances = useQuery({
    queryKey: ['instances', filters.project],
    queryFn: () => getInstances(filters.project),
    enabled: Boolean(filters.project),
  });
  const query = useQuery({
    queryKey: ['api-checks', filters],
    queryFn: () => getApiChecks(filters),
    refetchInterval: 15_000,
  });
  useEffect(() => {
    const checkId = searchParams.get('check');
    const target =
      checkId &&
      query.data?.items.find(
        (check) =>
          check.check_id === checkId &&
          check.project_id === searchParams.get('project') &&
          check.instance_id === (searchParams.get('checkInstance') ?? searchParams.get('instance')),
      );
    if (target) {
      setSelected(target);
    } else if (!checkId) {
      setSelected(undefined);
    }
  }, [query.data, searchParams, setSearchParams]);
  const currentSelected =
    selected && (query.data?.items.find((check) => sameCheck(check, selected)) ?? selected);
  const polling = useManualRerunPolling(currentSelected?.checked_at, async () => {
    await query.refetch();
  });
  const rerun = useMutation({
    mutationFn: (check: ApiCheck) =>
      runApiCheck(check.project_id, check.instance_id, check.check_id),
    onSuccess: () => {
      polling.start();
      void client.invalidateQueries({ queryKey: ['api-checks'] });
    },
  });
  const usage = useMutation({
    mutationFn: (check: ApiCheck) => saveApiCheckUsage(check, check.monitoring_enabled === false),
    onSuccess: async (_, check) => {
      if (selected && sameCheck(selected, check)) {
        polling.reset();
        setSelected({ ...check, monitoring_enabled: check.monitoring_enabled === false });
      }
      await Promise.all(
        ['api-checks', 'dashboard', 'projects', 'instances'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  const panel = currentSelected ? (
    <ApiCheckDetail
      check={currentSelected}
      close={() => {
        polling.reset();
        setSelected(undefined);
        const next = new URLSearchParams(searchParams);
        next.delete('check');
        next.delete('checkInstance');
        setSearchParams(next, { replace: true });
      }}
      run={() => rerun.mutate(currentSelected)}
      running={rerun.isPending}
      waiting={polling.isPolling}
      timedOut={polling.didTimeOut}
      toggleUsage={() => usage.mutate(currentSelected)}
      savingUsage={usage.isPending}
    />
  ) : undefined;
  const checks = query.data?.items ?? [];
  const requestedPage = Number(searchParams.get('page') ?? 1);
  const pageCount = Math.max(1, Math.ceil(checks.length / 20));
  const page = Math.min(
    pageCount,
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
  );
  const choose = (check: ApiCheck) => {
    polling.reset();
    setSelected(check);
    const next = new URLSearchParams(searchParams);
    next.set('project', check.project_id);
    next.set('checkInstance', check.instance_id);
    next.set('check', check.check_id);
    setSearchParams(next);
  };
  return (
    <div className="monitor-api-page api-monitoring-page">
      <Surface className="api-filter-panel" title="점검 필터">
        <div className="api-filter-fields" role="group" aria-label="API 점검 필터">
          <Field id="api-usage-filter" label="사용 여부">
            <Select
              id="api-usage-filter"
              aria-label="사용 여부 필터"
              value={filters.usage}
              onChange={(value) => setFilter('usage', value)}
              options={[
                { value: '', label: '전체 API' },
                { value: 'used', label: '사용 API' },
                { value: 'unused', label: '미사용 API' },
              ]}
            />
          </Field>
          <Field id="api-project-filter" label="프로젝트">
            <ProjectSelector id="api-project-filter" ariaLabel="프로젝트 필터" />
          </Field>
          <Field id="api-instance-filter" label="인스턴스">
            <Select
              id="api-instance-filter"
              aria-label="인스턴스 필터"
              showSearch
              optionFilterProp="label"
              value={filters.instance}
              disabled={!filters.project || instances.isPending || instances.isError}
              onChange={(value) => setFilter('instance', value)}
              options={[
                {
                  value: '',
                  label: !filters.project
                    ? '프로젝트를 먼저 선택하세요'
                    : instances.isError
                      ? '인스턴스 조회 실패'
                      : '전체',
                },
                ...(instances.data?.items.map((i) => ({
                  value: i.instance_id,
                  label: i.display_name,
                })) ?? []),
              ]}
            />
          </Field>
          <Field id="api-direction-filter" label="내외부">
            <Select
              id="api-direction-filter"
              aria-label="내외부 필터"
              value={filters.direction}
              onChange={(value) => setFilter('direction', value)}
              options={[
                { value: '', label: '전체' },
                { value: 'INTERNAL', label: '내부 API' },
                { value: 'EXTERNAL', label: '외부 API' },
              ]}
            />
          </Field>
          <Field id="api-status-filter" label="상태">
            <Select
              id="api-status-filter"
              aria-label="상태 필터"
              value={filters.status}
              onChange={(value) => setFilter('status', value)}
              options={[
                { value: '', label: '전체' },
                ...(['UP', 'WARN', 'DOWN', 'UNKNOWN'] as const).map((value) => ({
                  value,
                  label: statusLabels[value],
                })),
              ]}
            />
          </Field>
        </div>
      </Surface>
      {rerun.isError && <Alert type="error" title="재점검 요청에 실패했습니다." />}
      {usage.isError && (
        <Alert type="error" title="사용 여부를 저장하지 못했습니다. 기존 설정을 유지합니다." />
      )}
      {usage.isSuccess && (
        <Alert
          type="success"
          title={
            usage.variables.monitoring_enabled === false
              ? '사용으로 전환했습니다. 다음 자동 점검 대상에 포함됩니다.'
              : '미사용으로 전환했습니다. 점검과 장애 집계에서 제외됩니다.'
          }
        />
      )}
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      <div className="api-check-workspace">
        <Surface
          className="api-list-panel"
          title="API 점검 목록"
          aria-label="API 점검 목록"
          role="region"
        >
          {query.isPending ? (
            <Loading />
          ) : !query.data ? (
            <Failure />
          ) : !checks.length ? (
            <Empty>
              조건에 맞는 API가 없습니다.{' '}
              <Button intent="text" onClick={resetFilters}>
                필터 초기화
              </Button>
            </Empty>
          ) : (
            <>
              <div className="api-check-table-scroll">
                <table className="api-check-table" aria-label="API 점검 목록">
                  <colgroup>
                    <col />
                    <col />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">API / 서버</th>
                      <th scope="col">상태</th>
                      <th scope="col">응답</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checks.slice((page - 1) * 20, page * 20).map((check) => (
                      <tr
                        key={`${check.project_id}/${check.instance_id}/${check.check_id}`}
                        aria-selected={Boolean(
                          currentSelected && sameCheck(check, currentSelected),
                        )}
                      >
                        <td>
                          <Button intent="text" onClick={() => choose(check)}>
                            {checkName(check)}
                          </Button>
                          <small>
                            {check.instance_name ?? check.instance_id} · {scheduleLabel(check)}
                          </small>
                        </td>
                        <td>
                          {check.monitoring_enabled === false ? (
                            <span className="api-check-unused">미사용</span>
                          ) : (
                            <StatusLabel status={check.status} />
                          )}
                        </td>
                        <td>
                          {check.duration_ms == null
                            ? '—'
                            : `${check.duration_ms.toLocaleString('ko-KR')} ms`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pageCount > 1 && (
                <PageNavigation
                  page={page}
                  pageCount={pageCount}
                  label="API 점검 페이지 이동"
                  onChange={(value) => {
                    const next = new URLSearchParams(searchParams);
                    next.set('page', String(value));
                    setSearchParams(next);
                  }}
                />
              )}
            </>
          )}
          <details className="api-list-management">
            <summary>검색·점검 관리·안내</summary>{' '}
            <Field id="api-name-filter" label="API 이름" help="입력 즉시 결과에 적용됩니다.">
              <Input
                id="api-name-filter"
                aria-label="API 이름"
                value={filters.name}
                onChange={(event) => setFilter('name', event.target.value)}
              />
            </Field>
            <p>
              사용 중지 시 자동·수동 점검과 장애 집계에서 제외됩니다. 기존 기록은 유지됩니다. 자동
              점검을 꺼도 사용 중인 API는 수동으로 실행할 수 있습니다.
            </p>
            {Object.entries(filters).some(([key, value]) => key !== 'project' && value) && (
              <Button intent="text" onClick={resetFilters}>
                필터 초기화
              </Button>
            )}
            {canWrite &&
              checks.slice((page - 1) * 20, page * 20).map((check) => (
                <div key={`${check.instance_id}/${check.check_id}`}>
                  <span>{checkName(check)}</span>
                  <CheckSettingsButton check={check} />
                  <ServiceSettingsButton check={check} />
                  <Button
                    disabled={usage.isPending}
                    onClick={() => usage.mutate(check)}
                    aria-label={`${checkName(check)} ${check.monitoring_enabled === false ? '사용으로 전환' : '미사용으로 전환'}`}
                  >
                    {check.monitoring_enabled === false ? '사용 재개' : '사용 중지'}
                  </Button>
                </div>
              ))}
          </details>
        </Surface>
        {panel ?? (
          <Surface className="api-detail-empty" title="API 점검 상세">
            <Empty>왼쪽 목록에서 API를 선택하면 요청·응답과 결과를 확인할 수 있습니다.</Empty>
          </Surface>
        )}
      </div>
    </div>
  );
}

function sameCheck(left: ApiCheck, right: ApiCheck) {
  return (
    left.project_id === right.project_id &&
    left.instance_id === right.instance_id &&
    left.check_id === right.check_id
  );
}

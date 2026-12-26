import { useState, useRef, useEffect } from 'react';
import { usePermissions } from '../../components/PermissionContext';
import CheckEditor from '../settings/apis/ApiRequestsPage';
import { RightOutlined } from '@ant-design/icons';
import { TabButton, Button, Input, Select, PageNavigation } from '../../components/ui';
import './api-monitoring.css';
import { Alert } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  getInstances,
  getApiChecks,
  runApiCheck,
  saveApiCheckUsage,
  type ApiCheck,
} from '../../api';
import ApiCheckDetail, { checkName, CheckStatus } from './ApiCheckDetail';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import { useManualRerunPolling } from '../../hooks/useManualRerunPolling';
import { CheckTypeIcon, CheckLabel } from '../../components/checks/CheckLabel';
import { useProjectScope } from '../../components/ProjectScope';

const tabs = { ALL: '전체', DOWN: '실패', UP: '정상', UNKNOWN: '미수집' };
const pageSize = 20;
const groups = ['HTTP API', 'TCP 연결', '파일·폴더', '프로젝트 전용'];
function groupOf(item: ApiCheck) {
  switch (item.check_method ?? item.http?.method) {
    case 'TCP':
      return groups[1];
    case 'FILE':
    case 'DIRECTORY':
      return groups[2];
    case 'SDK':
    case undefined:
      return groups[3];
    default:
      return groups[0];
  }
}
function ago(time: string) {
  const m = Math.floor((Date.now() - Date.parse(time)) / 60000);
  return m < 1
    ? '방금'
    : m < 60
      ? m + '분 전'
      : m < 1440
        ? Math.floor(m / 60) + '시간 전'
        : Math.floor(m / 1440) + '일 전';
}
function keyOf(check: ApiCheck) {
  return [check.project_id, check.instance_id, check.check_id].join('/');
}
export default function ApiMonitoringPage() {
  const { project: scopedProject } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const filters = {
    project: scopedProject || params.get('project') || '',
    instance: params.get('instance') ?? '',
    direction: '',
    name: params.get('name') ?? '',
    usage: params.get('usage') ?? '',
  };
  const { canWrite } = usePermissions();
  const [closed, setClosed] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ scope: string; check?: ApiCheck; key: number }>();
  const saving =
    useIsMutating({
      mutationKey: ['save-check', filters.project, filters.instance],
    }) > 0;
  const dirty = useRef(false);
  const scope = filters.project + '/' + filters.instance;
  const instance = useQuery({
    queryKey: ['instances', filters.project],
    queryFn: () => getInstances(filters.project),
    enabled: false,
  }).data?.items.find((i) => i.instance_id === filters.instance);
  function closeEditor() {
    dirty.current = false;
    setEditing(undefined);
  }
  useEffect(() => {
    closeEditor();
    setClosed([]);
  }, [scope]);
  function canLeave() {
    return !saving && (!dirty.current || window.confirm('저장하지 않은 변경을 취소할까요?'));
  }
  function edit(check?: ApiCheck) {
    if (!canLeave()) return;
    dirty.current = false;
    setEditing((previous) => ({ scope, check, key: (previous?.key ?? 0) + 1 }));
  }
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
    if (!canLeave()) return;
    closeEditor();
    const next = new URLSearchParams(params);
    next.set('project', item.project_id);
    next.set('checkInstance', item.instance_id);
    next.set('check', item.check_id);
    setParams(next);
  };
  const filtered = filters.name || filters.usage || status !== 'ALL' || (explicit && target < 0);
  return (
    <DashboardFrame
      beforeScopeChange={canLeave}
      className="api-monitoring-page"
      title="점검 현황"
      scopeLabel="점검 대상"
    >
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      <div className="ui-surface api-workspace">
        <section className="api-list-panel" aria-label="점검 목록">
          <div className="api-tools">
            <div className="api-filters">
              <h2>점검 목록</h2>
              <span>{query.data?.items.length ?? '–'}</span>
              {canWrite && (
                <Button className="new-check" disabled={!instance || saving} onClick={() => edit()}>
                  등록
                </Button>
              )}
            </div>
            <div className="api-search">
              <Select
                aria-label="사용 여부 필터"
                value={filters.usage}
                onChange={(v) => filter('usage', v)}
                options={[
                  { value: '', label: '사용 여부 전체' },
                  { value: 'used', label: '사용 항목' },
                  { value: 'unused', label: '미사용 항목' },
                ]}
              />
              <Button
                aria-label="새로고침"
                title="새로고침"
                icon={<ReloadOutlined />}
                onClick={() => void query.refetch()}
              />
              <Input
                id="api-name-filter"
                aria-label="점검 이름 검색"
                allowClear
                placeholder="점검 이름 검색"
                prefix={<SearchOutlined />}
                value={filters.name}
                onChange={(event) => filter('name', event.target.value)}
              />
              {filtered && (
                <Button
                  intent="text"
                  onClick={() =>
                    setParams({ project: filters.project, instance: filters.instance })
                  }
                >
                  필터 초기화
                </Button>
              )}
            </div>
            <nav aria-label="점검 결과" className="api-tabs">
              {Object.entries(tabs).map(([k, label]) => {
                const count = items.filter((c) => matches(c, k)).length;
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
          </div>
          {!filters.project || !filters.instance ? (
            <DashboardScopeState project={filters.project} />
          ) : query.isPending ? (
            <Loading />
          ) : !query.data ? (
            <Failure />
          ) : !visible.length ? (
            <p className="api-list-empty">
              {filtered ? '조건에 맞는 점검이 없습니다.' : '등록된 점검이 없습니다.'}
            </p>
          ) : (
            <>
              <div className="api-scroll" key={page}>
                <table className="api-check-table" aria-label="점검 목록">
                  <thead>
                    <tr>
                      <th scope="col">유형</th>
                      <th scope="col">점검 이름</th>
                      <th scope="col">결과</th>
                    </tr>
                  </thead>
                  {groups.map((group) => {
                    const rows = visible.filter((item) => groupOf(item) === group);
                    if (!rows.length) return null;
                    const open = !closed.includes(group);
                    return (
                      <tbody key={group}>
                        <tr className="api-group">
                          <th colSpan={3} scope="rowgroup">
                            <button
                              type="button"
                              aria-expanded={open}
                              onClick={() =>
                                setClosed(
                                  open ? [...closed, group] : closed.filter((k) => k !== group),
                                )
                              }
                            >
                              <RightOutlined rotate={open ? 90 : 0} />
                              {group}
                              <small>{rows.length}</small>
                            </button>
                          </th>
                        </tr>
                        {open &&
                          rows.map((item) => {
                            const method =
                              item.check_method ?? item.http?.method ?? (item.http ? 'HTTP' : null);
                            return (
                              <tr
                                key={keyOf(item)}
                                aria-selected={
                                  editing
                                    ? editing.check?.check_id === item.check_id
                                    : current === item
                                }
                                onClick={() => choose(item)}
                              >
                                <td>
                                  <CheckTypeIcon method={method} />
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    aria-label={checkName(item)}
                                    aria-pressed={
                                      editing
                                        ? editing.check?.check_id === item.check_id
                                        : current === item
                                    }
                                  >
                                    <CheckLabel name={checkName(item)} method={method} />
                                  </button>
                                </td>
                                <td>
                                  <CheckStatus check={item} />
                                  {item.checked_at && (
                                    <time
                                      dateTime={item.checked_at}
                                      title={new Date(item.checked_at).toLocaleString()}
                                    >
                                      {ago(item.checked_at)}
                                    </time>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    );
                  })}
                </table>
              </div>
              {pageCount > 1 && (
                <PageNavigation
                  page={page}
                  pageCount={pageCount}
                  label="점검 페이지 이동"
                  onChange={(v) => filter('page', String(v))}
                />
              )}
            </>
          )}
        </section>
        <div className="api-selection">
          {editing?.scope === scope && canWrite && instance ? (
            <div className="api-studio">
              <CheckEditor
                key={editing.key}
                scope={{ projectId: filters.project, instanceId: filters.instance }}
                instanceName={instance.display_name}
                enabled={instance.api_checks_enabled && instance.enabled}
                check={editing.check}
                setDirty={(value) => {
                  dirty.current = value;
                }}
                cancel={closeEditor}
                choose={(id) => {
                  closeEditor();
                  setClosed([]);
                  setParams({
                    project: filters.project,
                    instance: filters.instance,
                    ...(id ? { check: id } : {}),
                  });
                }}
              />
            </div>
          ) : current ? (
            <SelectedCheck
              onEdit={() => edit(current)}
              onRun={() => !explicit && choose(current)}
              key={keyOf(current)}
              check={current}
              refresh={query.refetch}
            />
          ) : explicit && checks.length > 0 ? (
            <Empty>선택한 점검이 현재 목록에 없습니다.</Empty>
          ) : !filtered && query.data && !items.length && canWrite ? (
            <div className="api-no-history">
              <strong>아직 점검이 없습니다.</strong>
              <p>목록 위의 등록 버튼으로 첫 점검을 추가하세요.</p>
            </div>
          ) : null}
        </div>
      </div>
    </DashboardFrame>
  );
}
function SelectedCheck({
  check,
  refresh,
  onEdit,
  onRun,
}: {
  onEdit: () => void;
  onRun: () => void;
  check: ApiCheck;
  refresh: () => Promise<unknown>;
}) {
  const client = useQueryClient();
  const polling = useManualRerunPolling(check.checked_at, refresh);
  const [preview, setPreview] =
    useState<Extract<Awaited<ReturnType<typeof runApiCheck>>, { checked_at: string }>>();
  const rerun = useMutation({
    mutationFn: async () => {
      const http = check.managed && ['GET', 'POST', 'HEAD'].includes(check.check_method ?? '');
      const result = await runApiCheck(
        check.project_id,
        check.instance_id,
        check.check_id,
        http || undefined,
      );
      // 본문은 현재 상세 화면에만 두고 공용 캐시에는 넘기지 않는다.
      if ('checked_at' in result) setPreview(result);
      else polling.start();
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['api-checks'] }),
  });
  const currentPreview =
    preview && check.http && Date.parse(preview.checked_at) === Date.parse(check.checked_at ?? '')
      ? {
          ...check.http,
          response_body: preview.response_body,
          response_body_truncated: preview.response_body_truncated,
        }
      : check.http;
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
      {rerun.isError && <Alert type="error" title="점검을 실행하지 못했습니다." />}
      {usage.isError && (
        <Alert type="error" title="사용 여부를 저장하지 못했습니다. 기존 설정을 유지합니다." />
      )}
      <ApiCheckDetail
        check={{ ...check, http: currentPreview }}
        onEdit={onEdit}
        run={() => {
          onRun();
          polling.reset();
          setPreview(undefined);
          rerun.mutate();
        }}
        running={rerun.isPending}
        waiting={polling.isPolling}
        timedOut={polling.didTimeOut}
        toggleUsage={() => usage.mutate()}
        savingUsage={usage.isPending}
      />
    </>
  );
}

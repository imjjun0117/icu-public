import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, Link } from 'react-router-dom';
import { Alert, message } from 'antd';
import {
  PlusOutlined,
  SearchOutlined,
  EditOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlayCircleOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import { getProjects, getInstances } from '../../../api';
import { DefaultService, ApiError, type ApiRequestConfig as Config } from '../../../generated';
import { DashboardFrame } from '../../../components/DashboardFrame';
import {
  Button,
  Input,
  Select,
  Surface,
  Switch,
  Dialog,
  InputNumber,
} from '../../../components/ui';
import { Loading, Failure } from '../../../components/QueryState';
import { usePermissions } from '../../../components/PermissionContext';
import { RequestFields, TestResult } from './RequestFields';
import './api-requests.css';

type Scope = { projectId: string; instanceId: string };
const blank: Config = {
  id: '',
  revision: 0,
  name: '',
  method: 'GET',
  url: '',
  params: [],
  headers: [],
  body: '',
  confirmed: false,
  auth: 'NONE',
  authKey: 'X-API-Key',
  code: 200,
  kind: 'NONE',
  path: '',
  operator: '=',
  expected: '',
  timeout: 5,
  store: 'NEVER',
  automatic: false,
  minutes: 10,
};
const errors: Record<string, string> = {
  ORIGIN_NOT_ALLOWED: '프로젝트 관리에서 이 인스턴스에 요청 주소를 먼저 허용하세요.',
  STALE_API: '다른 사용자가 변경한 API입니다. 목록을 다시 불러와 주세요.',
  COLLECTOR_UPDATE_REQUIRED: '이 기능을 지원하는 Collector로 업데이트해 주세요.',
  COLLECTOR_DISCONNECTED: '인스턴스의 수집 연결을 확인하세요.',
  COLLECTOR_BUSY: '다른 점검을 실행 중입니다. 잠시 후 다시 시도하세요.',
  RESPONSE_TOO_LARGE: '응답이 1 MB를 초과했습니다.',
  REQUEST_TIMEOUT: '응답 제한 시간을 초과했습니다.',
  SECRET_REQUIRED: '주소 또는 인증 설정을 변경했습니다. 인증 정보를 다시 입력해 주세요.',
  INVALID_API_REQUEST: '주소와 입력값을 확인하세요. 인증 정보는 HTTPS에서만 사용할 수 있습니다.',
  TOKEN_REQUEST_FAILED: '토큰을 발급받지 못했습니다. 인증 탭에서 서명과 응답 경로를 확인하세요.',
  REQUEST_FAILED: '요청을 완료하지 못했습니다. 대상 주소와 서버 연결을 확인하세요.',
};
function errorText(e: unknown) {
  return (
    (e instanceof ApiError && errors[e.body?.code]) ||
    '처리하지 못했습니다. 입력값과 연결 상태를 확인하세요.'
  );
}
function interval(value: number) {
  return value % 1440 === 0 ? 1440 : value % 60 === 0 ? 60 : 1;
}
const units = [
  { value: 1, label: '분' },
  { value: 60, label: '시간' },
  { value: 1440, label: '일' },
];
function period(n: number) {
  const k = interval(n);
  return String(n / k) + units.find((u) => u.value === k)?.label;
}

export default function ApiRequestsPage({ readOnly }: { readOnly: boolean }) {
  const [params] = useSearchParams();
  const [project, setProject] = useState(params.get('project'));
  const [instance, setInstance] = useState(params.get('instance'));
  const [dirty, setDirty] = useState(false);
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const ps = projects.data?.items ?? [];
  const projectId =
    (ps.find((p) => p.project_id === project) ?? ps.find((p) => p.enabled) ?? ps[0])?.project_id ??
    '';
  const instances = useQuery({
    queryKey: ['instances', projectId],
    queryFn: () => getInstances(projectId),
    enabled: !!projectId,
  });
  const rows = instances.data?.items ?? [];
  const selected =
    rows.find((i) => i.instance_id === instance) ?? rows.find((i) => i.enabled) ?? rows[0];
  const instanceId = selected?.instance_id ?? '';
  const scope = { projectId, instanceId };
  const requests = useQuery({
    queryKey: ['api-requests', projectId, instanceId],
    queryFn: () => DefaultService.listApiRequests(scope),
    enabled: !!instanceId,
    refetchOnWindowFocus: false,
  });
  const items = requests.data ?? [];
  const [q, setQ] = useState('');
  const [id, setId] = useState<string | null>(params.get('check'));
  const [copy, setCopy] = useState<Config>();
  const active = id === '' ? undefined : (items.find((i) => i.id === id) ?? items[0]);
  const visible = items.filter((i) =>
    (i.name + ' ' + i.url).toLowerCase().includes(q.trim().toLowerCase()),
  );
  function leave() {
    if (dirty && !window.confirm('저장하지 않은 변경사항을 버릴까요?')) return false;
    setDirty(false);
    setCopy(undefined);
    setId(null);
    return true;
  }
  const loading =
    projects.isPending ||
    (!!projectId && instances.isPending) ||
    (!!instanceId && requests.isPending);
  return (
    <DashboardFrame title="API 관리" scope="none" className="api-studio">
      <Surface className="studio-surface" bodyClassName="studio-split">
        <section className="studio-list">
          <div className="studio-row studio-heading">
            <h2>API 목록</h2>
            <b>{visible.length}</b>
            {!readOnly && (
              <Button
                className="studio-right"
                aria-label="API 등록"
                icon={<PlusOutlined />}
                disabled={!requests.data || (id === '' && !copy)}
                onClick={() => {
                  if (leave()) {
                    setId('');
                    setQ('');
                  }
                }}
              >
                API 등록
              </Button>
            )}
          </div>
          <div className="studio-scopes">
            <Select
              aria-label="프로젝트"
              value={projectId || undefined}
              placeholder="프로젝트"
              options={ps.map((p) => ({ value: p.project_id, label: p.display_name }))}
              onChange={(value) => {
                if (leave()) {
                  setProject(value);
                  setInstance(null);
                  setQ('');
                }
              }}
            />
            <Select
              aria-label="인스턴스"
              value={instanceId || undefined}
              placeholder="인스턴스"
              options={rows.map((i) => ({ value: i.instance_id, label: i.display_name }))}
              onChange={(value) => {
                if (leave()) {
                  setInstance(value);
                  setQ('');
                }
              }}
            />
          </div>
          <Input
            prefix={<SearchOutlined />}
            allowClear
            placeholder="API 이름 또는 URL 검색"
            aria-label="API 검색"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="studio-items">
            {visible.map((item) => (
              <button
                key={item.id}
                aria-pressed={active?.id === item.id}
                onClick={() => {
                  if (item !== active && leave()) setId(item.id);
                }}
              >
                <b data-method={item.method}>{item.method}</b>
                <span title={item.name}>{item.name}</span>
                <small>{item.automatic ? period(item.minutes) : '수동'}</small>
              </button>
            ))}
            {!loading && requests.data && !visible.length && (
              <p>{q ? '검색 결과가 없습니다.' : '등록된 API가 없습니다.'}</p>
            )}
          </div>
        </section>
        {projects.isError || instances.isError || requests.isError ? (
          <Failure />
        ) : loading ? (
          <Loading />
        ) : !instanceId ? (
          <p className="studio-empty">등록된 인스턴스가 없습니다.</p>
        ) : !active && id !== '' ? (
          <div className="studio-empty">
            {readOnly ? '조회할 API가 없습니다.' : 'API 등록을 눌러 첫 요청을 작성하세요.'}
          </div>
        ) : (
          <Editor
            key={
              projectId + '/' + instanceId + '/' + (active?.id ?? 'new') + '/' + (copy?.name ?? '')
            }
            scope={scope}
            initial={active ?? copy ?? blank}
            readOnly={readOnly}
            enabled={!!selected?.api_checks_enabled}
            setDirty={setDirty}
            onCopy={(item) => {
              if (leave()) {
                setCopy({
                  ...item,
                  id: '',
                  revision: 0,
                  name: item.name + ' 복사본',
                  auth: 'NONE',
                  tokenRequest: undefined,
                  secret: '',
                  confirmed: false,
                  automatic: false,
                });
                setId('');
              }
            }}
            choose={(key) => {
              setDirty(false);
              setCopy(undefined);
              setId(key);
              setQ('');
            }}
          />
        )}
      </Surface>
    </DashboardFrame>
  );
}

function Editor({
  scope,
  initial,
  readOnly,
  enabled,
  setDirty,
  choose,
  onCopy,
}: {
  scope: Scope;
  initial: Config;
  readOnly: boolean;
  enabled: boolean;
  setDirty: (value: boolean) => void;
  choose: (key: string | null) => void;
  onCopy: (item: Config) => void;
}) {
  const [d, set] = useState(initial);
  const [unit, setUnit] = useState(interval(initial.minutes));
  const [edit, setEdit] = useState(!initial.id);
  const [tab, setTab] = useState(initial.method === 'POST' ? 3 : 0);
  const [remove, setRemove] = useState(false);
  const [warning, warn] = useState('');
  const [error, fail] = useState('');
  const client = useQueryClient();
  const { isAdmin, menus } = usePermissions();
  const origins = useQuery({
    queryKey: ['api-origins', scope.projectId, scope.instanceId],
    queryFn: () => DefaultService.getApiOrigins(scope),
  });
  const test = useMutation({
    mutationFn: (value: Config) => DefaultService.testApiRequest({ ...scope, requestBody: value }),
    onError: (e) => fail(errorText(e)),
    gcTime: 0,
  });
  const save = useMutation({
    mutationFn: async (deleting: boolean) => {
      if (deleting) {
        await DefaultService.deleteApiRequest({ ...scope, checkId: d.id, revision: d.revision });
        return null;
      }
      return DefaultService.saveApiRequest({ ...scope, requestBody: d });
    },
    onSuccess: async (value) => {
      const key = ['api-requests', scope.projectId, scope.instanceId];
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<Config[]>(key, (old) => [
        ...(old ?? []).filter((i) => i.id !== d.id),
        ...(value ? [value] : []),
      ]);
      choose(value?.id ?? null);
      if (value) {
        set(value);
        setEdit(false);
        warn('');
      }
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ['api-checks'] });
      void message.success(value ? 'API를 저장했습니다.' : 'API를 삭제했습니다.');
    },
    onError: (e) => {
      setRemove(false);
      fail(errorText(e));
    },
    gcTime: 0,
  });
  const busy = test.isPending || save.isPending;
  function patch(change: Partial<Config>) {
    const request = Object.keys(change).some((k) =>
      [
        'method',
        'url',
        'auth',
        'authKey',
        'secret',
        'params',
        'headers',
        'body',
        'tokenRequest',
      ].includes(k),
    );
    if (request && d.id) {
      change.automatic = false;
      warn(
        initial.automatic
          ? '요청이 변경되어 자동 점검을 껐습니다. 저장 후 다시 켤 수 있습니다.'
          : '요청 변경 후 저장하면 자동 점검을 켤 수 있습니다.',
      );
    }
    if (request && d.method === 'POST') change.confirmed = false;
    if (!('minutes' in change || 'automatic' in change || 'name' in change || 'store' in change))
      test.reset();
    set({ ...d, ...change });
    setDirty(true);
    fail('');
  }
  function submit(run: boolean) {
    fail('');
    if (!run && !d.name.trim()) {
      setEdit(true);
      return fail('API 이름을 입력하세요.');
    }
    const origin = d.url.match(/^https?:\/\/[^/?#]+/)?.[0];
    if (!origin) return fail('http:// 또는 https://로 시작하는 URL을 입력하세요.');
    if (!origins.data?.includes(origin)) return fail(errors.ORIGIN_NOT_ALLOWED);
    if (
      d.tokenRequest &&
      !origins.data.some((origin) => d.tokenRequest?.url.startsWith(origin + '/'))
    ) {
      setTab(1);
      return fail('허용 주소에 등록한 토큰 발급 URL을 입력하세요.');
    }
    if (d.method === 'POST' && !d.confirmed) {
      setTab(3);
      return fail('조회 전용 POST 요청인지 확인하세요.');
    }
    if (
      d.auth !== 'NONE' &&
      !d.secret &&
      (!d.id ||
        d.auth !== initial.auth ||
        d.url !== initial.url ||
        d.authKey !== initial.authKey ||
        JSON.stringify(d.tokenRequest) !== JSON.stringify(initial.tokenRequest))
    ) {
      setTab(1);
      return fail('인증 정보를 입력하세요.');
    }
    if (!d.minutes || d.minutes > 10080) return fail('점검 간격을 1분에서 7일 사이로 설정하세요.');
    if (d.kind !== 'NONE' && (!d.expected || (['JSON', 'XML'].includes(d.kind) && !d.path))) {
      setTab(4);
      return fail('검증 조건을 완성하세요.');
    }
    if (run) test.mutate(d);
    else save.mutate(false);
  }
  const permitted = isAdmin || menus?.some((m) => m.menuId === 'settings_projects' && m.canRead);
  return (
    <section className="studio-editor">
      <div className="studio-row studio-heading">
        {edit ? (
          <Input
            autoFocus
            maxLength={120}
            placeholder="API 이름"
            aria-label="API 이름"
            value={d.name}
            onChange={(e) => patch({ name: e.target.value })}
            onPressEnter={() => d.name.trim() && setEdit(false)}
          />
        ) : (
          <h2>{d.name}</h2>
        )}
        {!readOnly && !edit && (
          <button className="studio-link" aria-label="이름 수정" onClick={() => setEdit(true)}>
            <EditOutlined />
          </button>
        )}
        {!readOnly && d.id && (
          <>
            <button className="studio-link studio-right" disabled={busy} onClick={() => onCopy(d)}>
              <CopyOutlined /> 복사
            </button>
            <button
              className="studio-link"
              disabled={busy}
              aria-label="API 삭제"
              onClick={() => setRemove(true)}
            >
              <DeleteOutlined />
            </button>
          </>
        )}
      </div>
      {!readOnly && origins.data?.length === 0 && (
        <p className="studio-note">
          허용된 요청 주소가 없습니다.{' '}
          {permitted && (
            <Link to={'/settings/projects?' + new URLSearchParams({ project: scope.projectId })}>
              프로젝트 관리에서 설정
            </Link>
          )}
        </p>
      )}
      {origins.isError && <Alert type="error" title="허용 주소를 불러오지 못했습니다." />}
      <fieldset disabled={busy || readOnly}>
        <div className="studio-row studio-url">
          <Select
            value={d.method}
            aria-label="요청 방식"
            data-method={d.method}
            disabled={busy || readOnly}
            options={['GET', 'POST', 'HEAD'].map((value) => ({ value, label: value }))}
            onChange={(method) => {
              patch({
                method,
                body: method === 'POST' ? d.body : '',
                confirmed: false,
                kind: method === 'HEAD' ? 'NONE' : d.kind,
              });
              setTab(method === 'POST' ? 3 : 0);
            }}
          />
          <Input
            value={d.url}
            aria-label="요청 URL"
            placeholder="https://api.example.com/path"
            onChange={(e) => patch({ url: e.target.value.trim() })}
          />
          {!readOnly && (
            <Button
              intent="primary"
              loading={test.isPending}
              disabled={busy || !origins.data}
              aria-label="테스트 실행"
              icon={<PlayCircleOutlined />}
              onClick={() => submit(true)}
            >
              테스트 실행
            </Button>
          )}
        </div>
      </fieldset>
      <div className="studio-tabs">
        {['Params', '인증', 'Headers', 'Body', '응답 검증', '고급 설정'].map((v, i) => (
          <button key={v} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {v}
            {(i === 0 || i === 2) && (
              <small>
                {d[i === 0 ? 'params' : 'headers'].filter((x) => x.enabled).length || ''}
              </small>
            )}
            {i === 1 && d.auth !== 'NONE' && <CheckOutlined />}
          </button>
        ))}
      </div>
      <RequestFields
        d={d}
        patch={patch}
        tab={tab}
        disabled={busy || readOnly}
        origins={origins.data ?? []}
      />
      {error && <Alert type="error" title={error} />}
      <TestResult data={test.data} pending={test.isPending} d={d} readOnly={readOnly} />
      {warning && <p className="studio-note">{warning}</p>}
      {d.automatic && !enabled && (
        <p className="studio-note">인스턴스의 API 자동 점검이 꺼져 있어 수동으로만 실행됩니다.</p>
      )}
      <footer className="studio-row">
        <label>
          자동 점검{' '}
          <Switch
            size="small"
            aria-label="자동 점검"
            disabled={busy || readOnly || !!warning}
            checked={d.automatic}
            onChange={(automatic) => patch({ automatic })}
          />
        </label>
        {d.automatic && (
          <>
            <InputNumber
              aria-label="점검 간격"
              disabled={busy || readOnly}
              precision={0}
              min={1}
              max={10080 / unit}
              value={d.minutes / unit}
              onChange={(v) => patch({ minutes: (v ?? 0) * unit })}
            />
            <Select
              aria-label="주기 단위"
              disabled={busy || readOnly}
              value={unit}
              options={units}
              onChange={(value) => {
                patch({ minutes: Math.min(10080, Math.max(1, d.minutes / unit) * value) });
                setUnit(value);
              }}
            />
            마다
          </>
        )}
        {readOnly ? (
          <small className="studio-right">조회 전용</small>
        ) : (
          <>
            <Button
              className="studio-right"
              disabled={busy}
              onClick={() => {
                choose(d.id || null);
                set(initial);
                setUnit(interval(initial.minutes));
                setEdit(!initial.id);
                fail('');
                warn('');
                test.reset();
              }}
            >
              취소
            </Button>
            <Button
              intent="primary"
              loading={save.isPending && !remove}
              disabled={busy || !origins.data}
              onClick={() => submit(false)}
            >
              저장
            </Button>
          </>
        )}
      </footer>
      <Dialog
        compact
        open={remove}
        title="API 삭제"
        okText="삭제"
        okButtonProps={{ danger: true }}
        cancelText="취소"
        busy={save.isPending}
        onCancel={() => setRemove(false)}
        onOk={() => save.mutate(true)}
      >
        ‘{d.name}’ 점검을 중단하고 설정을 삭제합니다. 기존 점검 이력은 유지됩니다.
      </Dialog>
    </section>
  );
}

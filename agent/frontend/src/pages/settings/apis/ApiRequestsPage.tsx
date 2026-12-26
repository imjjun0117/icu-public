import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ServiceSettingsButton from '../../../components/checks/ServiceSettingsButton';
import { checkInterval } from '../../../utils/checkPresentation';
import { Alert, message } from 'antd';
import {
  EditOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlayCircleOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import { saveCheckSettings, type ApiCheck } from '../../../api';
import { DefaultService, ApiError, type ApiRequestConfig as Config } from '../../../generated';
import {
  Button,
  Input,
  Select,
  FactList,
  Switch,
  Dialog,
  InputNumber,
} from '../../../components/ui';
import { Loading, Failure } from '../../../components/QueryState';
import { httpCriteria, RequestFields, TestResult } from './RequestFields';
import { checkTypes } from '../../../components/checks/CheckLabel';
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
  codes: '200-299',
  kind: 'NONE',
  path: '',
  operator: '=',
  expected: '',
  timeout: 5,
  store: 'ALWAYS',
  automatic: false,
  minutes: 10,
};
const methodLabels: Record<string, string> = { FILE: '파일', DIRECTORY: '폴더' };
const errors: Record<string, string> = {
  INVALID_JSON: 'JSON 형식을 확인하세요.',
  ASSERTION_BODY_TRUNCATED: '응답이 32KB를 넘어 추가 조건을 확인할 수 없습니다.',
  TARGET_NOT_ALLOWED: '이 서버에서 허용한 경로나 주소인지 확인하세요.',
  MISSING_VARIABLE: '조회값을 입력하세요.',
  ORIGIN_NOT_ALLOWED:
    '이 인스턴스에서 허용되지 않은 주소입니다. 관리자에게 주소 등록을 요청하세요.',
  STALE_API: '점검이 이미 등록되었거나 변경됐습니다. 목록을 다시 불러오세요.',
  COLLECTOR_UPDATE_REQUIRED: '이 기능을 지원하는 Collector로 업데이트해 주세요.',
  COLLECTOR_DISCONNECTED: '인스턴스의 수집 연결을 확인하세요.',
  COLLECTOR_BUSY: '다른 점검을 실행 중입니다. 잠시 후 다시 시도하세요.',
  RESPONSE_TOO_LARGE: '응답이 1 MB를 초과했습니다.',
  REQUEST_TIMEOUT: '응답 제한 시간을 초과했습니다.',
  SECRET_REQUIRED: '저장된 인증 정보를 사용할 수 없습니다. 인증 탭에서 다시 입력하세요.',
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
function requestOrigin(url: string) {
  return url.match(/^https?:\/\/[^/?#]+/)?.[0];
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

type EditorProps = {
  scope: Scope;
  instanceName: string;
  check?: ApiCheck;
  enabled: boolean;
  setDirty: (dirty: boolean) => void;
  choose: (key: string | null) => void;
  cancel: () => void;
};

export default function CheckEditor(props: EditorProps) {
  const { check, scope } = props;
  const [copy, setCopy] = useState<Config>();
  const configured = check?.managed && check.check_method !== 'SDK';
  const configs = useQuery({
    queryKey: ['api-requests', scope.projectId, scope.instanceId],
    queryFn: () => DefaultService.listApiRequests(scope),
    enabled: !!configured,
    refetchOnWindowFocus: false,
  });
  const initial = !check
    ? blank
    : configured
      ? configs.data?.find((item) => item.id === check.check_id)
      : {
          ...blank,
          id: check.check_id,
          name: check.name,
          method: 'SDK',
          url: check.check_id,
          automatic: !!check.automatic_enabled,
          minutes: Math.ceil(checkInterval(check) / 60),
        };
  if (configured && configs.isPending) return <Loading />;
  if (!initial) return <Failure />;
  return (
    <Editor
      {...props}
      key={copy ? 'copy' : 'original'}
      initial={copy ?? initial}
      onCopy={(item) => {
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
        props.setDirty(true);
      }}
    />
  );
}

function Editor({
  scope,
  instanceName,
  initial,
  enabled,
  setDirty,
  choose,
  onCopy,
  cancel,
  check,
}: EditorProps & { initial: Config; onCopy: (item: Config) => void }) {
  const [used, setUsed] = useState(check?.monitoring_enabled !== false);
  const [d, set] = useState(initial);
  const sdk = d.method === 'SDK';
  const local = ['FILE', 'DIRECTORY', 'TCP'].includes(d.method);
  const tcp = d.method === 'TCP';
  const incomplete = d.url.includes('{{') || d.body.includes('{{');
  const origin = requestOrigin(d.url);
  const canReuseSecret =
    !!d.id &&
    !!origin?.startsWith('https://') &&
    origin === requestOrigin(initial.url) &&
    d.auth === initial.auth &&
    d.authKey === initial.authKey &&
    JSON.stringify(d.tokenRequest) === JSON.stringify(initial.tokenRequest);
  const [unit, setUnit] = useState(interval(initial.minutes));
  const [edit, setEdit] = useState(!initial.id);
  const [tab, setTab] = useState(initial.method === 'POST' ? 3 : 0);
  const [remove, setRemove] = useState(false);
  const [warning, warn] = useState('');
  const [error, fail] = useState('');
  const client = useQueryClient();
  const origins = useQuery({
    queryKey: ['api-origins', scope.projectId, scope.instanceId],
    queryFn: () => DefaultService.getApiOrigins(scope),
    enabled: !sdk && !local,
  });
  const blocked = !sdk && !local && !!origin && origins.isSuccess && !origins.data.includes(origin);
  const test = useMutation({
    mutationFn: (value: Config) => DefaultService.testApiRequest({ ...scope, requestBody: value }),
    onError: (e) => fail(errorText(e)),
    gcTime: 0,
  });
  const save = useMutation({
    mutationKey: ['save-check', scope.projectId, scope.instanceId],
    mutationFn: async (deleting: boolean) => {
      if (sdk && check) {
        await saveCheckSettings(check, {
          monitoringEnabled: used,
          automaticEnabled: d.automatic,
          checkIntervalSeconds: d.minutes * 60,
        });
        return d;
      }
      if (deleting) {
        await DefaultService.deleteApiRequest({ ...scope, checkId: d.id, revision: d.revision });
        return null;
      }
      return DefaultService.saveApiRequest({ ...scope, requestBody: d });
    },
    onSuccess: async (value) => {
      const key = ['api-requests', scope.projectId, scope.instanceId];
      await client.cancelQueries({ queryKey: key });
      client.removeQueries({ queryKey: key });
      choose(value?.id ?? null);
      void client.invalidateQueries({ queryKey: ['dashboard'] });
      void client.invalidateQueries({ queryKey: ['api-checks'] });
      void message.success(value ? '점검을 저장했습니다.' : '점검을 삭제했습니다.');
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
      return fail('점검 이름을 입력하세요.');
    }
    if (local || sdk) {
      if (!d.minutes || d.minutes > 10080)
        return fail('점검 간격을 1분에서 7일 사이로 설정하세요.');
      if (
        tcp &&
        (!/^[a-zA-Z0-9._-]+:[1-9][0-9]{0,4}$/.test(d.url) || Number(d.url.split(':')[1]) > 65535)
      )
        return fail('주소와 포트를 확인하세요.');
      if (local && !d.url.trim()) return fail('서버의 전체 경로를 입력하세요.');
      if (run) test.mutate(d);
      else save.mutate(false);
      return;
    }
    if (incomplete && (run || d.automatic)) {
      if (d.body.includes('{{')) setTab(3);
      return fail(errors.MISSING_VARIABLE);
    }
    if (!origin) return fail('http:// 또는 https://로 시작하는 URL을 입력하세요.');
    if (!origins.data || origins.isError || blocked) return;
    if (
      d.tokenRequest &&
      !origins.data.some((origin) => d.tokenRequest?.url.startsWith(origin + '/'))
    ) {
      setTab(1);
      return fail('토큰 발급 주소가 허용되지 않았습니다. 관리자에게 주소 등록을 요청하세요.');
    }
    if (d.method === 'POST' && d.body && !incomplete) {
      const mime =
        d.headers.find((h) => h.enabled && h.key.toLowerCase() === 'content-type')?.value ??
        'application/json';
      if (mime.startsWith('application/json')) {
        try {
          JSON.parse(d.body);
        } catch {
          setTab(3);
          return fail(errors.INVALID_JSON);
        }
      }
    }
    if (d.method === 'POST' && !d.confirmed) {
      setTab(3);
      return fail('조회 전용 POST 요청인지 확인하세요.');
    }
    if (d.auth !== 'NONE' && !d.secret?.trim() && !canReuseSecret) {
      setTab(1);
      return fail('인증 정보를 입력하세요.');
    }
    if (!d.minutes || d.minutes > 10080) return fail('점검 간격을 1분에서 7일 사이로 설정하세요.');
    if (
      [d, ...(d.assertions ?? [])].some(
        (rule) =>
          rule.kind !== 'NONE' &&
          ((!rule.expected && rule.operator !== 'EXISTS') ||
            (['JSON', 'XML'].includes(rule.kind) && !rule.path)),
      )
    ) {
      setTab(4);
      return fail('검증 조건을 완성하세요.');
    }
    if (run) test.mutate(d);
    else save.mutate(false);
  }
  return (
    <section className="studio-editor" data-sdk={sdk}>
      <div className="studio-row studio-heading">
        {!d.id && (
          <Select
            className="check-type"
            aria-label="점검 종류"
            options={checkTypes.filter((type) => type.value !== 'SDK')}
            optionRender={({ data }) => (
              <>
                {data.icon} {data.label}
              </>
            )}
            disabled={busy}
            value={local || sdk ? d.method : 'HTTP'}
            onChange={(type) => {
              setUnit(1);
              set({ ...blank, name: d.name, method: type === 'HTTP' ? 'GET' : type });
              setTab(0);
              setDirty(true);
              fail('');
              warn('');
              test.reset();
            }}
          />
        )}
        {edit ? (
          <Input
            autoFocus
            maxLength={120}
            placeholder="점검 이름"
            aria-label="점검 이름"
            value={d.name}
            onChange={(e) => patch({ name: e.target.value })}
            onPressEnter={() => d.name.trim() && setEdit(false)}
          />
        ) : (
          <h2>{d.name}</h2>
        )}
        {!edit && !sdk && (
          <button className="studio-link" aria-label="이름 수정" onClick={() => setEdit(true)}>
            <EditOutlined />
          </button>
        )}
        {check?.category === 'API' && d.id && <ServiceSettingsButton check={check} />}
        {d.id && !sdk && (
          <>
            <button className="studio-link studio-right" disabled={busy} onClick={() => onCopy(d)}>
              <CopyOutlined /> 복사
            </button>
            <button
              className="studio-link"
              disabled={busy}
              aria-label="점검 삭제"
              onClick={() => setRemove(true)}
            >
              <DeleteOutlined />
            </button>
          </>
        )}
      </div>
      {!local && !sdk && origins.isError && (
        <Alert type="error" title="허용 주소를 불러오지 못했습니다." />
      )}
      {sdk ? (
        <FactList
          items={[
            ['점검 유형', '프로젝트 전용'],
            ['실행 위치', instanceName],
            [
              '점검 사용',
              <Switch
                aria-label="점검 사용"
                disabled={busy}
                checked={used}
                onChange={(v) => {
                  setUsed(v);
                  setDirty(true);
                }}
              />,
            ],
          ]}
        />
      ) : local ? (
        <fieldset className="local-check" disabled={busy}>
          <label>
            {tcp ? '주소와 포트' : '전체 경로'}
            <Input
              aria-label={tcp ? '주소와 포트' : '전체 경로'}
              value={d.url}
              maxLength={1024}
              placeholder={
                tcp
                  ? 'mail.example.com:587'
                  : d.method === 'FILE'
                    ? '/logs/app.log'
                    : '/data/uploads'
              }
              onChange={(event) => patch({ url: event.target.value })}
            />
          </label>
          {tcp ? (
            <label>
              제한 시간(초)
              <InputNumber
                aria-label="제한 시간(초)"
                min={1}
                max={30}
                precision={0}
                value={d.timeout}
                onChange={(value) => patch({ timeout: value ?? 5 })}
              />
            </label>
          ) : (
            <label>
              최근 갱신(분)
              <InputNumber
                aria-label="최근 갱신(분)"
                min={1}
                max={10080}
                precision={0}
                placeholder="확인 안 함"
                value={d.expected ? Number(d.expected) : null}
                onChange={(value) => patch({ expected: value == null ? '' : String(value) })}
              />
            </label>
          )}
          <Button loading={test.isPending} disabled={busy} onClick={() => submit(true)}>
            테스트
          </Button>
          <div className="studio-criteria">
            <span>정상 기준</span>
            {tcp
              ? `${d.timeout}초 안에 TCP 연결 성공`
              : `${methodLabels[d.method]} 읽기 가능${d.expected ? ' · 최근 ' + period(Number(d.expected)) + ' 이내 수정' : ''}`}
          </div>
          {test.data && (
            <p role="status" data-state={test.data.status}>
              {test.data.message} · {test.data.duration_ms} ms
            </p>
          )}
        </fieldset>
      ) : (
        <>
          <fieldset disabled={busy}>
            <div className="studio-row studio-url">
              <Select
                value={d.method}
                aria-label="요청 방식"
                data-method={d.method}
                disabled={busy}
                options={['GET', 'POST', 'HEAD'].map((value) => ({ value, label: value }))}
                onChange={(method) => {
                  patch({
                    method,
                    body: method === 'POST' ? d.body : '',
                    auth: method !== 'POST' && d.auth === 'FORM' ? 'NONE' : d.auth,
                    confirmed: false,
                    kind: method === 'HEAD' ? 'NONE' : d.kind,
                    assertions: method === 'HEAD' ? [] : d.assertions,
                  });
                  setTab(method === 'POST' ? 3 : 0);
                }}
              />
              <Input
                value={d.url}
                aria-label="요청 URL"
                aria-invalid={blocked}
                aria-describedby={blocked ? 'api-origin-warning' : undefined}
                placeholder="https://api.example.com/path"
                onChange={(e) => patch({ url: e.target.value.trim() })}
              />
              {
                <Button
                  intent="primary"
                  loading={test.isPending}
                  disabled={busy || !origins.isSuccess || blocked}
                  aria-label="테스트"
                  icon={<PlayCircleOutlined />}
                  onClick={() => submit(true)}
                >
                  테스트
                </Button>
              }
            </div>
          </fieldset>
          {blocked && (
            <Alert
              id="api-origin-warning"
              className="studio-origin-warning"
              type="warning"
              showIcon
              title={
                <>
                  {errors.ORIGIN_NOT_ALLOWED} {!origin.includes('@') && <strong>{origin}</strong>}
                </>
              }
            />
          )}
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
            canReuseSecret={canReuseSecret}
            patch={patch}
            tab={tab}
            disabled={busy}
            origins={origins.data ?? []}
          />
          <div className="studio-criteria">
            <span>정상 기준</span>
            <button className="studio-link" onClick={() => setTab(4)} title="응답 검증 열기">
              {httpCriteria(d)}
              {d.assertions?.length ? ' 외 ' + d.assertions.length + '개' : ''}
            </button>
          </div>
          <TestResult
            addCondition={(rule) => {
              patch(d.kind === 'NONE' ? rule : { assertions: [...(d.assertions ?? []), rule] });
              setTab(4);
            }}
            data={test.data}
            pending={test.isPending}
            d={d}
          />
        </>
      )}
      {error && <Alert type="error" title={error} />}
      {warning && <p className="studio-note">{warning}</p>}
      {d.automatic && !enabled && !local && check?.category !== 'INTERNAL' && (
        <p className="studio-note">인스턴스의 API 자동 점검이 꺼져 있어 수동으로만 실행됩니다.</p>
      )}
      <footer className="studio-row">
        <label>
          자동 점검{' '}
          <Switch
            size="small"
            aria-label="자동 점검"
            disabled={busy || !!warning || incomplete || (sdk && !used)}
            checked={d.automatic}
            onChange={(automatic) => patch({ automatic })}
          />
        </label>
        {d.automatic && (
          <>
            <InputNumber
              aria-label="점검 간격"
              disabled={busy}
              precision={0}
              min={1}
              max={10080 / unit}
              value={d.minutes / unit}
              onChange={(v) => patch({ minutes: (v ?? 0) * unit })}
            />
            <Select
              aria-label="주기 단위"
              disabled={busy}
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
        <>
          <Button className="studio-right" disabled={busy} onClick={cancel}>
            취소
          </Button>
          <Button
            intent="primary"
            loading={save.isPending && !remove}
            disabled={busy || (!local && !sdk && (!origins.isSuccess || blocked))}
            onClick={() => submit(false)}
          >
            저장
          </Button>
        </>
      </footer>
      <Dialog
        compact
        open={remove}
        title="점검 삭제"
        okText="삭제"
        okButtonProps={{ danger: true }}
        cancelText="취소"
        busy={save.isPending}
        onCancel={() => setRemove(false)}
        onOk={() => save.mutate(true)}
      >
        ‘{d.name}’ 점검과 연결된 장애 규칙을 중지합니다. 설정과 응답 본문은 삭제되고 점검 이력은
        남습니다.
      </Dialog>
    </section>
  );
}

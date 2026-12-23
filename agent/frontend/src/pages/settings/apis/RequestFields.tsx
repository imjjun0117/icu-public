import { useState } from 'react';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloseOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import type {
  ApiRequestConfig as Config,
  ApiTestResult,
  ApiPair,
  ApiAssertion,
} from '../../../generated';
import { Button, Checkbox, Input, InputNumber, Select } from '../../../components/ui';
import { Loading } from '../../../components/QueryState';

const choices = (pairs: Record<string, string>) =>
  Object.entries(pairs).map(([value, label]) => ({ value, label }));
const auth = choices({
  NONE: '없음',
  KEY: 'API Key',
  QUERY: 'API Key · Query',
  FORM: 'API Key · Form',
  BEARER: 'Bearer Token',
  BASIC: 'Basic Auth',
  SIGNED: '사전 토큰 발급',
});
const kinds = choices({
  NONE: '사용 안 함',
  JSON: 'JSON',
  XML: 'XML',
  CONTAINS: '문자열 포함',
  EXCLUDES: '문자열 미포함',
});
const storage = choices({
  NEVER: '저장 안 함',
  FAILED: '실패 시 7일',
  ALWAYS: '정상 최신 1건 · 실패 7일',
});
const empty: ApiPair = { key: '', value: '', enabled: false };

export function httpCriteria(d: Config) {
  const codes = d.codes ?? String(d.code);
  const status = codes
    ? 'HTTP ' + codes.replaceAll('-', '~').replaceAll(',', ' 또는 ')
    : '상태 코드 미입력';
  if (d.kind === 'NONE') return status;
  const kind = kinds.find((k) => k.value === d.kind)?.label;
  if (d.kind !== 'JSON' && d.kind !== 'XML') return status + ' · ' + kind;
  const comparison =
    d.operator === 'EXISTS' ? '값 있음' : d.operator + ' ' + (d.expected || '기대값 미입력');
  return `${status} · ${kind} ${d.path || '경로 미입력'} ${comparison}`;
}

const formType = 'application/x-www-form-urlencoded';
const formats = choices({
  '': '없음',
  'application/json': 'JSON',
  'text/plain': 'Text',
  'application/xml': 'XML',
  [formType]: 'Form URL Encoded',
});
function withType(d: Config, type: string) {
  const headers = d.headers.filter((h) => h.key.toLowerCase() !== 'content-type');
  if (type) headers.push({ enabled: true, key: 'Content-Type', value: type });
  return headers;
}
function PostBody({ d, patch }: { d: Config; patch: (change: Partial<Config>) => void }) {
  const type =
    d.headers
      .find((h) => h.enabled && h.key.toLowerCase() === 'content-type')
      ?.value.split(';')[0]
      .trim()
      .toLowerCase() ?? (d.body ? 'application/json' : '');
  let formatted = '';
  if (type === 'application/json' && d.body) {
    try {
      formatted = JSON.stringify(JSON.parse(d.body), null, 2);
    } catch {
      formatted = '';
    }
  }
  return (
    <>
      <div className="studio-row">
        <Select
          aria-label="본문 형식"
          value={type}
          options={formats}
          onChange={(value) => {
            if (value === type) return;
            const clearFormAuth = d.auth === 'FORM' && value !== formType;
            if (
              clearFormAuth &&
              !window.confirm(
                '이 형식에서는 폼 인증을 사용할 수 없습니다. 인증을 해제하고 본문 형식을 바꿀까요?',
              )
            )
              return;
            if (!value && d.body && !window.confirm('입력한 본문을 지울까요?')) return;
            patch({
              headers: withType(d, value),
              body: value ? d.body : '',
              ...(clearFormAuth ? { auth: 'NONE', secret: '' } : {}),
            });
          }}
        />
        {type === 'application/json' && (
          <Button disabled={!formatted} onClick={() => patch({ body: formatted })}>
            JSON 정렬
          </Button>
        )}
        {type === 'application/json' && d.body && !formatted && (
          <span role="alert">JSON 형식을 확인하세요.</span>
        )}
      </div>
      {type === formType ? (
        <FormBody body={d.body} change={(body) => patch({ body })} />
      ) : (
        type && (
          <Input.TextArea
            rows={5}
            aria-label="요청 본문"
            placeholder="요청 본문 입력"
            value={d.body}
            onChange={(e) => patch({ body: e.target.value })}
          />
        )
      )}
    </>
  );
}
function FormBody({ body, change }: { body: string; change: (value: string) => void }) {
  const rows = Array.from(new URLSearchParams(body));
  function update(next: string[][]) {
    // 다른 행을 수정해도 미입력 변수는 서버가 인식할 수 있게 그대로 둔다.
    change(new URLSearchParams(next).toString().replace(/%7B%7B([^&=]*?)%7D%7D/g, '{{$1}}'));
  }
  return (
    <table className="studio-form-body" aria-label="폼 데이터">
      <thead>
        <tr>
          <th scope="col">키</th>
          <th scope="col">값</th>
          <th scope="col" aria-label="삭제" />
        </tr>
      </thead>
      <tbody>
        {[...rows, ['', '']].map(([key, value], i) => (
          <tr key={i}>
            <td>
              <input
                aria-label={'폼 키 ' + (i + 1)}
                placeholder={i === rows.length ? '새 키 입력' : '키 입력'}
                value={key}
                onChange={(e) => {
                  rows[i] = [e.target.value, value];
                  update(rows);
                }}
              />
            </td>
            <td>
              <input
                aria-label={'폼 값 ' + (i + 1)}
                placeholder="값 입력"
                value={value}
                onFocus={(e) => {
                  if (/^\{\{[^{}]+\}\}$/.test(value)) e.target.select();
                }}
                onChange={(e) => {
                  rows[i] = [key, e.target.value];
                  update(rows);
                }}
              />
            </td>
            <td>
              {i < rows.length && (
                <button
                  className="studio-link"
                  aria-label={'폼 행 삭제 ' + (i + 1)}
                  onClick={() => update(rows.filter((_, j) => j !== i))}
                >
                  <CloseOutlined />
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RequestFields({
  d,
  canReuseSecret,
  patch,
  tab,
  disabled,
  origins,
}: {
  d: Config;
  canReuseSecret: boolean;
  patch: (p: Partial<Config>) => void;
  tab: number;
  disabled: boolean;
  origins: string[];
}) {
  const token = d.tokenRequest;
  const k = tab === 0 ? 'params' : 'headers';
  const rows = d[k];
  function update(i: number, value: Partial<ApiPair>) {
    const next = [...rows];
    next[i] = { ...(next[i] ?? { ...empty, enabled: true }), ...value };
    patch({ [k]: next });
  }
  return (
    <fieldset disabled={disabled} className="studio-fields">
      {(tab === 0 || tab === 2) && (
        <>
          <table aria-label={tab === 0 ? '쿼리 파라미터' : '요청 헤더'}>
            <thead>
              <tr>
                <th aria-label="사용" />
                <th>키</th>
                <th>값</th>
                {!disabled && <th aria-label="삭제" />}
              </tr>
            </thead>
            <tbody>
              {disabled && !rows.length && (
                <tr>
                  <td colSpan={3}>
                    {tab === 0 ? '쿼리 파라미터가 없습니다.' : '추가한 헤더가 없습니다.'}
                  </td>
                </tr>
              )}
              {(disabled ? rows : [...rows, empty]).map((pair, i) => (
                <tr key={i}>
                  <td>
                    {i === rows.length ? (
                      <button
                        type="button"
                        className="studio-link"
                        aria-label={tab === 0 ? '파라미터 추가' : '헤더 추가'}
                        onClick={(event) =>
                          event.currentTarget.closest('tr')?.querySelector('input')?.focus()
                        }
                      >
                        <PlusOutlined />
                      </button>
                    ) : (
                      <Checkbox
                        aria-label={i + 1 + '행 사용'}
                        disabled={disabled}
                        checked={pair.enabled}
                        onChange={(e) => update(i, { enabled: e.target.checked })}
                      />
                    )}
                  </td>
                  <td>
                    {disabled ? (
                      pair.key
                    ) : (
                      <input
                        aria-label={i + 1 + '행 키'}
                        placeholder={i === rows.length ? '새 키 입력' : '키 입력'}
                        value={pair.key}
                        onChange={(e) => update(i, { key: e.target.value })}
                      />
                    )}
                  </td>
                  <td>
                    {disabled ? (
                      pair.value
                    ) : (
                      <input
                        aria-label={i + 1 + '행 값'}
                        placeholder="값 입력"
                        value={pair.value}
                        onChange={(e) => update(i, { value: e.target.value })}
                      />
                    )}
                  </td>
                  {!disabled && (
                    <td>
                      {i < rows.length && (
                        <button
                          aria-label={i + 1 + '행 삭제'}
                          className="studio-link"
                          onClick={() => patch({ [k]: rows.filter((_, index) => index !== i) })}
                        >
                          <CloseOutlined />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {tab === 2 && !disabled && <p>API 키와 토큰은 인증 탭에서 입력하세요.</p>}
        </>
      )}
      {tab === 1 && (
        <>
          <div className="studio-grid">
            <label>
              인증 방식
              <Select
                aria-label="인증 방식"
                disabled={disabled}
                value={d.auth}
                options={auth.filter((a) => a.value !== 'FORM' || d.method === 'POST')}
                onChange={(value) =>
                  patch({
                    auth: value,
                    ...(value === 'FORM' ? { headers: withType(d, formType) } : {}),
                    secret: '',
                    tokenRequest:
                      value === 'SIGNED'
                        ? {
                            url: '',
                            path: '$.access_token',
                            body: '{}',
                            signingText: '{{body}}',
                            authorization: 'HMAC {{signature}}',
                          }
                        : undefined,
                  })
                }
              />
            </label>
            {['KEY', 'QUERY', 'FORM'].includes(d.auth) && (
              <label>
                {d.auth === 'KEY' ? '헤더 이름' : '키 이름'}
                <Input value={d.authKey} onChange={(e) => patch({ authKey: e.target.value })} />
              </label>
            )}
            {d.auth !== 'NONE' && (
              <label>
                {d.auth === 'BASIC'
                  ? '아이디:비밀번호'
                  : token
                    ? '서명 키 (HMAC-SHA256)'
                    : '인증 정보'}
                <Input.Password
                  autoComplete="new-password"
                  visibilityToggle={false}
                  value={d.secret ?? ''}
                  placeholder={canReuseSecret ? '비워 두면 기존 값 유지' : '인증 정보 입력'}
                  onChange={(e) => patch({ secret: e.target.value })}
                />
              </label>
            )}
          </div>
          {token && (
            <>
              <p>점검 직전에 POST로 한 번 발급받아 이 요청의 Bearer 토큰으로 사용합니다.</p>
              <div className="studio-grid">
                <label style={{ gridColumn: '1 / -1' }}>
                  토큰 발급 URL
                  <Input
                    value={token.url}
                    placeholder="https://auth.example.com/token"
                    onChange={(e) => patch({ tokenRequest: { ...token, url: e.target.value } })}
                  />
                </label>
                <label>
                  발급 요청 본문 (JSON)
                  <Input.TextArea
                    rows={3}
                    value={token.body}
                    onChange={(e) => patch({ tokenRequest: { ...token, body: e.target.value } })}
                  />
                </label>
                <label>
                  서명할 문자열
                  <Input.TextArea
                    rows={3}
                    value={token.signingText}
                    onChange={(e) =>
                      patch({ tokenRequest: { ...token, signingText: e.target.value } })
                    }
                  />
                </label>
                <label>
                  Authorization 헤더
                  <Input
                    value={token.authorization}
                    onChange={(e) =>
                      patch({ tokenRequest: { ...token, authorization: e.target.value } })
                    }
                  />
                </label>
                <label>
                  토큰 응답 경로
                  <Input
                    value={token.path}
                    onChange={(e) => patch({ tokenRequest: { ...token, path: e.target.value } })}
                  />
                </label>
              </div>
              <p>
                {
                  '{{timestamp}} UTC 시각 · {{nonce}} UUID · {{body}} 요청 본문 · {{signature}} Base64 서명'
                }
              </p>
            </>
          )}
          {d.auth !== 'NONE' && <p>인증 정보는 이 API에만 사용하며 HTTPS로 전송합니다.</p>}
        </>
      )}
      {tab === 3 &&
        (d.method !== 'POST' ? (
          <p>{d.method} 요청에는 본문을 사용하지 않습니다.</p>
        ) : (
          <>
            <PostBody d={d} patch={patch} />
            <Checkbox
              className="studio-post-confirm"
              disabled={disabled}
              checked={d.confirmed}
              onChange={(e) => patch({ confirmed: e.target.checked })}
            >
              데이터를 변경하지 않는 조회용 POST 요청입니다.
            </Checkbox>
          </>
        ))}
      {tab === 4 && (
        <>
          <div className="studio-grid">
            <label>
              HTTP 상태 코드
              <Input
                disabled={disabled}
                placeholder="200 또는 200-299,304"
                value={d.codes ?? String(d.code)}
                onChange={(e) =>
                  patch({
                    codes: e.target.value.replace(/\s/g, ''),
                    code: Number(e.target.value.slice(0, 3)) || 200,
                  })
                }
              />
            </label>
            <p>
              모든 조건을 충족해야 정상입니다. 본문 조건을 여러 개 쓰려면 응답이 32 KB 이하여야
              합니다.
            </p>
          </div>
          {[d, ...(d.assertions ?? [])].map((rule, i) => {
            const extra = d.assertions ?? [];
            function change(value: Partial<ApiAssertion>) {
              if (!i) patch(value.kind === 'NONE' ? { ...value, assertions: [] } : value);
              else
                patch({
                  assertions: extra.map((item, j) => (j === i - 1 ? { ...item, ...value } : item)),
                });
            }
            return (
              <div key={i} className="studio-grid assertion-row">
                <label>
                  본문 검증
                  <Select
                    aria-label="본문 검증"
                    disabled={disabled || d.method === 'HEAD'}
                    options={i === 0 ? kinds : kinds.slice(1)}
                    value={rule.kind}
                    onChange={(kind) => change({ kind, operator: '=' })}
                  />
                </label>
                {['JSON', 'XML'].includes(rule.kind) && (
                  <>
                    <label>
                      응답 경로
                      <Input
                        value={rule.path}
                        placeholder={rule.kind === 'JSON' ? '$.data.code' : '/response/code'}
                        onChange={(e) => change({ path: e.target.value })}
                      />
                    </label>
                    <label>
                      비교 조건
                      <Select
                        aria-label="비교 조건"
                        disabled={disabled}
                        options={choices({
                          '=': '같음',
                          '>=': '이상',
                          '<=': '이하',
                          '>': '초과',
                          '<': '미만',
                          ...(rule.kind === 'JSON' ? { EXISTS: '값 있음' } : {}),
                        })}
                        value={rule.operator}
                        onChange={(operator) => change({ operator })}
                      />
                    </label>
                  </>
                )}
                {rule.kind !== 'NONE' && rule.operator !== 'EXISTS' && (
                  <label>
                    기대값
                    <Input
                      value={rule.expected}
                      onChange={(e) => change({ expected: e.target.value })}
                    />
                  </label>
                )}
                {i > 0 && (
                  <Button
                    intent="text"
                    onClick={() => patch({ assertions: extra.filter((_, j) => j !== i - 1) })}
                  >
                    조건 삭제
                  </Button>
                )}
              </div>
            );
          })}
          {d.kind !== 'NONE' && (d.assertions?.length ?? 0) < 15 && (
            <Button
              onClick={() =>
                patch({
                  assertions: [
                    ...(d.assertions ?? []),
                    { kind: 'JSON', path: '', operator: 'EXISTS', expected: '' },
                  ],
                })
              }
            >
              조건 추가
            </Button>
          )}
        </>
      )}
      {tab === 5 && (
        <>
          <div className="studio-grid">
            <label>
              제한 시간(초)
              <InputNumber
                disabled={disabled}
                min={1}
                max={30}
                precision={0}
                value={d.timeout}
                onChange={(v) => patch({ timeout: v ?? 5 })}
              />
            </label>
            <label>
              응답 본문 저장
              <Select
                disabled={disabled}
                value={d.store}
                options={storage}
                onChange={(store) => patch({ store })}
              />
            </label>
          </div>
          {d.store !== 'NEVER' && (
            <p>
              한 번에 최대 32 KB까지 보관합니다. 개인정보나 인증 정보가 포함된 응답은 저장하지
              마세요.
            </p>
          )}
          <p>허용 주소　{origins.join(', ') || '없음'}</p>
        </>
      )}
    </fieldset>
  );
}

function pretty(text: string) {
  try {
    const json = JSON.stringify(JSON.parse(text), null, 2);
    if (json.length > 65536) return text;
    return json.split('\n').map((line, index) => {
      const key = line.match(/^(\s*)("(?:\\.|[^"\\])*"):\s(.*)$/);
      if (!key) return <code key={index}>{line}</code>;
      return (
        <code key={index}>
          {key[1]}
          <em>{key[2]}</em>
          {': '}
          <i>{key[3]}</i>
        </code>
      );
    });
  } catch {
    return text;
  }
}

function pathsOf(text?: string | null) {
  if (!text) return [];
  const paths: string[] = [];
  function walk(value: unknown, path: string, depth: number) {
    if (depth > 32 || paths.length >= 200) return;
    if (Array.isArray(value)) {
      paths.push(path + '.length');
      if (value.length) walk(value[0], path + '.0', depth + 1);
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (/^[a-zA-Z0-9_-]+$/.test(key)) walk(child, path + '.' + key, depth + 1);
      }
    } else if (depth && value != null && value !== '***') paths.push(path);
  }
  try {
    walk(JSON.parse(text), '$', 0);
  } catch {
    return [];
  }
  return paths.map((path) => ({ value: path, label: path }));
}

export function TestResult({
  d,
  data,
  pending,
  addCondition,
}: {
  d: Config;
  data?: ApiTestResult;
  pending: boolean;
  addCondition: (rule: ApiAssertion) => void;
}) {
  const [headers, setHeaders] = useState(false);
  const paths = pathsOf(data?.http?.response_body);
  const http = data?.http;
  const checks = [
    {
      name: 'HTTP 상태 코드',
      ok: (d.codes ?? String(d.code)).split(',').some((range) => {
        const [min, max = min] = range.split('-').map(Number);
        return http?.status_code != null && http.status_code >= min && http.status_code <= max;
      }),
      note: '기대값 ' + (d.codes ?? d.code) + '　실제값 ' + http?.status_code,
    },
  ];
  if (data && d.kind !== 'NONE')
    checks.push({
      name: ['JSON', 'XML'].includes(d.kind)
        ? d.path
        : kinds.find((k) => k.value === d.kind)!.label,
      ok: data.matches?.[0] ?? data.valid === true,
      note: ['JSON', 'XML'].includes(d.kind)
        ? d.operator === 'EXISTS'
          ? '값 있음 · ' + (data.actual || '없음')
          : '기대값 ' + d.operator + ' ' + d.expected + '　실제값 ' + (data.actual || '없음')
        : d.expected,
    });
  if (data)
    d.assertions?.forEach((rule, i) =>
      checks.push({
        name: rule.path || kinds.find((k) => k.value === rule.kind)?.label || rule.kind,
        ok: data.matches?.[i + 1] === true,
        note: rule.operator === 'EXISTS' ? '값 있음' : rule.operator + ' ' + rule.expected,
      }),
    );
  return (
    <section className="studio-result" aria-live="polite">
      <div className="studio-row">
        <h3>테스트 결과</h3>
        {data && (
          <>
            <strong data-pass={checks[0].ok}>HTTP {http?.status_code}</strong>
            <small>{data.duration_ms.toLocaleString()} ms</small>
            <small>{http?.response_bytes?.toLocaleString()} B</small>
          </>
        )}
      </div>
      {pending ? (
        <Loading />
      ) : !data ? (
        <div className="studio-empty">테스트를 실행하면 응답을 확인할 수 있습니다.</div>
      ) : (
        <div className="studio-response">
          <div>
            <div className="studio-row">
              <button aria-pressed={!headers} onClick={() => setHeaders(false)}>
                응답 본문
              </button>
              <button aria-pressed={headers} onClick={() => setHeaders(true)}>
                Content-Type
              </button>
              {http?.response_body_truncated && (
                <small className="studio-right">앞 32 KB 표시</small>
              )}
            </div>
            {!headers && paths.length > 0 && (d.assertions?.length ?? 0) < 15 && (
              <Select
                aria-label="JSON 검증 경로 추가"
                placeholder="JSON 경로를 선택해 조건 추가"
                options={paths}
                showSearch
                onChange={(path) =>
                  addCondition({ kind: 'JSON', path, operator: 'EXISTS', expected: '' })
                }
              />
            )}
            <pre>
              {headers ? data.contentType || '미제공' : pretty(http?.response_body || '본문 없음')}
            </pre>
          </div>
          <div>
            <div className="studio-row">
              <b>응답 검증</b>
              <strong className="studio-right" data-pass={data.status === 'UP'}>
                {checks.filter((c) => c.ok).length} / {checks.length} 통과
              </strong>
            </div>
            {checks.map((c, i) => (
              <div className="studio-check" key={i}>
                <span data-pass={c.ok}>
                  {c.ok ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
                </span>
                <div>
                  {c.name}
                  <small>{c.note}</small>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

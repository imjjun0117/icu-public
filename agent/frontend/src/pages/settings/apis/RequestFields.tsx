import { useState } from 'react';
import { CheckCircleOutlined, CloseCircleOutlined, CloseOutlined } from '@ant-design/icons';
import type { ApiRequestConfig as Config, ApiTestResult, ApiPair } from '../../../generated';
import { Checkbox, Input, InputNumber, Select } from '../../../components/ui';
import { Loading } from '../../../components/QueryState';

const choices = (pairs: Record<string, string>) =>
  Object.entries(pairs).map(([value, label]) => ({ value, label }));
const auth = choices({
  NONE: '없음',
  KEY: 'API Key',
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
const storage = choices({ NEVER: '저장 안 함', FAILED: '실패 시', ALWAYS: '항상' });
const empty: ApiPair = { key: '', value: '', enabled: false };

export function RequestFields({
  d,
  patch,
  tab,
  disabled,
  origins,
}: {
  d: Config;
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
              {(disabled ? rows : [...rows, empty]).map((pair, i) => (
                <tr key={i}>
                  <td>
                    <Checkbox
                      aria-label={i + 1 + '행 사용'}
                      disabled={disabled || i === rows.length}
                      checked={pair.enabled}
                      onChange={(e) => update(i, { enabled: e.target.checked })}
                    />
                  </td>
                  <td>
                    {disabled ? (
                      pair.key
                    ) : (
                      <input
                        aria-label={i + 1 + '행 키'}
                        placeholder="키 입력"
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
          {tab === 2 && <p>API 키와 토큰은 인증 탭에서 입력하세요.</p>}
        </>
      )}
      {tab === 1 && (
        <>
          <div className="studio-grid">
            <label>
              인증 방식
              <Select
                disabled={disabled}
                value={d.auth}
                options={auth}
                onChange={(value) =>
                  patch({
                    auth: value,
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
            {d.auth === 'KEY' && (
              <label>
                헤더 이름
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
                  placeholder={d.id ? '비워 두면 기존 값 유지' : '인증 정보 입력'}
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
            <Input.TextArea
              rows={5}
              aria-label="요청 본문"
              placeholder="요청 본문 입력"
              value={d.body}
              onChange={(e) => patch({ body: e.target.value })}
            />
            <Checkbox
              disabled={disabled}
              checked={d.confirmed}
              onChange={(e) => patch({ confirmed: e.target.checked })}
            >
              데이터를 변경하지 않는 조회용 POST 요청입니다.
            </Checkbox>
          </>
        ))}
      {tab === 4 && (
        <div className="studio-grid">
          <label>
            HTTP 상태 코드
            <InputNumber
              disabled={disabled}
              min={100}
              max={599}
              precision={0}
              value={d.code}
              onChange={(v) => patch({ code: v ?? 200 })}
            />
          </label>
          <label>
            본문 검증
            <Select
              disabled={disabled || d.method === 'HEAD'}
              options={kinds}
              value={d.kind}
              onChange={(kind) => patch({ kind })}
            />
          </label>
          {['JSON', 'XML'].includes(d.kind) && (
            <>
              <label>
                응답 경로
                <Input
                  value={d.path}
                  placeholder={d.kind === 'JSON' ? '$.data.code' : '/response/code'}
                  onChange={(e) => patch({ path: e.target.value })}
                />
              </label>
              <label>
                비교 조건
                <Select
                  disabled={disabled}
                  options={choices({
                    '=': '같음',
                    '>=': '이상',
                    '<=': '이하',
                    '>': '초과',
                    '<': '미만',
                  })}
                  value={d.operator}
                  onChange={(operator) => patch({ operator })}
                />
              </label>
            </>
          )}
          {d.kind !== 'NONE' && (
            <label>
              기대값
              <Input value={d.expected} onChange={(e) => patch({ expected: e.target.value })} />
            </label>
          )}
        </div>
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
              최근 점검 본문을 최대 32 KB, 7일간 보관합니다. 개인정보나 인증 정보가 포함된 응답은
              저장하지 마세요.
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

export function TestResult({
  d,
  data,
  pending,
  readOnly,
}: {
  d: Config;
  data?: ApiTestResult;
  pending: boolean;
  readOnly: boolean;
}) {
  const [headers, setHeaders] = useState(false);
  if (readOnly) return null;
  const http = data?.http;
  const checks = [
    {
      name: 'HTTP 상태 코드',
      ok: http?.status_code === d.code,
      note: '기대값 ' + d.code + '　실제값 ' + http?.status_code,
    },
  ];
  if (data && d.kind !== 'NONE')
    checks.push({
      name: ['JSON', 'XML'].includes(d.kind)
        ? d.path
        : kinds.find((k) => k.value === d.kind)!.label,
      ok: data.valid,
      note: ['JSON', 'XML'].includes(d.kind)
        ? '기대값 ' + d.operator + ' ' + d.expected + '　실제값 ' + (data.actual || '없음')
        : d.expected,
    });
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

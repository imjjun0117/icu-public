import { TabButton, Button, Select } from '../../components/ui';
import { Alert, Typography } from 'antd';
import { useState } from 'react';
import { formatDateTime } from '../../utils/format';
import { scheduleLabel } from '../../utils/checkPresentation';
import { useQuery } from '@tanstack/react-query';
import { DefaultService } from '../../generated';
import type { ApiCheck } from '../../api';
import { usePermissions } from '../../components/PermissionContext';
import MetricChart from '../../components/charts/MetricChart';
import ServiceInfoCard from '../../components/checks/ServiceInfoCard';
import { checkName, checkOutcome } from '../../utils/checkPresentation';
export { checkName, checkOutcome };

const descriptions: Record<string, string> = {
  nice: 'NICE 사이트의 응답을 확인합니다. 실제 본인인증 절차가 성공하는지는 이 점검으로 확인할 수 없습니다.',
  smart:
    'SMART5는 특허 등급 평가 서비스입니다. 이 항목은 사이트 연결만 확인하며, 평가 요청을 생성하지 않습니다.',
  'smart5-grade':
    'SMART5에서 지정한 특허의 기존 등급 조회 응답을 확인합니다. 새 평가를 신청하지 않습니다.',
  'smartv-report':
    'SMART V는 특허 가치 평가 보고서 서비스입니다. 이미 발급된 평가번호로 보고서 상태와 상세 응답을 조회합니다.',
  popbill:
    '연동회원·파트너 잔액과 알림톡·SMS·LMS의 실제 과금 대상을 조회합니다. 예상 발송 건수는 유형별 과금 잔액으로 계산하며, 충전 이력은 연동회원 내역만 제공합니다. 실제 메시지는 발송하지 않습니다.',
  kipris: 'KIPRIS Plus에 오늘 날짜로 조회하고, 응답에 transferCount가 포함돼 있는지 확인합니다.',
  odcloud: '공공데이터포털 사업자 상태 API를 호출하고, 응답의 status_code가 OK인지 확인합니다.',
  'document-viewer': '문서 뷰어 서버가 응답하는지 확인합니다. 문서 변환 작업은 실행하지 않습니다.',
  'sms-provider':
    '문자 서비스 SMS 서버의 HTTPS 응답만 확인합니다. 계정 인증·문자 발송·잔액 조회를 확인하는 점검은 아닙니다. 잔액 조회 API 규격이 확인되기 전에는 잔액을 표시하지 않습니다.',
  'push-fcm':
    'FCM API 주소의 GET 응답을 확인합니다. 실제 푸시를 발송하지 않으며 계정 인증·POST 발송·앱 수신 성공은 확인하지 않습니다. 404 응답이면 기존 연동 주소를 확인해야 합니다.',
  'sns-facebook':
    '기존 DB에 저장된 페이지 ID와 인증값으로 최근 Facebook 게시물 1개를 읽습니다. 게시물이 없어도 올바른 목록 응답이면 정상이며, 게시물을 등록하거나 DB 수집 배치를 실행하지 않습니다.',
  'sns-instagram':
    '기존 DB의 인증값으로 현재 홈페이지에서 사용하는 Instagram 미디어 API를 조회합니다. 인증·권한·API 버전 오류는 받은 응답에서 확인할 수 있으며, 게시물을 등록하지 않습니다.',
  'sns-youtube':
    '기존 DB의 채널 ID와 API 키로 YouTube 채널 정보와 영상·구독자·조회수를 읽습니다. 비공개 구독자 수와 남은 API 할당량은 확인되지 않은 값으로 유지합니다.',
};

export function CheckStatus({ check }: { check: Pick<ApiCheck, 'status' | 'monitoring_enabled'> }) {
  const inactive = check.monitoring_enabled === false;
  return (
    <span className="api-status" data-state={inactive ? 'OFF' : check.status}>
      {inactive
        ? '미사용'
        : { UP: '정상', DOWN: '실패', WARN: '경고', UNKNOWN: '미수집' }[check.status]}
    </span>
  );
}

export default function ApiCheckDetail({
  check,
  run,
  running,
  waiting,
  timedOut,
  onEdit,
  toggleUsage,
  savingUsage,
}: {
  check: ApiCheck;
  run: () => void;
  running: boolean;
  waiting: boolean;
  timedOut: boolean;
  onEdit?: () => void;
  toggleUsage?: () => void;
  savingUsage?: boolean;
}) {
  const { canWrite } = usePermissions();
  const managed = check.managed ?? /^icu-[0-9a-f-]{36}$/.test(check.check_id);
  const { http } = check;
  const isHttp = !!http || ['GET', 'POST', 'HEAD'].includes(check.check_method ?? '');
  const name = checkName(check);
  const [request, setRequest] = useState(false);
  const inactive = check.monitoring_enabled === false;
  const [hours, setHours] = useState(24);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const samples = check.history ?? [];
  const end = Math.max(Date.now(), ...samples.map((h) => Date.parse(h.checked_at) || 0));
  const from = end - hours * 3600000;
  const history = samples.filter((h) => Date.parse(h.checked_at) >= from);
  const hasHistory = history.some((sample) => sample.duration_ms != null);
  const selected = history.find((h) => h.checked_at === selectedTime);
  const previous =
    selected && Date.parse(selected.checked_at) !== Date.parse(check.checked_at ?? '')
      ? selected
      : undefined;
  const empty =
    !check.checked_at &&
    !http &&
    !check.details &&
    !check.result_code &&
    !check.message &&
    !samples.length &&
    check.duration_ms == null;
  const body = request ? http?.request_body : http?.response_body;
  const [expected, ...conditions] = (
    http?.expected || (check.check_codes ? 'HTTP ' + check.check_codes : '—')
  ).split(' · ');
  const result =
    http?.status_code != null
      ? 'HTTP ' + http.status_code
      : check.result_code || check.message || '—';
  return (
    <section className="api-detail-panel" aria-label="점검 상세">
      <div className="api-actions">
        <h2>{name}</h2>
        {['nice', 'sms-provider', 'push-fcm'].includes(check.check_id) && <small>연결 확인</small>}
        <CheckStatus check={check} />

        {canWrite && (
          <div className="api-buttons">
            {onEdit && <Button onClick={onEdit}>수정</Button>}
            <Button
              intent="primary"
              loading={running}
              disabled={inactive || waiting || savingUsage}
              onClick={() => {
                setSelectedTime(null);
                setRequest(false);
                run();
              }}
            >
              실행
            </Button>
          </div>
        )}
      </div>
      {(isHttp || empty) && (
        <div className="api-url">
          {isHttp && (
            <>
              <b>{http?.method || check.check_method}</b>
              <code>{http?.url || check.check_url || '주소 미수집'}</code>
            </>
          )}
          <span>{scheduleLabel(check)}</span>
        </div>
      )}
      {inactive && (
        <Alert type="info" title="미사용 항목 · 점검 중지" description="마지막 점검 결과" />
      )}
      {waiting && <Alert type="info" title="테스트 결과를 기다리고 있습니다." />}
      {timedOut && (
        <Alert
          type="warning"
          title="아직 새 결과가 도착하지 않았습니다. 결과는 수집되는 대로 표시됩니다."
        />
      )}
      {empty && !isHttp ? (
        <div className="api-no-history">
          {inactive ? '저장된 점검 결과가 없습니다.' : '아직 실행한 점검이 없습니다.'}
        </div>
      ) : (
        <div className="api-split">
          <div className="api-chart">
            <dl>
              <div>
                <dt>{isHttp ? '정상 기준' : '점검 방식'}</dt>
                <dd className={!isHttp || expected.length > 14 ? 'long-value' : ''}>
                  {isHttp ? expected : scheduleLabel(check)}
                </dd>
              </div>
              <div>
                <dt>{isHttp ? '실제 응답' : '결과 코드'}</dt>
                <dd
                  className={
                    (check.status === 'DOWN' ? 'api-error ' : '') +
                    (result.length > 14 ? 'long-value' : '')
                  }
                >
                  {result}
                </dd>
              </div>
              <div>
                <dt>응답 시간</dt>
                <dd>
                  {check.duration_ms == null ? (
                    '—'
                  ) : (
                    <>
                      {check.duration_ms.toLocaleString('ko-KR')} <small>ms</small>
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt>마지막 점검</dt>
                <dd className="long-value">
                  {check.checked_at ? formatDateTime(check.checked_at, false) : '—'}
                </dd>
              </div>
            </dl>
            {conditions.length > 0 && <p className="api-conditions">{conditions.join(' · ')}</p>}
            {(isHttp || samples.length > 0) && (
              <>
                <div className="api-caption">
                  <h3>응답 시간</h3>
                  <small>ms</small>
                  {history.length === 100 && <small>최근 100건</small>}
                  {history.some((h) => h.status === 'DOWN' && h.duration_ms != null) && (
                    <span className="api-status" data-state="DOWN">
                      실패
                    </span>
                  )}
                  <Select
                    aria-label="응답 시간 조회 기간"
                    value={hours}
                    options={[1, 6, 24, 168].map((value) => ({
                      value,
                      label: value === 168 ? '최근 7일' : '최근 ' + value + '시간',
                    }))}
                    onChange={(value) => {
                      setHours(value);
                      setSelectedTime(null);
                    }}
                  />
                </div>
                {hasHistory ? (
                  <MetricChart
                    title={'최근 ' + hours + '시간 점검 응답 시간'}
                    points={history}
                    xKey="checked_at"
                    yKey="duration_ms"
                    unit="ms"
                    className="api-plot"
                    reference={{
                      from,
                      to: end,
                      limit: null,
                      intervals: [],
                      at: selected ? Date.parse(selected.checked_at) : undefined,
                      failures: history
                        .filter((h) => h.status === 'DOWN' && h.duration_ms != null)
                        .map((h) => Date.parse(h.checked_at)),
                    }}
                  />
                ) : (
                  <p className="api-note api-plot-empty">
                    {empty
                      ? '아직 실행한 점검이 없습니다.'
                      : '이 기간에 기록된 응답 시간이 없습니다.'}
                  </p>
                )}
              </>
            )}
          </div>
          <div className="api-bottom">
            {(isHttp || history.length > 0) && (
              <div className="api-history">
                <h3>점검 이력</h3>
                <div className="api-records">
                  <div className="api-record">
                    <span>점검 시각</span>
                    <span>결과</span>
                    <span>결과 코드</span>
                    <span>응답 시간</span>
                  </div>
                  {!history.length && <p className="api-note">점검 이력이 없습니다.</p>}
                  {history.map((h) => (
                    <button
                      type="button"
                      className="api-record"
                      key={h.checked_at}
                      title={formatDateTime(h.checked_at)}
                      aria-pressed={
                        selected
                          ? selected === h
                          : Date.parse(h.checked_at) === Date.parse(check.checked_at ?? '')
                      }
                      onClick={() => {
                        setSelectedTime(h.checked_at);
                        setRequest(false);
                      }}
                    >
                      <time dateTime={h.checked_at}>
                        {new Date(h.checked_at).toLocaleTimeString('ko-KR', {
                          hour12: false,
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </time>
                      <CheckStatus check={h} />
                      <span title={h.result_code ?? undefined}>
                        {h.result_code?.replace(/^HTTP_(\d{3})$/, '$1') || '—'}
                      </span>
                      <span>
                        {h.duration_ms == null
                          ? '—'
                          : h.duration_ms.toLocaleString('ko-KR') + ' ms'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="api-evidence">
              {previous ? (
                <div>
                  <div className="api-caption">
                    <h3>{formatDateTime(previous.checked_at)}</h3>
                    <Button intent="text" onClick={() => setSelectedTime(null)}>
                      최신 결과
                    </Button>
                  </div>
                  <CheckStatus check={previous} /> {previous.result_code}
                  {previous.message && previous.message !== previous.result_code && (
                    <p>{previous.message}</p>
                  )}
                  {managed && isHttp ? (
                    <HistoricalBody check={check} time={previous.checked_at} />
                  ) : (
                    http && (
                      <p className="api-note">
                        요청과 응답 원문은 최신 점검에서만 확인할 수 있습니다.
                      </p>
                    )
                  )}
                </div>
              ) : (
                <>
                  {isHttp ? (
                    <>
                      <div className="api-tabs">
                        <TabButton aria-pressed={!request} onClick={() => setRequest(false)}>
                          응답 원문
                        </TabButton>
                        <TabButton aria-pressed={request} onClick={() => setRequest(true)}>
                          요청 정보
                        </TabButton>
                        {body && (
                          <Typography.Text
                            className="api-copy"
                            aria-label={request ? '요청 본문 복사' : '응답 본문 복사'}
                            copyable={{ text: body, tooltips: ['복사', '복사됨'] }}
                          >
                            복사
                          </Typography.Text>
                        )}
                      </div>
                      {!http ? (
                        <p className="api-detail-note">
                          {empty
                            ? '실행 후 ' +
                              (request ? '요청 정보를' : '응답 원문을') +
                              ' 확인할 수 있습니다.'
                            : '이 실행에는 요청·응답 상세가 수집되지 않았습니다.'}
                        </p>
                      ) : request ? (
                        <>
                          <JsonBlock title="주소에 붙인 입력값" value={http.request_query} />
                          <JsonBlock title="요청 헤더" value={http.request_headers} />
                          <BodyBlock
                            title="요청 본문"
                            body={http.request_body}
                            truncated={http.request_body_truncated}
                            empty="요청 본문 없음"
                          />
                        </>
                      ) : (
                        <>
                          {http.status_code == null && <p>응답 코드를 받지 못함</p>}
                          <BodyBlock
                            title="응답 본문"
                            body={http.response_body}
                            truncated={http.response_body_truncated}
                            empty={
                              http.status_code == null
                                ? '수신한 응답 본문이 없습니다.'
                                : managed && http.response_body == null
                                  ? '저장된 응답 본문이 없습니다. 수정의 고급 설정에서 보관 방식을 확인하세요.'
                                  : '응답 본문이 비어 있거나 수신을 완료하지 못했습니다.'
                            }
                          />
                        </>
                      )}
                    </>
                  ) : (
                    !check.details && (
                      <p>
                        {check.category === 'INTERNAL'
                          ? check.message || '아직 점검 결과가 없습니다.'
                          : '이 실행에는 요청·응답 상세가 수집되지 않았습니다.'}
                      </p>
                    )
                  )}
                  {check.details && (
                    <BodyBlock
                      title="SDK 조회 결과"
                      body={JSON.stringify(check.details)}
                      empty="미수집"
                    />
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <ServiceInfoCard check={check} showServer={false} />
      <div className="api-more">
        <details>
          <summary>점검 설명</summary>
          <p>
            {check.service_profile?.description ||
              descriptions[check.check_id] ||
              '설정한 요청의 응답과 정상 판정 기준을 확인합니다.'}
          </p>
          {!empty && <p>{checkOutcome(check)}</p>}
          <p>
            {scheduleLabel(check)} ·{' '}
            {check.checked_at ? formatDateTime(check.checked_at) : '실행 기록 없음'}
          </p>
          <p>1,000 ms = 1초입니다. 선은 점검 결과를 연결하며 실시간 연속 측정값은 아닙니다.</p>
        </details>
        {http && !previous && (
          <details>
            <summary>요청·응답 상세 정보</summary>
            <p>
              제한 시간 · 연결{' '}
              {http.connect_timeout_ms == null ? '미수집' : http.connect_timeout_ms / 1000 + '초'} ·
              응답 {http.read_timeout_ms == null ? '미수집' : http.read_timeout_ms / 1000 + '초'}
            </p>
            <p>
              결과 코드 · {check.result_code ?? '미수집'} · 본문 크기{' '}
              {http.response_bytes == null
                ? '미수집'
                : http.response_bytes.toLocaleString('ko-KR') + ' bytes'}
            </p>
            <JsonBlock title="응답 헤더" value={http.response_headers} />
            <p>
              인증 정보는 가립니다. 응답 본문은 최대 {managed ? '32KB' : '4,096자'}까지 표시합니다.
            </p>
          </details>
        )}
        {canWrite && !managed && toggleUsage && (
          <details>
            <summary>사용 여부</summary>
            <p>사용 중지 시 자동·수동 점검과 장애 집계에서 제외됩니다. 기존 기록은 유지됩니다.</p>
            <Button
              disabled={savingUsage || running || waiting}
              onClick={toggleUsage}
              aria-label={name + (inactive ? ' 사용으로 전환' : ' 미사용으로 전환')}
            >
              {inactive ? '사용 재개' : '사용 중지'}
            </Button>
          </details>
        )}
      </div>
    </section>
  );
}

function JsonBlock({ title, value }: { title: string; value?: Record<string, string> }) {
  if (!value || Object.keys(value).length === 0) {
    return null;
  }
  return (
    <div className="api-code-block">
      <h4>{title}</h4>
      <pre tabIndex={0} aria-label={title}>
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

function BodyBlock({
  title,
  body,
  truncated,
  empty,
}: {
  title: string;
  body?: string | null;
  truncated?: boolean;
  empty: string;
}) {
  let display = body;
  try {
    if (body) {
      display = JSON.stringify(JSON.parse(body), null, 2);
    }
  } catch {
    /* JSON이 아니면 HTML로 실행하지 않고 원문 표시 */
  }
  return (
    <div className="api-code-block">
      <h4 className={title === '응답 본문' && !truncated ? 'visually-hidden' : undefined}>
        {title}
        {truncated && <span> · 일부만 표시</span>}
      </h4>
      {body ? (
        <pre tabIndex={0} aria-label={title}>
          {display}
        </pre>
      ) : (
        <p className="api-detail-note">{empty}</p>
      )}
    </div>
  );
}

function HistoricalBody({ check, time }: { check: ApiCheck; time: string }) {
  const scope = {
    projectId: check.project_id,
    instanceId: check.instance_id,
    checkId: check.check_id,
    checkedAt: time,
  };
  const response = useQuery({
    queryKey: ['check-response', scope],
    queryFn: () => DefaultService.getCheckResponse(scope),
    gcTime: 0,
  });
  if (response.isPending) return <p role="status">응답을 불러오는 중입니다.</p>;
  if (response.isError) return <p role="alert">응답 본문을 불러오지 못했습니다.</p>;
  return (
    <BodyBlock
      title="응답 본문"
      body={response.data.body ?? null}
      truncated={!!response.data.truncated}
      empty="보관된 응답 본문이 없습니다."
    />
  );
}

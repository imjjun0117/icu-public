import { Typography } from 'antd';
import { WarningOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { Surface } from '../../components/ui';
import ServiceInfoCard from '../../components/checks/ServiceInfoCard';
import type { Dashboard, DashboardStatusCause } from '../../generated';
import { formatCount, formatPercent } from '../../utils/format';
import { checkFailure, checkName } from '../../utils/checkPresentation';
import { formatTime } from './presentation';

export default function DashboardAlerts({
  data,
  project,
  instance,
}: {
  data: Dashboard;
  project: string;
  instance: string;
}) {
  const causes = (data.rule_matches ?? []).filter(
    (cause) => cause.project_id === project && cause.instance_id === instance,
  );
  const balances = (data.service_balances ?? []).filter(
    (item) => item.project_id === project && item.instance_id === instance,
  );
  const scope = new URLSearchParams({ project, instance });
  const failed = (data.status_causes ?? []).filter(
    (cause) =>
      cause.project_id === project &&
      cause.instance_id === instance &&
      cause.kind === 'CHECK' &&
      cause.check_category === 'API' &&
      cause.status === 'DOWN',
  );
  return (
    <>
      {data.failed_api_count > 0 && (
        <section className="dashboard-failures" aria-label="마지막 API 점검 실패">
          <Link
            className="failed-list"
            aria-label={`실패 API ${data.failed_api_count}개 목록`}
            to={`/api-monitoring?${scope}&status=DOWN&usage=used`}
            title="각 API의 마지막 점검 결과"
          >
            <WarningOutlined aria-hidden /> API 점검 실패 {formatCount(data.failed_api_count)}건
            <span className="visually-hidden">마지막 점검 기준</span>
          </Link>
          {failed.slice(0, 2).map((cause) => {
            const reason = causeReason(cause, false);
            return (
              <Link
                key={cause.subject_id}
                className="failed-check"
                to={causeLink(cause)}
                title={`${causeSubject(cause)} · ${reason} · ${formatTime(cause.observed_at)}`}
              >
                <b>{causeSubject(cause)}</b>
                <span className="visually-hidden">{reason}</span>
              </Link>
            );
          })}
        </section>
      )}
      {(causes.length > 0 || balances.length > 0) && (
        <div className="dashboard-priority-grid">
          {causes.length > 0 && (
            <Surface
              id="dashboard-issues"
              className="issue-panel"
              title={`확인 필요 ${causes.length}건`}
            >
              <div className="issue-scroll" role="region" tabIndex={0} aria-label="상태 이상 목록">
                {causes.map((cause, index) => (
                  <div
                    className="dashboard-issue-row"
                    data-status={cause.status}
                    key={`${cause.kind}-${cause.subject_id}-${index}`}
                  >
                    <Typography.Text
                      className="dashboard-issue-severity"
                      type={
                        cause.status === 'DOWN'
                          ? 'danger'
                          : cause.status === 'WARN'
                            ? 'warning'
                            : 'secondary'
                      }
                    >
                      {cause.status === 'DOWN'
                        ? '위험'
                        : cause.status === 'WARN'
                          ? '경고'
                          : '미수집'}
                    </Typography.Text>
                    <div>
                      <Link className="dashboard-issue-subject" to={causeLink(cause)}>
                        {causeSubject(cause)}
                      </Link>
                      <Typography.Paragraph type="secondary">
                        <span>{causeCategory(cause)}</span> · <span>{causeReason(cause)}</span>
                      </Typography.Paragraph>
                    </div>
                    <time title={formatTime(cause.observed_at)}>
                      {cause.observed_at
                        ? new Date(cause.observed_at).toLocaleTimeString('ko-KR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })
                        : '미수집'}
                    </time>
                  </div>
                ))}
              </div>
            </Surface>
          )}
          {balances.length > 0 && (
            <Surface className="dashboard-external-service" aria-label="선택 프로젝트 서비스 정보">
              {balances.map((check) => (
                <ServiceInfoCard
                  key={JSON.stringify([project, instance, check.check_id])}
                  check={check}
                  embedded
                  showServer={false}
                  action={
                    <Link
                      aria-label={check.name + ' 요청 기록'}
                      to={`/api-monitoring?${scope}&check=${encodeURIComponent(check.check_id)}`}
                    >
                      요청 기록
                    </Link>
                  }
                />
              ))}
            </Surface>
          )}
        </div>
      )}
    </>
  );
}

const metricNames: Record<string, string> = {
  SYSTEM_CPU: '시스템 CPU',
  JVM_HEAP: 'JVM Heap',
  PHYSICAL_MEMORY: '물리 메모리',
  DISK: '디스크',
  DB_POOL: 'DB 풀',
  CERTIFICATE_DAYS: '인증서 잔여일',
};
function causeReason(cause: DashboardStatusCause, includeSubject = true) {
  if (cause.kind === 'CERTIFICATE' && cause.result_code) {
    return `${cause.subject_name ?? '인증서'} · ${resultCode(cause.result_code)}`;
  }
  if (cause.kind === 'METRIC' || cause.kind === 'CERTIFICATE') {
    const value =
      cause.metric_key === 'CERTIFICATE_DAYS'
        ? `${cause.value}일`
        : formatPercent(cause.value ?? null);
    const warn =
      cause.metric_key === 'CERTIFICATE_DAYS'
        ? `${cause.warning_value}일`
        : formatPercent(cause.warning_value ?? null);
    const critical =
      cause.metric_key === 'CERTIFICATE_DAYS'
        ? `${cause.critical_value}일`
        : formatPercent(cause.critical_value ?? null);
    return `${metricNames[cause.metric_key ?? ''] ?? '지표'} ${value} (경고 ${warn}, 위험 ${critical})${cause.subject_name ? ` · ${cause.subject_name}` : ''}`;
  }
  if (cause.kind === 'CHECK') {
    const subject = includeSubject ? `${causeSubject(cause)} · ` : '';
    if (
      cause.check_category === 'API' &&
      cause.metric_key === 'API_LATENCY_MS' &&
      cause.value != null &&
      (!cause.result_code || cause.result_code === 'HTTP_ASSERTIONS_PASSED')
    ) {
      return `${includeSubject ? `${causeSubject(cause)} ` : ''}${cause.value}ms (경고 ${cause.warning_value}ms, 위험 ${cause.critical_value}ms)`;
    }
    return subject + resultCode(cause.result_code, cause.subject_id ?? '', true);
  }
  if (cause.kind === 'CLOCK_SKEW') {
    return 'Collector와 서버 시간 차이 감지';
  }
  if (cause.kind === 'PARTIAL_COLLECTION') {
    return '일부 항목 수집 실패';
  }
  if (cause.status === 'UNKNOWN') {
    return '아직 수집되지 않음';
  }
  if (!cause.result_code) {
    return cause.status === 'DOWN'
      ? '마지막 수집 이후 허용 시간 초과'
      : '수집이 일시적으로 지연되거나 누락됨';
  }
  return cause.status === 'DOWN'
    ? `수집 중단 · ${resultCode(cause.result_code)}`
    : `수집 일시 실패 · ${resultCode(cause.result_code)}`;
}
function resultCode(code?: string | null, checkId = '', isCheck = false) {
  const known: Record<string, string> = {
    ADDRESS_NOT_ALLOWED: '허용되지 않은 주소',
    ALLOWLIST_CONFIG_ERROR: '접속 허용 목록 설정 오류',
    AUTH_ERROR: 'Collector 인증 실패',
    REDIRECT_REJECTED: '리디렉션 거부',
    AGENT_TIMEOUT: '응답 시간 초과',
    AGENT_HTTP_ERROR: 'Collector HTTP 오류',
    IDENTITY_MISMATCH: 'Collector 식별 불일치',
    TLS_ERROR: 'TLS 연결 실패',
    DNS_ERROR: '호스트 이름 확인 실패',
    CONNECTION_ERROR: '연결 실패',
    TIMEOUT: '응답 시간 초과',
    CONNECTION_REFUSED: '연결 거부',
    HTTP_ERROR: 'HTTP 오류',
    AUTH_FAILED: '인증 실패',
    API_CHECK_ERROR: 'API 점검 실패',
    CERT_CHAIN_INVALID: '인증서 체인 오류',
    CERT_HOSTNAME_INVALID: '호스트 이름 불일치',
    CERT_SHA1_DETECTED: 'SHA-1 서명 감지',
    TLS_CHECK_FAILED: 'TLS 점검 실패',
  };
  return isCheck
    ? (code && known[code]) || checkFailure(code, checkId)
    : code
      ? (known[code] ?? '수집 결과 확인 필요')
      : '원인 코드 없음';
}
function causeCategory(cause: DashboardStatusCause) {
  return cause.kind === 'CHECK'
    ? cause.check_category === 'API'
      ? 'API 점검'
      : '내부 점검'
    : cause.kind === 'CERTIFICATE'
      ? 'SSL 인증서'
      : cause.kind === 'METRIC'
        ? '자원 사용량'
        : '서버 수집';
}
function causeSubject(cause: DashboardStatusCause) {
  if (cause.kind === 'METRIC') {
    return `${metricNames[cause.metric_key ?? ''] ?? causeCategory(cause)} 임계치 초과`;
  }
  return cause.kind === 'CHECK'
    ? checkName({ check_id: cause.subject_id ?? '', name: cause.subject_name ?? '점검' })
    : (cause.subject_name ?? causeCategory(cause));
}
function causeLink(cause: DashboardStatusCause) {
  return cause.kind === 'CHECK' && cause.check_category === 'API'
    ? `/api-monitoring?${new URLSearchParams({ project: cause.project_id, instance: cause.instance_id ?? '', check: cause.subject_id ?? '' })}`
    : cause.instance_id
      ? `/projects/${cause.project_id}/instances/${cause.instance_id}${cause.kind === 'CHECK' ? '?tab=internal-checks' : ''}`
      : cause.kind === 'CERTIFICATE'
        ? '/certificates'
        : `/projects/${cause.project_id}`;
}

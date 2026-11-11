// 인증서 점검 범위와 목록·상세를 공통 컨트롤로 구성
import { Alert } from 'antd';
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { Certificate } from '../generated';
import { checkCertificate, getCertificates, getDashboard } from '../api';
import type { DashboardStatusCause } from '../generated';
import { Button, FactList, Field, PageNavigation, Select, Surface } from '../components/ui';
import DetailPanel from '../components/DetailPanel';
import { Empty, Failure, Loading, RefreshFailure } from '../components/QueryState';
import StatusLabel, { statusLabels } from '../components/StatusLabel';
import { useManualRerunPolling } from '../hooks/useManualRerunPolling';
import { useProjectScope } from '../components/ProjectScope';
import { usePermissions } from '../components/PermissionContext';
import './certificates.css';

export default function CertificatesPage() {
  const { canWrite } = usePermissions();
  const { project: scopedProject } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const filters = {
    project: params.get('project') ?? scopedProject,
    status: params.get('status') ?? '',
    expiry: params.get('expiry') === 'soon' ? 'soon' : '',
  };
  const requestedPage = Number(params.get('page') ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['certificates', filters, page],
    queryFn: async () => {
      if (filters.expiry !== 'soon') {
        return getCertificates(filters, page - 1, 20);
      }
      // 대시보드와 같은 만료 규칙을 사용하고 TLS 통신 실패는 만료 대상으로 분류하지 않음
      const [result, dashboard] = await Promise.all([getCertificates(filters), getDashboard()]);
      const targets = expiringCertificateIds(dashboard.status_causes ?? []);
      const items = [...result.items];
      for (let next = 1; next * result.size < result.total; next++) {
        items.push(...(await getCertificates(filters, next)).items);
      }
      const matches = items.filter((item) => targets.has(String(item.certificate_target_id)));
      return {
        ...result,
        items: matches.slice((page - 1) * 20, page * 20),
        total: matches.length,
        size: 20,
      };
    },
    refetchInterval: 15_000,
  });
  const current = query.data?.items.find(
    (item) => String(item.certificate_target_id) === params.get('certificate'),
  );
  const polling = useManualRerunPolling(current?.checked_at, () => query.refetch());
  const recheck = useMutation({
    mutationFn: checkCertificate,
    onSuccess: () => {
      polling.start();
      void client.invalidateQueries({ queryKey: ['certificates'] });
    },
  });
  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set('project', filters.project);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    next.delete('page');
    next.delete('certificate');
    polling.reset();
    setParams(next);
  };
  const reset = () => {
    polling.reset();
    setParams(filters.project ? { project: filters.project } : {});
  };
  const choose = (certificate: Certificate) => {
    polling.reset();
    const next = new URLSearchParams(params);
    next.set('project', filters.project);
    next.set('certificate', String(certificate.certificate_target_id));
    setParams(next);
  };
  const close = () => {
    polling.reset();
    const next = new URLSearchParams(params);
    next.delete('certificate');
    setParams(next);
  };
  const certificates = query.data?.items ?? [];
  const filtered = Boolean(filters.status || filters.expiry);
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / (query.data?.size ?? 20)));

  useEffect(() => {
    if (query.data && page > pageCount) {
      const next = new URLSearchParams(params);
      next.set('page', String(pageCount));
      next.delete('certificate');
      setParams(next, { replace: true });
    }
  }, [query.data, page, pageCount, params, setParams]);

  return (
    <div className="monitor-certificates-page certificate-page">
      <Surface
        className="certificate-filter-panel"
        title="인증서 필터"
        bodyClassName="certificate-filter-fields"
      >
        <Field id="certificate-expiry-filter" label="만료 대상">
          <Select
            aria-label="만료 대상 필터"
            value={filters.expiry}
            onChange={(value) => updateFilter('expiry', value)}
            options={[
              { value: '', label: '전체 인증서' },
              { value: 'soon', label: '만료 예정 · 만료 인증서' },
            ]}
          />
        </Field>
        <Field id="certificate-status-filter" label="상태">
          <Select
            aria-label="상태 필터"
            value={filters.status}
            onChange={(value) => updateFilter('status', value)}
            options={[
              { value: '', label: '전체' },
              ...(['UP', 'WARN', 'DOWN', 'UNKNOWN'] as const).map((value) => ({
                value,
                label: statusLabels[value],
              })),
            ]}
          />
        </Field>
      </Surface>
      {recheck.isError && <Alert type="error" title="인증서 재검사에 실패했습니다." />}
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      <div className="certificate-workspace">
        <Surface
          className="certificate-list-panel"
          title="인증서 목록"
          action={
            filtered ? (
              <Button intent="text" onClick={reset}>
                필터 초기화
              </Button>
            ) : undefined
          }
        >
          {query.isPending ? (
            <Loading />
          ) : !query.data ? (
            <Failure />
          ) : certificates.length === 0 ? (
            <Empty>
              {filtered ? (
                <>
                  조건에 맞는 인증서가 없습니다.{' '}
                  <Button intent="text" onClick={reset}>
                    필터 초기화
                  </Button>
                </>
              ) : (
                <>등록된 인증서가 없습니다. </>
              )}
            </Empty>
          ) : (
            <table className="certificate-table" aria-label="인증서 목록">
              <colgroup>
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">호스트 / 프로젝트</th>
                  <th scope="col">만료</th>
                  <th scope="col">상태</th>
                </tr>
              </thead>
              <tbody>
                {certificates.map((certificate) => (
                  <tr
                    key={certificate.certificate_target_id}
                    aria-selected={
                      current?.certificate_target_id === certificate.certificate_target_id
                    }
                  >
                    <td>
                      <Button
                        intent="text"
                        aria-label={`${certificate.hostname}:${certificate.port}`}
                        onClick={() => choose(certificate)}
                      >
                        {certificate.hostname}
                        {certificate.port !== 443 && `:${certificate.port}`}
                      </Button>
                      <span className="certificate-project">{certificate.project_id}</span>
                    </td>
                    <td>
                      {certificate.days_remaining == null ? '—' : `${certificate.days_remaining}일`}
                    </td>
                    <td>
                      <StatusLabel plain status={certificate.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pageCount > 1 && (
            <PageNavigation
              page={page}
              pageCount={pageCount}
              label="인증서 페이지 이동"
              onChange={(value) => {
                const next = new URLSearchParams(params);
                next.set('page', String(value));
                next.delete('certificate');
                polling.reset();
                setParams(next);
              }}
            />
          )}
        </Surface>
        {current ? (
          <DetailPanel
            className="certificate-detail-panel"
            open
            title="SSL 인증서 상세"
            size={640}
            closable={false}
            extra={
              <Button intent="text" onClick={close}>
                상세 닫기 ×
              </Button>
            }
            onClose={close}
          >
            <h2>
              {current.hostname}:{current.port}
            </h2>
            <div className="certificate-result">
              <StatusLabel plain status={current.status} />
              <span title={certificateOutcome(current)}>
                최근 검사 {time(current.checked_at, true)}
              </span>
            </div>
            <div className="certificate-recheck">
              {canWrite && (
                <Button
                  intent="text"
                  aria-label="지금 인증서 확인"
                  loading={recheck.isPending}
                  disabled={recheck.isPending || polling.isPolling}
                  onClick={() => recheck.mutate(current.certificate_target_id)}
                >
                  인증서 다시 검사
                </Button>
              )}
            </div>
            <div className="certificate-facts">
              <FactList
                items={[
                  [
                    '남은 기간',
                    current.days_remaining == null ? '—' : `${current.days_remaining}일`,
                  ],
                  ['유효 시작일', time(current.not_before)],
                  ['만료일', time(current.not_after)],
                  ['도메인 일치', yesNo(current.hostname_valid)],
                  ['인증서 신뢰', yesNo(current.chain_valid)],
                  ['인증 대상', current.subject ?? '—'],
                  ['발급 기관', current.issuer ?? '—'],
                  ['서명 알고리즘', current.signature_algorithm ?? '—'],
                  ['일련번호', current.serial_number ?? '—'],
                  ['요청 도메인', current.sni_hostname ?? '—'],
                  [
                    '자동 점검',
                    current.enabled ? `${current.check_interval_minutes}분마다` : '중지',
                  ],
                  ['결과 코드', current.message ?? '—'],
                ]}
              />
            </div>
            {polling.isPolling && (
              <Alert type="info" title="인증서 조회 결과를 기다리고 있습니다." />
            )}
            {polling.didTimeOut && (
              <Alert type="warning" title="아직 새 조회 결과가 도착하지 않았습니다." />
            )}
            {current.status === 'DOWN' && (
              <p className="certificate-outcome">{certificateOutcome(current)}</p>
            )}
          </DetailPanel>
        ) : (
          <Surface className="certificate-detail-empty">
            <Empty>호스트를 선택하면 인증서 상세 정보를 확인할 수 있습니다.</Empty>
          </Surface>
        )}
      </div>
    </div>
  );
}

function time(value: unknown, short = false) {
  if (!value || !Number.isFinite(Date.parse(String(value)))) {
    return '—';
  }
  const date = new Date(String(value));
  return short
    ? date.toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    : date.toLocaleDateString('sv-SE');
}
function yesNo(value: unknown) {
  return value == null ? '—' : value ? '예' : '아니요';
}

function certificateOutcome(certificate: Certificate) {
  const failures: Record<string, string> = {
    TLS_TIMEOUT: '서버 연결 또는 인증서 수신 시간이 초과됐습니다.',
    TLS_DNS_ERROR: '도메인의 IP 주소를 찾지 못했습니다.',
    TLS_CONNECTION_FAILED: '지정한 호스트와 포트에 연결하지 못했습니다.',
    TLS_CERTIFICATE_EXPIRED: 'SSL 인증서가 만료됐습니다.',
    TLS_CERTIFICATE_NOT_YET_VALID: 'SSL 인증서의 유효 시작일 전입니다.',
    TLS_HANDSHAKE_FAILED:
      'HTTPS 보안 연결 검증에 실패했습니다. 인증서 신뢰와 도메인 일치를 확인하세요.',
    TLS_CHECK_FAILED: 'SSL 인증서 조회에 실패했습니다.',
  };
  if (certificate.message && failures[certificate.message]) {
    return failures[certificate.message];
  }
  if (certificate.days_remaining == null) {
    return '아직 인증서가 수집되지 않았습니다.';
  }
  if (certificate.status === 'DOWN') {
    return '인증서 만료가 임박했거나 갱신이 필요한 상태입니다.';
  }
  if (certificate.status === 'WARN') {
    return '인증서 만료일 또는 서명 알고리즘을 확인하세요.';
  }
  return '인증서가 유효하며, 서버 도메인과 일치하고 신뢰 검증을 통과했습니다.';
}

export function expiringCertificateIds(causes: DashboardStatusCause[]) {
  return new Set(
    causes
      .filter(
        (cause) =>
          cause.kind === 'CERTIFICATE' &&
          cause.metric_key === 'CERTIFICATE_DAYS' &&
          cause.result_code == null &&
          (cause.status === 'WARN' || cause.status === 'DOWN'),
      )
      .map((cause) => String(cause.subject_id)),
  );
}

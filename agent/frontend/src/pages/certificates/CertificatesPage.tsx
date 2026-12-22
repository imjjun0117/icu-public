import { certificateOutcome } from '../../utils/certificateOutcome';
// 인증서 점검 범위와 목록·상세를 공통 컨트롤로 구성
import { Alert } from 'antd';
import { CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { Certificate } from '../../generated';
import { checkCertificate, getCertificates, getDashboard } from '../../api';
import type { DashboardStatusCause } from '../../generated';
import { Button, FactList, Field, PageNavigation, Select, Surface } from '../../components/ui';
import DetailPanel from '../../components/DetailPanel';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import { Failure, Loading, RefreshFailure } from '../../components/QueryState';
import StatusLabel, { statusLabels } from '../../components/StatusLabel';
import SingleCertificate from './SingleCertificate';
import { useManualRerunPolling } from '../../hooks/useManualRerunPolling';
import { useProjectScope } from '../../components/ProjectScope';
import { usePermissions } from '../../components/PermissionContext';
import './certificates.css';

export default function CertificatesPage() {
  const { project: scopedProject } = useProjectScope();
  const [params] = useSearchParams();
  const project = params.get('project') ?? scopedProject;
  const instance = project ? (params.get('instance') ?? '') : '';
  return (
    <DashboardFrame className="certificate-frame" title="인증서 관리" scopeLabel="인증서 조회 대상">
      {project && instance ? (
        <CertificateContent
          key={JSON.stringify([project, instance])}
          project={project}
          instance={instance}
        />
      ) : (
        <DashboardScopeState project={project} />
      )}
    </DashboardFrame>
  );
}

function CertificateContent({ project, instance }: { project: string; instance: string }) {
  const { canWrite, isAdmin, menus } = usePermissions();
  const [params, setParams] = useSearchParams();
  const filters = {
    project,
    instance,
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
  const filtered = Boolean(filters.status || filters.expiry);
  const single = !filtered && query.data?.total === 1 && query.data.items[0];
  const current =
    single ||
    query.data?.items.find(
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
    setParams({ project, instance });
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
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / (query.data?.size ?? 20)));

  useEffect(() => {
    if (query.data && page > pageCount) {
      const next = new URLSearchParams(params);
      next.set('page', String(pageCount));
      next.delete('certificate');
      setParams(next, { replace: true });
    }
  }, [query.data, page, pageCount, params, setParams]);

  const waiting = Boolean(single && polling.isPolling);
  const action = current && canWrite && (
    <Button
      className="ui-tab cert-action"
      intent="text"
      icon={<ReloadOutlined aria-hidden="true" />}
      aria-label={waiting ? '검사 결과 확인 중' : '지금 인증서 확인'}
      loading={recheck.isPending || waiting}
      disabled={!current.enabled || recheck.isPending || polling.isPolling}
      onClick={() => recheck.mutate(current.certificate_target_id)}
    >
      {waiting ? '결과 확인 중' : '인증서 다시 검사'}
    </Button>
  );
  const feedback = (
    <>
      {recheck.isError && <Alert type="error" title="인증서 재검사에 실패했습니다." />}
      {!single && polling.isPolling && (
        <Alert type="info" title="인증서 조회 결과를 기다리고 있습니다." />
      )}
      {polling.didTimeOut && (
        <Alert type="warning" title="아직 새 조회 결과가 도착하지 않았습니다." />
      )}
    </>
  );
  const refreshFailure = (
    <RefreshFailure
      visible={query.isError && Boolean(query.data)}
      updatedAt={query.dataUpdatedAt}
      retry={() => void query.refetch()}
    />
  );
  if (query.isPending) return <Loading />;
  if (!query.data) return <Failure />;
  if (single) {
    return (
      <div className="certificate-page">
        {refreshFailure}
        {feedback}
        <SingleCertificate
          key={single.certificate_target_id}
          certificate={single}
          rechecked={
            recheck.isSuccess &&
            recheck.variables === single.certificate_target_id &&
            !waiting &&
            !polling.didTimeOut
          }
          outcome={certificateOutcome(single)}
          action={action}
        />
      </div>
    );
  }
  const filterPanel = (
    <Surface className="certificate-filter-panel" bodyClassName="certificate-filter-fields">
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
  );
  if (!query.data.total) {
    const canManage =
      isAdmin || menus?.some((menu) => menu.menuId === 'settings_certificates' && menu.canRead);
    return (
      <div className="certificate-page">
        {filtered && filterPanel}
        {refreshFailure}
        <section className="ui-surface certificate-empty">
          <h2 role="status">
            {filtered
              ? '조건에 맞는 인증서가 없습니다.'
              : '이 인스턴스에 표시할 인증서가 없습니다.'}
          </h2>
          {filtered ? (
            <Button onClick={reset}>필터 초기화</Button>
          ) : canManage ? (
            <Link to={'/settings/certificates?' + new URLSearchParams({ project, instance })}>
              인증서 대상 관리
            </Link>
          ) : null}
        </section>
      </div>
    );
  }
  return (
    <div className="monitor-certificates-page certificate-page">
      {filterPanel}
      {refreshFailure}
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
                    <span className="certificate-project">
                      {certificate.project_id}
                      {certificate.instance_id === null && ' · 프로젝트 공통'}
                    </span>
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
              <Button
                intent="text"
                className="ui-tab cert-action"
                icon={<CloseOutlined aria-hidden="true" />}
                onClick={close}
              >
                상세 닫기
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
            <div className="certificate-recheck">{action}</div>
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
            {feedback}
            {current.status === 'DOWN' && (
              <p className="certificate-outcome">{certificateOutcome(current)}</p>
            )}
          </DetailPanel>
        ) : (
          <Surface className="certificate-detail-empty">목록에서 인증서를 선택하세요.</Surface>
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

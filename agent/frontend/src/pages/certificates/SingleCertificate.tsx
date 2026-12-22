import { useState, type CSSProperties, type ReactNode } from 'react';
import { Alert, Tabs, Typography } from 'antd';
import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  QuestionCircleOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Button, FactList } from '../../components/ui';
import StatusLabel from '../../components/StatusLabel';
import type { Certificate } from '../../generated';
import './single-certificate.css';

const day = 86_400_000;

function date(value: string | number | null, withTime = false) {
  if (value == null) return '—';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '—';
  return withTime ? d.toLocaleString('sv-SE') : d.toLocaleDateString('sv-SE');
}

function copy(value: string | null) {
  return value ? (
    <Typography.Text copyable={{ text: value, tooltips: ['복사', '복사됨'] }}>
      {value}
    </Typography.Text>
  ) : (
    '—'
  );
}

function Validity({ certificate: c }: { certificate: Certificate }) {
  const start = Date.parse(c.not_before ?? '');
  const end = Date.parse(c.not_after ?? '');
  const checked = Date.parse(c.checked_at ?? '');
  const duration = end - start;
  if (!(duration > 0) || !Number.isFinite(checked)) return null;
  const position = (instant: number) =>
    Math.max(0, Math.min(100, ((instant - start) / duration) * 100));
  const warning = c.warning_days;
  const critical = c.critical_days;
  const limits = warning != null && critical != null && warning > critical && critical >= 0;
  const warningAt = limits ? position(end - warning * day) + '%' : undefined;
  const criticalAt = limits ? position(end - critical * day) + '%' : undefined;
  const progress = position(checked);
  return (
    <figure aria-label="인증서 유효기간">
      <div className="cert-heading">
        <h3>인증서 유효기간</h3>
        <span>전체 {Math.ceil(duration / day)}일</span>
      </div>
      <div className="cert-remaining">
        <strong>{c.days_remaining}</strong>일 남음 <span>{date(end)} 만료</span>
      </div>
      <div className="cert-track" aria-hidden="true">
        <i style={{ width: progress + '%' }} />
        {limits && (
          <>
            <i className="cert-warning" style={{ left: warningAt }} />
            <i className="cert-critical" style={{ left: criticalAt }} />
          </>
        )}
        <b style={{ left: progress + '%' }} />
        <span style={{ left: 'clamp(54px, ' + progress + '%, 100% - 54px)' }}>
          검사일 {date(checked).slice(5)}
        </span>
      </div>
      <div
        className="cert-dates"
        style={{ '--warning': warningAt, '--critical': criticalAt } as CSSProperties}
      >
        <span>
          시작일 <time>{date(start)}</time>
        </span>
        {limits && (
          <>
            <span className="cert-warning">
              경고 {warning}일 전 <time>{date(end - warning * day)}</time>
            </span>
            <span className="cert-critical">
              위험 {critical}일 전 <time>{date(end - critical * day)}</time>
            </span>
          </>
        )}
        <span>
          만료일 <time>{date(end)}</time>
        </span>
      </div>
    </figure>
  );
}

function result(label: string, valid: boolean | null, success: string, failure: string) {
  return (
    <div className="cert-result" data-state={valid == null ? 'unknown' : valid ? 'ok' : 'failed'}>
      {valid == null ? (
        <QuestionCircleOutlined />
      ) : valid ? (
        <CheckCircleOutlined />
      ) : (
        <ExclamationCircleOutlined />
      )}
      <b>{label}</b>
      <span>{valid == null ? '검사 결과가 없습니다.' : valid ? success : failure}</span>
      <strong>{valid == null ? '확인 불가' : valid ? '통과' : '실패'}</strong>
    </div>
  );
}

export default function SingleCertificate({
  certificate: c,
  rechecked,
  action,
  outcome,
}: {
  certificate: Certificate;
  rechecked: boolean;
  action: ReactNode;
  outcome: string;
}) {
  const [tab, setTab] = useState('overview');
  const checked = date(c.checked_at, true);
  const days = c.days_remaining;
  const expired = c.message === 'TLS_CERTIFICATE_EXPIRED';
  const invalid = expired || c.message === 'TLS_CERTIFICATE_NOT_YET_VALID';
  const available = days != null && !invalid;
  const automatic = c.enabled ? c.check_interval_minutes + '분마다' : '중지';
  const domain = c.sni_hostname || c.hostname;
  const overview = (
    <div className="cert-columns">
      <div>
        {available && <Validity certificate={c} />}
        {(!available || c.status === 'DOWN' || c.status === 'WARN') && (
          <Alert
            type={c.status === 'DOWN' ? 'error' : c.status === 'WARN' ? 'warning' : 'info'}
            showIcon
            title={outcome}
          />
        )}
        <section>
          <h3>검사 결과</h3>
          {result(
            '유효기간',
            invalid ? false : available ? days >= 0 : null,
            date(c.not_after) + ' 만료 · ' + days + '일 남음',
            invalid ? outcome : '유효기간이 지났습니다.',
          )}
          {result(
            '도메인 일치',
            c.hostname_valid,
            domain + '이 인증 대상에 포함됩니다.',
            '요청 도메인과 인증 대상이 다릅니다.',
          )}
          {result(
            '인증서 신뢰',
            c.chain_valid,
            '인증서 체인이 신뢰할 수 있는 발급 기관으로 이어집니다.',
            '인증서 체인을 신뢰할 수 없습니다.',
          )}
        </section>
      </div>
      <div>
        <h3>점검 정보</h3>
        <FactList
          items={[
            ['최근 검사', checked],
            ['자동 점검', automatic],
            ['점검 대상', c.hostname + ':' + c.port],
          ]}
        />
        <section>
          <div className="cert-heading">
            <h3>인증서 정보</h3>
            <Button intent="text" className="ui-tab cert-action" onClick={() => setTab('details')}>
              상세 보기 <RightOutlined />
            </Button>
          </div>
          <FactList
            items={[
              ['발급자', c.issuer],
              ['서명 알고리즘', c.signature_algorithm],
              ['결과 코드', c.message],
            ]}
          />
        </section>
      </div>
    </div>
  );
  return (
    <article className="single-cert ui-surface" aria-label="인증서 점검">
      <div className="cert-identity" data-rechecked={rechecked || undefined}>
        <SafetyCertificateOutlined />
        <div>
          <h2>
            {c.hostname} <StatusLabel plain status={c.status} />
          </h2>
          <span>
            {c.project_id}
            {c.instance_id === null && ' · 프로젝트 공통'}　·　포트 {c.port}
          </span>
        </div>
        {action}
      </div>
      <Tabs
        className="cert-tabs"
        tabBarGutter={4}
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: '점검 현황', children: overview },
          {
            key: 'details',
            label: '인증서 상세',
            children: <CertificateDetails certificate={c} outcome={outcome} />,
          },
        ]}
      />
    </article>
  );
}

export function CertificateDetails({
  certificate: c,
  outcome,
}: {
  certificate: Certificate;
  outcome: string;
}) {
  const days = c.days_remaining;
  const checked = date(c.checked_at, true);
  const available =
    days != null &&
    c.message !== 'TLS_CERTIFICATE_EXPIRED' &&
    c.message !== 'TLS_CERTIFICATE_NOT_YET_VALID';
  return (
    <div className="cert-columns">
      <div>
        <h3>발급 정보</h3>
        <FactList
          items={[
            ['인증 대상 (Subject)', copy(c.subject)],
            ['발급자 (Issuer)', copy(c.issuer)],
            ['일련번호', copy(c.serial_number)],
            ['서명 알고리즘', copy(c.signature_algorithm)],
          ]}
        />
        <section>
          <h3>유효기간</h3>
          <FactList
            items={[
              ['유효 시작일', date(c.not_before, true)],
              ['만료일', date(c.not_after, true)],
              ['남은 기간', days == null ? '확인 불가' : days + '일'],
            ]}
          />
        </section>
      </div>
      <div>
        <h3>연결 정보</h3>
        <FactList
          items={[
            ['호스트', copy(c.hostname)],
            ['포트', c.port],
            ['요청 도메인 (SNI)', copy(c.sni_hostname)],
          ]}
        />
        <section>
          <h3>검증 결과</h3>
          <FactList
            items={[
              [
                '도메인 일치',
                c.hostname_valid == null ? '확인 불가' : c.hostname_valid ? '일치' : '불일치',
              ],
              [
                '인증서 신뢰',
                c.chain_valid == null ? '확인 불가' : c.chain_valid ? '검증 통과' : '검증 실패',
              ],
              ['최근 검사', checked],
              ['결과 코드', copy(c.message)],
            ]}
          />
          {!available && <p>{outcome}</p>}
        </section>
      </div>
    </div>
  );
}

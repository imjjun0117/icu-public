import { useState } from 'react';
import type { Certificate } from '../../../generated';
import { Button, Dialog } from '../../../components/ui';
import StatusLabel from '../../../components/StatusLabel';
import { formatDateTime } from '../../../utils/format';
import { certificateOutcome } from '../../../utils/certificateOutcome';
import { CertificateDetails } from '../../certificates/SingleCertificate';

export default function CertificateResult({ target: c }: { target: Certificate }) {
  const [open, setOpen] = useState(false);
  const start = Date.parse(c.not_before ?? ''),
    end = Date.parse(c.not_after ?? ''),
    checked = Date.parse(c.checked_at ?? '');
  const progress =
    Number.isFinite(checked) && end > start
      ? Math.min(100, Math.max(0, (100 * (checked - start)) / (end - start)))
      : null;
  const days = c.days_remaining;
  const expired = c.message === 'TLS_CERTIFICATE_EXPIRED' || (days != null && days < 0);
  const issuer = c.issuer?.match(/(?:^|,\s*)O=([^,]+)/)?.[1] || c.issuer;
  const outcome = certificateOutcome(c);
  return (
    <section className="ct-result" aria-label="최근 점검 결과">
      <header className="ct-bar">
        <h3>최근 점검 결과</h3>
        {c.checked_at && (
          <>
            <StatusLabel status={c.status} plain />
            <time dateTime={c.checked_at} className="ct-end">
              {formatDateTime(c.checked_at)}
            </time>
            <Button type="text" onClick={() => setOpen(true)}>
              상세 보기
            </Button>
          </>
        )}
      </header>
      {!c.checked_at ? (
        <p className="ct-help">
          {!c.enabled ? '점검이 중지된 대상입니다.' : '아직 점검 결과가 없습니다.'}
        </p>
      ) : (
        <>
          <div className="ct-metrics">
            <div>
              <div className="ct-identity">
                <strong>{c.hostname}</strong>
                <b data-alert={expired || c.status === 'DOWN' || c.status === 'WARN'}>
                  {expired
                    ? '만료됨'
                    : days == null
                      ? '만료일 미확인'
                      : days === 0
                        ? '오늘 만료'
                        : '만료까지 ' + days + '일'}
                </b>
              </div>
              {progress !== null && c.not_before && c.not_after && (
                <>
                  <div className="ct-track" aria-label="인증서 유효기간">
                    <i style={{ width: progress + '%' }} />
                  </div>
                  <div className="ct-dates">
                    <span>시작 {formatDateTime(c.not_before).slice(0, 10)}</span>
                    <span>만료 {formatDateTime(c.not_after).slice(0, 10)}</span>
                  </div>
                </>
              )}
            </div>
            <dl>
              <div>
                <dt>발급 기관</dt>
                <dd title={c.issuer ?? undefined}>{issuer || '—'}</dd>
              </div>
              <div>
                <dt>호스트 이름</dt>
                <dd data-alert={c.hostname_valid === false}>
                  {c.hostname_valid == null ? '확인 불가' : c.hostname_valid ? '일치' : '불일치'}
                </dd>
              </div>
              <div>
                <dt>인증서 체인</dt>
                <dd data-alert={c.chain_valid === false}>
                  {c.chain_valid == null ? '확인 불가' : c.chain_valid ? '유효' : '검증 실패'}
                </dd>
              </div>
            </dl>
          </div>
          {c.status !== 'UP' && (
            <p className="ct-help" data-alert={c.status === 'DOWN'}>
              {outcome}
            </p>
          )}
          <Dialog
            title="인증서 상세"
            width={860}
            open={open}
            footer={null}
            onCancel={() => setOpen(false)}
            className="ct-dialog"
          >
            <div className="ct-detail" data-density="compact">
              <CertificateDetails certificate={c} outcome={outcome} />
            </div>
          </Dialog>
        </>
      )}
    </section>
  );
}

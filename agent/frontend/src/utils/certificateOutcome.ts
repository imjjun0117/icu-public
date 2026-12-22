import type { Certificate } from '../generated';

export function certificateOutcome(certificate: Certificate) {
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

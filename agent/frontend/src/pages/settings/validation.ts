// 설정 입력값 검증 및 오류 문구 반환
import type {
  CertificateWrite,
  InstanceUpdate,
  InstanceWrite,
  ProjectWrite,
} from '../../generated';

export const MAX_POLL_INTERVAL_SECONDS = 715_827_882;

export function emptyProject(): ProjectWrite {
  return { projectId: '', displayName: '', enabled: true };
}

export function emptyInstance(): InstanceWrite {
  return {
    instanceId: '',
    displayName: '',
    environment: 'local',
    agentBaseUrl: '',
    token: '',
    apiChecksEnabled: false,
    pollIntervalSeconds: 5,
    enabled: true,
  };
}

export function emptyCertificate(): CertificateWrite {
  return {
    projectId: '',
    hostname: '',
    port: 443,
    sniHostname: '',
    enabled: true,
    checkIntervalMinutes: 360,
  };
}

export function validateProject(value: ProjectWrite): string | undefined {
  if (!identifier(value.projectId)) {
    return '프로젝트 ID 형식이 올바르지 않습니다.';
  }
  if (
    !value.displayName.trim() ||
    value.displayName !== value.displayName.trim() ||
    codePointLength(value.displayName) > 120
  ) {
    return '프로젝트 표시명은 1자 이상 120자 이하여야 합니다.';
  }
  return undefined;
}

export function validateInstance(
  value: InstanceWrite | InstanceUpdate,
  tokenRequired: boolean,
): string | undefined {
  const { dbCheckMinutes: minutes = 1, dbTimeoutSeconds: seconds = 3 } = value;
  if (
    value.dbCheckEnabled !== false &&
    (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
  )
    return 'DB 확인 주기는 1~1440분으로 입력하세요.';
  if (value.dbCheckEnabled !== false && (!Number.isInteger(seconds) || seconds < 1 || seconds > 30))
    return 'DB 제한 시간은 1~30초로 입력하세요.';
  if (!identifier(value.instanceId)) {
    return '인스턴스 ID 형식이 올바르지 않습니다.';
  }
  if (
    !value.displayName.trim() ||
    value.displayName !== value.displayName.trim() ||
    codePointLength(value.displayName) > 120
  ) {
    return '인스턴스 표시명은 1자 이상 120자 이하여야 합니다.';
  }
  if (codePointLength(value.environment ?? '') > 40) {
    return '환경은 40자 이하여야 합니다.';
  }
  if (codePointLength(value.agentBaseUrl) > 500) {
    return 'Collector Base URL은 500자 이하여야 합니다.';
  }
  if (/(?:^|\/)\.{1,2}(?:\/|$)/.test(value.agentBaseUrl)) {
    return 'Collector Base URL에 . 또는 .. 경로 구간을 사용할 수 없습니다.';
  }
  try {
    const url = new URL(value.agentBaseUrl);
    if (
      !value.agentBaseUrl ||
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      value.agentBaseUrl !== value.agentBaseUrl.trim()
    ) {
      throw new Error('url');
    }
  } catch {
    return 'Collector Base URL은 http 또는 https URL이어야 합니다.';
  }
  const token = value.token ?? '';
  const hasToken = token.trim() !== '';
  if ((tokenRequired && !hasToken) || (hasToken && new TextEncoder().encode(token).length < 32)) {
    return 'Collector 토큰은 32 UTF-8 bytes 이상이어야 합니다.';
  }
  if (
    !Number.isInteger(value.pollIntervalSeconds) ||
    value.pollIntervalSeconds < 5 ||
    value.pollIntervalSeconds > MAX_POLL_INTERVAL_SECONDS
  ) {
    return `폴링 간격은 5초부터 ${MAX_POLL_INTERVAL_SECONDS}초 사이여야 합니다.`;
  }
  return undefined;
}

export function validateCertificate(value: CertificateWrite, sameHost: boolean) {
  const errors: Record<string, string> = {};
  if (!identifier(value.projectId)) errors.project = '프로젝트를 선택하세요.';
  if (!hostname(value.hostname)) {
    errors.hostname = value.hostname
      ? '주소에서 프로토콜, 포트, 경로를 빼고 호스트만 입력하세요.'
      : '호스트를 입력하세요.';
  }
  if (!Number.isInteger(value.port) || value.port < 1 || value.port > 65_535) {
    errors.port = '1~65535 사이의 정수를 입력하세요.';
  }
  if (!sameHost && !hostname(value.sniHostname)) {
    errors.sni = value.sniHostname ? 'SNI 호스트 형식을 확인하세요.' : 'SNI 호스트를 입력하세요.';
  }
  if (!Number.isInteger(value.checkIntervalMinutes) || value.checkIntervalMinutes < 1) {
    errors['check-interval'] = '점검 간격은 1분 이상, 분 단위로 입력하세요.';
  } else if (value.checkIntervalMinutes > 2_147_483_647) {
    errors['check-interval'] = '점검 간격이 너무 깁니다.';
  }
  return errors;
}

export function identifier(value: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{1,63}$/.test(value);
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function hostname(value: string): boolean {
  if (!value || /[\s/:@?#%\\]/.test(value)) {
    return false;
  }
  try {
    const parsed = new URL(`https://${value}/`);
    const ascii = parsed.hostname;
    return (
      ascii.length <= 253 &&
      /^[a-z0-9.-]+$/i.test(ascii) &&
      ascii
        .split('.')
        .every(
          (label) =>
            label.length > 0 &&
            label.length <= 63 &&
            /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
        )
    );
  } catch {
    return false;
  }
}

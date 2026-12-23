import { roleLabels } from '../../../components/PermissionContext';

export const entities: Record<string, string> = {
  projects: '프로젝트',
  instances: '인스턴스',
  check_definitions: '점검 설정',
  thresholds: '임계치',
  certificate_targets: '인증서 대상',
  app_users: '계정',
  app_roles: '역할',
  app_menus: '메뉴',
  role_menu_permissions: '메뉴 권한',
  user_project_access: '프로젝트 권한',
  log_sources: '로그 설정',
  instance_incident_rules: '장애 규칙',
  instance_threshold_contacts: '알림 수신자',
  instance_certificate_thresholds: '인증서 기준',
  instance_ip_blocks: 'IP 차단',
  smtp_settings: 'SMTP 설정',
  LOG_VIEW: '서버 로그',
  REQUEST: '요청 처리',
};
export const actions: Record<string, string> = {
  INSERT: '등록',
  UPDATE: '수정',
  DELETE: '삭제',
  POST: '실행·등록 요청',
  PUT: '변경 요청',
  READ: '조회',
};
export const outcomes: Record<string, string> = {
  SUCCESS: '완료',
  ACCEPTED: '접수',
  FAILED: '실패',
  DENIED: '권한 없음',
};
export const fields: Record<string, string> = {
  log_id: '로그 ID',
  path: '로그 경로',
  encoding: '인코딩',
  transport_mode: '연결 방식',
  threshold_percent: '등록 기준(%)',
  duration_minutes: '지속 시간(분)',
  blocked_ips: '차단 IP',
  recipient_emails: '수신자',
  metric_emails: '항목별 수신자',
  host: '서버',
  security: '보안 방식',
  authentication: '인증',
  sender_email: '발신 주소',
  sender_name: '발신자',
  project_id: '프로젝트',
  instance_id: '인스턴스',
  check_id: '점검',
  username: '계정',
  role: '역할',
  role_id: '역할 ID',
  base_role: '기준 권한',
  builtin: '기본 역할',
  description: '설명',
  enabled: '사용',
  xlog_enabled: 'XLog 수집',
  xlog_exclusions: '수집 제외 패턴',
  xlog_keep_errors: '오류 요청 수집',
  display_name: '표시명',
  monitoring_enabled: '점검 사용',
  automatic_enabled: '자동 실행',
  check_interval_seconds: '점검 주기(초)',
  poll_interval_seconds: '수집 주기(초)',
  warning_value: '경고 기준',
  critical_value: '위험 기준',
  password_changed: '비밀번호 변경',
  token_changed: '토큰 변경',
  service_profile_changed: '서비스 설정 변경',
  environment: '환경',
  agent_base_url: 'Collector 주소',
  api_checks_enabled: 'API 점검',
  hostname: '도메인',
  sni_hostname: '인증 도메인',
  port: '포트',
  check_interval_minutes: '점검 주기(분)',
  scope: '적용 범위',
  metric_key: '지표',
  name: '이름',
  category: '종류',
  direction: '점검 구분',
  certificate_target_id: '인증서 대상 ID',
};
export function valueText(value: unknown) {
  return value == null
    ? '없음'
    : typeof value === 'boolean'
      ? value
        ? '예'
        : '아니오'
      : typeof value === 'string'
        ? (roleLabels[value] ?? value)
        : JSON.stringify(value);
}

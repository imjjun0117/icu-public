// Collector 오류 코드를 운영자 안내로 변환
export const messages: Record<string, string> = {
  LOG_DISABLED: '미사용으로 설정된 로그입니다.',
  COLLECTOR_CONNECTION_REQUIRED: '실시간 로그를 보려면 인스턴스의 연결 관리에서 연결을 시작하세요.',
  LOG_ROOTS_NOT_CONFIGURED:
    'Collector 설정의 monitor.log.allowed-roots에 로그 허용 폴더를 설정해야 합니다.',
  LOG_PATH_NOT_ALLOWED: '이 경로는 Collector의 로그 허용 폴더에 포함되지 않습니다.',
  LOG_FILE_UNAVAILABLE:
    '로그 파일이 없거나 WAS 계정으로 읽을 수 없습니다. 경로와 파일 권한을 확인하세요.',
  LOG_FILE_NOT_FOUND: '대상 로그 파일이 없습니다. 경로와 파일명에 포함된 날짜를 확인하세요.',
  LOG_ACCESS_DENIED: 'WAS 계정에 로그 파일 읽기 권한이 없습니다.',
  LOG_NOT_REGULAR_FILE: '폴더가 아닌 로그 파일 경로를 입력하세요.',
  LOG_READER_BUSY: '다른 로그 요청을 처리 중입니다. 잠시 후 다시 시작하세요.',
  LOG_VIEW_LIMIT: '동시에 열 수 있는 로그 수를 초과했습니다. 잠시 후 다시 시작하세요.',
  AUTH_ERROR: 'Collector 토큰을 확인하세요.',
  AGENT_TIMEOUT: 'Collector 응답 시간이 초과되어 조회를 멈췄습니다.',
  AGENT_HTTP_ERROR:
    'Collector HTTP 요청이 실패했습니다. 로그 기능이 포함된 JAR 반영 여부와 서버 접근 정책을 확인하세요.',
  ADDRESS_NOT_ALLOWED: '대시보드의 서버 접속 허용 목록을 확인하세요.',
  ALLOWLIST_CONFIG_ERROR: '대시보드에서 서버 접속 허용 목록 파일을 읽지 못했습니다.',
  CONNECTION_ERROR: '대상 서버에 연결하지 못했습니다. 서버 주소와 네트워크 상태를 확인하세요.',
  DNS_ERROR: '대상 서버 주소의 IP를 찾지 못했습니다. 서버 주소를 확인하세요.',
  TLS_ERROR: '대상 서버의 HTTPS 인증서를 검증하지 못했습니다.',
  REDIRECT_REJECTED:
    '대상 서버가 다른 주소로 이동을 요청했습니다. Collector Base URL을 확인하세요.',
  IDENTITY_MISMATCH: '등록한 프로젝트·인스턴스와 Collector 설정이 다릅니다.',
  LOG_RESPONSE_INVALID:
    'Collector의 로그 응답 형식이 올바르지 않습니다. 새 JAR 반영 여부를 확인하세요.',
  INVALID_LOG_REQUEST: '대상 서버의 로그 절대 경로와 파일 인코딩을 확인하세요.',
  INVALID_LOG_CURSOR: '이전 로그 위치를 확인하지 못했습니다. 로그 화면을 다시 열어주세요.',
  FORBIDDEN: '로그를 조회할 권한이 없습니다.',
};

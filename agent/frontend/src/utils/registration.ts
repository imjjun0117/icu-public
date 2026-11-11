import { ApiError } from '../generated';

export function registrationError(error: unknown) {
  const code = error instanceof ApiError ? error.body?.code : '';
  return (
    (
      {
        USERNAME_TAKEN: '이미 사용 중이거나 신청된 아이디입니다.',
        PASSWORD_INVALID: '비밀번호는 12자 이상, UTF-8 기준 72바이트 이하로 입력해주세요.',
        REGISTRATION_STATE_CHANGED: '신청 상태가 변경되었습니다. 새로고침 후 확인해주세요.',
        REGISTRATION_PROOF_REQUIRED:
          '본인 확인이 필요합니다. 신청한 아이디와 비밀번호로 로그인해주세요.',
        REGISTRATION_ASSIGNMENT_INVALID: '역할과 담당 프로젝트를 선택해주세요.',
        REJECTION_REASON_REQUIRED: '반려 사유를 입력해주세요.',
      } as Record<string, string>
    )[code] ?? '처리하지 못했습니다. 입력 내용을 확인하고 다시 시도해주세요.'
  );
}

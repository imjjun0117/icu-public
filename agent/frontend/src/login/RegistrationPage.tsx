import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Typography } from 'antd';
import { Button, Form, Input, UiProvider } from '../components/ui';
import '../api';
import {
  ApiError,
  DefaultService,
  type RegistrationApplication,
  type RegistrationSubmission,
} from '../generated';
import AuthBrand from './AuthBrand';
import { registrationError } from '../utils/registration';

const empty = (): RegistrationSubmission => ({ name: '', email: '', username: '', password: '' });
export default function RegistrationPage() {
  const statusPage = document.body.dataset.authPage === 'status';
  const editing = new URLSearchParams(location.search).get('edit') === 'true';
  const [application, setApplication] = useState<RegistrationApplication>();
  const [draft, setDraft] = useState(empty);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(statusPage || editing);
  const [error, setError] = useState<string>();
  const [usernameTaken, setUsernameTaken] = useState(false);
  useEffect(() => {
    if (!statusPage && !editing) {
      return;
    }
    const request = DefaultService.getRegistration();
    request
      .then((value) => {
        setApplication(value);
        setDraft({ name: value.name, email: value.email, username: value.username, password: '' });
        if (editing && value.status !== 'REJECTED') {
          location.replace('/signup/status');
        }
      })
      .catch((failure) => {
        if (!request.isCancelled) {
          setError(registrationError(failure));
        }
      })
      .finally(() => setLoading(false));
    return () => request.cancel();
  }, [statusPage, editing]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (draft.password !== confirmation) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }
    if (draft.password.length < 12 || new TextEncoder().encode(draft.password).length > 72) {
      setError('비밀번호는 12자 이상, UTF-8 기준 72바이트 이하로 입력해주세요.');
      return;
    }
    setError(undefined);
    setUsernameTaken(false);
    setBusy(true);
    try {
      if (editing) {
        await DefaultService.resubmitRegistration({ requestBody: draft });
      } else {
        await DefaultService.submitRegistration({ requestBody: draft });
      }
      location.assign('/signup/status');
    } catch (failure) {
      setError(registrationError(failure));
      setUsernameTaken(failure instanceof ApiError && failure.body?.code === 'USERNAME_TAKEN');
    } finally {
      setBusy(false);
    }
  }
  const rejected = application?.status === 'REJECTED';
  const approved = application?.status === 'APPROVED';
  const field = (key: keyof RegistrationSubmission, label: string, type = 'text') => (
    <Form.Item
      label={label}
      htmlFor={`signup-${key}`}
      layout="vertical"
      className={key === 'username' ? 'auth-field--full' : ''}
      validateStatus={key === 'username' && usernameTaken ? 'error' : undefined}
    >
      <Input
        id={`signup-${key}`}
        name={key}
        type={type}
        required
        autoComplete={key === 'password' ? 'new-password' : key === 'username' ? 'username' : key}
        aria-invalid={key === 'username' && usernameTaken ? true : undefined}
        value={draft[key]}
        disabled={busy || (key === 'username' && editing)}
        maxLength={key === 'email' ? 254 : key === 'password' ? 72 : 80}
        pattern={key === 'username' ? String.raw`[A-Za-z0-9][A-Za-z0-9._@\-]{1,79}` : undefined}
        minLength={key === 'password' ? 12 : key === 'username' ? 2 : undefined}
        onChange={(event) => {
          setDraft({ ...draft, [key]: event.target.value });
          if (key === 'username') {
            setUsernameTaken(false);
          }
        }}
      />
    </Form.Item>
  );
  return (
    <UiProvider surface="glass">
      <div className="auth-registration">
        <AuthBrand />
        <Typography.Title level={1} id="login-title">
          {statusPage
            ? approved
              ? '가입 승인 완료'
              : rejected
                ? '가입 신청이 반려됐습니다'
                : '가입 신청이 완료됐습니다'
            : editing
              ? '신청 내용 수정'
              : '회원가입'}
        </Typography.Title>
        <p className="auth-description">
          {statusPage
            ? approved
              ? '승인이 완료되었습니다. Monitoring에 로그인해주세요.'
              : rejected
                ? '반려 사유를 확인한 뒤 신청 내용을 수정해주세요.'
                : '관리자 승인 후 로그인할 수 있습니다.'
            : '관리자 승인 후 Monitoring를 이용할 수 있습니다.'}
        </p>
        {error && <Alert type="error" showIcon role="alert" title={error} />}
        {loading ? (
          <p role="status">신청 정보를 불러오고 있습니다.</p>
        ) : statusPage ? (
          <>
            {application && (
              <>
                <div className={`auth-status auth-status--${application.status.toLowerCase()}`}>
                  <strong>{approved ? '승인 완료' : rejected ? '반려' : '승인 대기'}</strong>
                  <p className="auth-status-identity">
                    {application.name} · {application.username}
                  </p>
                  <div className="auth-status-details">
                    <div>{application.email}</div>
                    <div>신청일 {new Date(application.createdAt).toLocaleString('ko-KR')}</div>
                  </div>
                </div>
                {rejected && (
                  <div className="auth-rejection">
                    <strong>반려 사유</strong>
                    <p>{application.rejectionReason}</p>
                  </div>
                )}
                {rejected && (
                  <Button type="primary" href="/signup?edit=true" block>
                    신청 내용 수정
                  </Button>
                )}
              </>
            )}
            <Button type={rejected ? 'default' : 'primary'} href="/login" block>
              로그인으로
            </Button>
          </>
        ) : (
          <form onSubmit={submit}>
            <fieldset disabled={busy || (editing && !application)}>
              <div className="auth-field-grid">
                {field('name', '이름')}
                {field('email', '이메일', 'email')}
                {field('username', '아이디')}
                {field('password', '비밀번호', 'password')}
                <Form.Item label="비밀번호 확인" htmlFor="signup-confirmation" layout="vertical">
                  <Input
                    id="signup-confirmation"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                </Form.Item>
              </div>
              <p className="auth-password-help">비밀번호는 12자 이상 입력해주세요.</p>
              <Button type="primary" htmlType="submit" loading={busy} block>
                {editing ? '다시 신청' : '가입 신청'}
              </Button>
            </fieldset>
            <div className="auth-footer">
              <span>이미 계정이 있으신가요?</span>
              <Button href="/login">로그인</Button>
            </div>
          </form>
        )}
      </div>
    </UiProvider>
  );
}

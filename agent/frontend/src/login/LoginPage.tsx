import { Button, Form, Input } from '../components/ui';
import { useEffect, useState } from 'react';
import AuthBrand from './AuthBrand';
import '../api';
import { DefaultService, type RegistrationApplication } from '../generated';
import { Alert, Typography } from 'antd';
import UiProvider from '../components/ui/UiProvider';

export default function LoginPage() {
  // 번들 로딩 전에 입력한 기본 폼과 브라우저 자동완성 값 유지
  const [nativeDraft] = useState(() => ({
    username:
      document.querySelector<HTMLInputElement>('.native-login-fields input[name="username"]')
        ?.value ?? '',
    password:
      document.querySelector<HTMLInputElement>('.native-login-fields input[name="password"]')
        ?.value ?? '',
  }));
  const [registration, setRegistration] = useState<RegistrationApplication>();
  useEffect(() => {
    if (new URLSearchParams(location.search).has('registration')) {
      const request = DefaultService.getRegistration();
      request.then(setRegistration).catch(() => undefined);
      return () => request.cancel();
    }
  }, []);

  return (
    <UiProvider surface="glass">
      <form className="login-form-content" method="post" action="/api/v1/session/login">
        <input
          type="hidden"
          name="_csrf"
          value={document.querySelector<HTMLMetaElement>('meta[name="_csrf"]')?.content ?? ''}
        />
        <AuthBrand />
        <Typography.Title
          level={1}
          id="login-title"
          style={{ fontSize: 16, lineHeight: '26px', fontWeight: 400, margin: 0 }}
        >
          발급받은 Monitoring 계정으로 로그인해주세요
        </Typography.Title>
        {registration && (
          <Alert
            className="registration-login-notice"
            type={registration.status === 'REJECTED' ? 'warning' : 'info'}
            showIcon
            title={
              registration.status === 'REJECTED'
                ? '가입 신청이 반려되었습니다.'
                : '관리자 승인을 기다리고 있습니다.'
            }
            description={<a href="/signup/status">신청 상태 확인</a>}
          />
        )}
        {document.body.dataset.loginError === 'true' && (
          <Alert
            role="alert"
            type="error"
            showIcon
            title="아이디 또는 비밀번호를 확인해 주세요."
            style={{ marginBottom: 24 }}
          />
        )}
        <div className="login-fields">
          <Form.Item layout="vertical" label="아이디" htmlFor="username">
            <Input
              id="username"
              name="username"
              defaultValue={nativeDraft.username}
              placeholder="아이디를 입력해주세요"
              autoComplete="username"
              required
              autoFocus
            />
          </Form.Item>
          <Form.Item layout="vertical" label="비밀번호" htmlFor="password">
            <Input.Password
              id="password"
              name="password"
              defaultValue={nativeDraft.password}
              placeholder="비밀번호를 입력해주세요"
              autoComplete="current-password"
              required
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            로그인
          </Button>
        </div>
        <div className="auth-footer">
          <span>아직 계정이 없으신가요?</span>
          <Button href="/signup">회원가입</Button>
        </div>
      </form>
    </UiProvider>
  );
}

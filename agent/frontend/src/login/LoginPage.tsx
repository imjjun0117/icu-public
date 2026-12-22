import { Button, Form, Input } from '../components/ui';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AuthThemeToggle } from './AuthThemeToggle';
import '../api';
import { Alert } from 'antd';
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
  const change = location.pathname === '/password-change';
  const changed = new URLSearchParams(location.search).has('changed');
  const title = change ? '비밀번호 변경' : '로그인';
  return (
    <UiProvider>
      {/* 진입 애니메이션 중에도 모드 전환 버튼은 화면 모서리에 고정한다. */}
      {createPortal(<AuthThemeToggle />, document.querySelector('.login-panel') ?? document.body)}
      <form
        className="login-form-content"
        method="post"
        action={change ? '/password-change' : '/api/v1/session/login'}
      >
        <input
          type="hidden"
          name="_csrf"
          value={document.querySelector<HTMLMetaElement>('meta[name="_csrf"]')?.content ?? ''}
        />
        <h1 id="login-title">{title}</h1>
        {changed && !change && <p role="status">새 비밀번호로 로그인하세요.</p>}
        {document.body.dataset.loginError === 'true' && (
          <Alert
            role="alert"
            type="error"
            showIcon
            title={
              change
                ? '임시 비밀번호와 다른 새 비밀번호를 두 칸에 동일하게 입력하세요.'
                : '아이디 또는 비밀번호를 확인해 주세요.'
            }
            style={{ marginBottom: 24 }}
          />
        )}
        <div className="login-fields">
          {!change && (
            <Form.Item layout="vertical" label="아이디" htmlFor="username">
              <Input
                id="username"
                name="username"
                placeholder="아이디를 입력하세요"
                defaultValue={nativeDraft.username}
                autoComplete="username"
                required
                autoFocus
              />
            </Form.Item>
          )}
          <Form.Item
            layout="vertical"
            label={change ? '새 비밀번호' : '비밀번호'}
            htmlFor="password"
          >
            <Input.Password
              id="password"
              name="password"
              placeholder={change ? '12자 이상, 최대 72바이트' : '비밀번호를 입력하세요'}
              minLength={change ? 12 : undefined}
              autoFocus={change}
              defaultValue={nativeDraft.password}
              autoComplete={change ? 'new-password' : 'current-password'}
              required
            />
          </Form.Item>
          {change && (
            <Form.Item layout="vertical" label="새 비밀번호 확인" htmlFor="confirm">
              <Input.Password
                id="confirm"
                name="confirm"
                placeholder="새 비밀번호를 다시 입력하세요"
                defaultValue={
                  document.querySelector<HTMLInputElement>(
                    '.native-login-fields input[name="confirm"]',
                  )?.value
                }
                autoComplete="new-password"
                minLength={12}
                required
              />
            </Form.Item>
          )}
          <Button type="primary" htmlType="submit" block>
            {title}
          </Button>
        </div>
      </form>
    </UiProvider>
  );
}

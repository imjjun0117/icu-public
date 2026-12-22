import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import LoginPage from './LoginPage';

afterEach(cleanup);

describe('Spring login UI', () => {
  it('requires a new password and confirmation on first login', () => {
    window.history.replaceState({}, '', '/password-change');
    try {
      render(<LoginPage />);
      expect(document.querySelector('form')).toHaveAttribute('action', '/password-change');
      expect(document.querySelectorAll('input[autocomplete="new-password"]')).toHaveLength(2);
      expect(screen.queryByLabelText('아이디')).toBeNull();
    } finally {
      window.history.replaceState({}, '', '/login');
    }
  });

  it('renders official controls in a native same-origin POST form', () => {
    document.body.innerHTML = '<div id="login-root"></div>';
    document.head.innerHTML = '<meta name="_csrf" content="test-token">';
    render(<LoginPage />, { container: document.getElementById('login-root')! });
    const form = document.querySelector('form');

    expect(form).toHaveAttribute('method', 'post');
    expect(form).toHaveAttribute('action', '/api/v1/session/login');
    expect(form?.querySelector('input[name="_csrf"]')).toHaveValue('test-token');
    expect(screen.getByRole('textbox', { name: '아이디' })).toHaveAttribute('name', 'username');
    expect(screen.getByRole('textbox', { name: '아이디' })).toHaveAttribute(
      'autocomplete',
      'username',
    );
    expect(screen.getByRole('heading', { name: '로그인' })).toBeVisible();
    expect(screen.getByLabelText('아이디')).toHaveAttribute('placeholder', '아이디를 입력하세요');
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute(
      'placeholder',
      '비밀번호를 입력하세요',
    );
    expect(screen.queryByRole('link', { name: '회원가입' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('name', 'password');
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('button', { name: '로그인' })).toHaveAttribute('type', 'submit');
  });

  it('shows only the server-selected generic error as an accessible alert', () => {
    document.body.innerHTML =
      '<input id="login-csrf" type="hidden" name="_csrf" value="test-token">';
    document.body.dataset.loginError = 'true';
    render(<LoginPage />);

    expect(screen.getByRole('alert')).toHaveTextContent('아이디 또는 비밀번호를 확인해 주세요.');
    delete document.body.dataset.loginError;
  });

  it('switches and persists both themes without submitting or losing the login draft', () => {
    document.documentElement.dataset.theme = 'dark';
    render(<LoginPage />);
    const username = screen.getByRole('textbox', { name: '아이디' });
    fireEvent.change(username, { target: { value: 'operator' } });
    const toggle = screen.getByRole('button', { name: '라이트 모드로 전환' });
    expect(toggle).toHaveAttribute('type', 'button');
    expect(toggle.textContent).toBe('');
    fireEvent.click(toggle);
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(localStorage.getItem('monitoring.theme')).toBe('light');
    expect(username).toHaveValue('operator');
    fireEvent.click(screen.getByRole('button', { name: '다크 모드로 전환' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(localStorage.getItem('monitoring.theme')).toBe('dark');
    localStorage.removeItem('monitoring.theme');
  });
});

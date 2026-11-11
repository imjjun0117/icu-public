import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LoginPage from './LoginPage';

afterEach(cleanup);

describe('Spring login UI', () => {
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
    expect(screen.getByRole('textbox', { name: '아이디' })).toHaveAttribute(
      'placeholder',
      '아이디를 입력해주세요',
    );
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute(
      'placeholder',
      '비밀번호를 입력해주세요',
    );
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

  it('pauses decorative motion while the login tab is hidden', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    try {
      render(<LoginPage />);
      hidden.mockReturnValue(true);
      fireEvent(document, new Event('visibilitychange'));
      expect(document.documentElement).toHaveAttribute('data-login-paused');
      hidden.mockReturnValue(false);
      fireEvent(document, new Event('visibilitychange'));
      expect(document.documentElement).not.toHaveAttribute('data-login-paused');
    } finally {
      hidden.mockRestore();
    }
  });
});

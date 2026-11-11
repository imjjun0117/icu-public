import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import PageNavigation from './PageNavigation';

afterEach(cleanup);

test('10개 번호 묶음과 처음·마지막 경계를 표시하고 페이지 이동을 전달', () => {
  const onChange = vi.fn();
  const { rerender } = render(<PageNavigation page={1} pageCount={53} onChange={onChange} />);
  expect(screen.getByRole('button', { name: '이전 페이지' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '이전 10페이지' })).toBeDisabled();
  expect(screen.getAllByRole('button', { name: /^\d+ 페이지$/ })).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: '다음 10페이지' }));
  expect(onChange).toHaveBeenLastCalledWith(11);
  rerender(<PageNavigation page={53} pageCount={53} onChange={onChange} />);
  expect(screen.getAllByRole('button', { name: /^\d+ 페이지$/ })).toHaveLength(3);
  expect(screen.getByRole('button', { name: '53 페이지' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: '다음 페이지' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '다음 10페이지' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '이전 10페이지' }));
  expect(onChange).toHaveBeenLastCalledWith(41);
  rerender(<PageNavigation page={1} pageCount={0} disabled onChange={onChange} />);
  for (const button of screen.getAllByRole('button')) {
    expect(button).toBeDisabled();
  }
});

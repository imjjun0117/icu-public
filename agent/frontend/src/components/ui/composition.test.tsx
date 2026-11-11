import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { Button, Field, FormDialog, Input, TextButton, type InputRef } from './index';

afterEach(cleanup);

test('버튼의 의미와 명시 속성을 보존하고 기본 동작으로 폼을 제출하지 않음', () => {
  const submit = vi.fn((event) => event.preventDefault());
  render(
    <form onSubmit={submit}>
      <Button intent="primary">등록</Button>
      <Button intent="primary" type="text">
        다른 동작
      </Button>
      <TextButton>초기화</TextButton>
    </form>,
  );
  expect(screen.getByRole('button', { name: '등록' })).toHaveClass('ant-btn-primary');
  expect(screen.getByRole('button', { name: '다른 동작' })).toHaveClass('ant-btn-text');
  fireEvent.click(screen.getByRole('button', { name: '등록' }));
  fireEvent.click(screen.getByRole('button', { name: '초기화' }));
  expect(submit).not.toHaveBeenCalled();
});

test('필드 설명의 기존 연결을 보존하고 입력 ref와 특수 입력을 제공', () => {
  const ref = createRef<InputRef>();
  render(
    <>
      <span id="existing">기존 설명</span>
      <Field id="target" label="대상" help="추가 설명">
        <Input ref={ref} aria-describedby="existing target-help" />
      </Field>
      <Input.Password aria-label="비밀번호" />
      <Input.TextArea aria-label="메모" />
    </>,
  );
  const input = screen.getByRole('textbox', { name: '대상' });
  expect(input).toHaveAttribute('aria-describedby', 'existing target-help');
  expect(ref.current?.input).toBe(input);
  expect(screen.getByLabelText('비밀번호')).toHaveAttribute('type', 'password');
  expect(screen.getByRole('textbox', { name: '메모' }).tagName).toBe('TEXTAREA');
});

test('등록 창의 네이티브 제출을 유지하고 처리 중·읽기 전용 제출을 차단', () => {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  const props = {
    id: 'shared',
    title: '대상 등록',
    submitLabel: '저장',
    isOpen: true,
    isPending: false,
    onSubmit,
    onClose,
  };
  const content = <Input aria-label="이름" required defaultValue="대상" />;
  const { rerender } = render(<FormDialog {...props}>{content}</FormDialog>);
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
  rerender(
    <FormDialog {...props} isPending>
      {content}
    </FormDialog>,
  );
  fireEvent.submit(document.getElementById('shared-form')!);
  fireEvent.click(screen.getByRole('button', { name: '취소' }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  rerender(
    <FormDialog {...props} canSubmit={false}>
      {content}
    </FormDialog>,
  );
  expect(screen.queryByRole('button', { name: '저장' })).not.toBeInTheDocument();
  fireEvent.submit(document.getElementById('shared-form')!);
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

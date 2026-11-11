import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Button, Input, Select } from './index';
import { afterEach, expect, test } from 'vitest';
import UiProvider from './UiProvider';
import { setTheme } from '../../theme';

afterEach(() => {
  cleanup();
  setTheme('dark');
});

function Controls() {
  const [value, select] = useState('20');

  return (
    <UiProvider>
      <Input aria-label="메모" defaultValue="유지할 입력" />
      <Select
        aria-label="표시 개수"
        value={value}
        onChange={select}
        options={[
          { value: '20', label: '20개' },
          { value: '50', label: '50개' },
          { value: '100', label: '100개', disabled: true },
        ]}
      />
      <Button onClick={() => setTheme('light')}>테마 전환</Button>
      <output>{value}</output>
    </UiProvider>
  );
}

test('포털 옵션 선택과 테마 변경이 같은 설정을 사용하고 입력 상태를 유지', async () => {
  const { container } = render(<Controls />);
  const input = screen.getByRole('textbox', { name: '메모' });
  fireEvent.change(input, { target: { value: '작성 중인 메모' } });
  const select = screen.getByRole('combobox', { name: '표시 개수' });
  fireEvent.mouseDown(select);
  await waitFor(() => expect(document.querySelector('.ui-select-menu')).toBeInTheDocument());
  fireEvent.click(document.querySelector('.ui-select-menu .ant-select-item-option[title="50개"]')!);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('50'));
  fireEvent.click(screen.getByRole('button', { name: '테마 전환' }));
  expect(input).toHaveValue('작성 중인 메모');
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(container.querySelector('.ui-select')).toBeInTheDocument();
  expect(container.querySelector('.ui-select .anticon-down')).toBeInTheDocument();
  expect(input).toHaveClass('ui-input');
  expect(screen.getByRole('button', { name: '테마 전환' })).toHaveClass('ui-action');
  fireEvent.mouseDown(select);
  expect(
    document.querySelector('.ui-select-menu .ant-select-item-option[title="100개"]'),
  ).toHaveClass('ant-select-item-option-disabled');
});

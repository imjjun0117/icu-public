// 화면의 동작 의미를 공통 버튼 스타일에 연결하고 Ant Design API 유지
import { forwardRef, type ComponentPropsWithRef } from 'react';
import { Button as AntButton, type ButtonProps as AntButtonProps } from 'antd';
import '../../styles/ui.css';

export type ButtonIntent = 'primary' | 'secondary' | 'soft' | 'danger' | 'text' | 'dangerText';
export type ButtonProps = AntButtonProps & { intent?: ButtonIntent };

const intents: Record<ButtonIntent, AntButtonProps> = {
  primary: { type: 'primary' },
  secondary: { type: 'default' },
  soft: { color: 'primary', variant: 'filled' },
  danger: { type: 'primary', danger: true },
  text: { type: 'text' },
  dangerText: { type: 'text', danger: true },
};

const Action = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(function Button(
  { intent, ...props },
  ref,
) {
  return (
    <AntButton
      htmlType="button"
      {...(intent ? intents[intent] : {})}
      {...props}
      ref={ref}
      data-ui="button"
    />
  );
});

export const Button = Object.assign(Action, { Group: AntButton.Group });

// 직접 작성한 표·차트의 가벼운 동작에도 같은 버튼 정렬과 접근성 적용
export function TextButton({
  className = '',
  type = 'button',
  ...props
}: ComponentPropsWithRef<'button'>) {
  return (
    <button {...props} type={type} className={`ui-button ${className}`} data-ui="text-button" />
  );
}

export function TabButton({
  count,
  children,
  ...props
}: ComponentPropsWithRef<'button'> & { count?: number | string }) {
  return (
    <button {...props} type="button" className="ui-tab">
      {children}
      {count != null && <b>{count}</b>}
    </button>
  );
}

// 라벨·설명·오류 상태를 컨트롤과 연결하는 공통 입력 필드
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Form, type FormItemProps } from 'antd';

export type FieldProps = Omit<FormItemProps, 'label' | 'children' | 'htmlFor' | 'help'> & {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  children: ReactNode;
};

export default function Field({ id, label, help, children, extra, ...props }: FieldProps) {
  const helpId = `${id}-help`;
  let control = children;

  if (isValidElement(children)) {
    const element = children as ReactElement<Record<string, unknown>>;
    const describedBy = [
      ...new Set(
        [String(element.props['aria-describedby'] ?? ''), help ? helpId : '']
          .join(' ')
          .split(/\s+/)
          .filter(Boolean),
      ),
    ].join(' ');
    control = cloneElement(element, {
      id: element.props.id ?? id,
      ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    });
  }

  return (
    <Form.Item
      layout="vertical"
      {...props}
      label={label}
      htmlFor={id}
      extra={
        help ? (
          <>
            {extra}
            <span id={helpId}>{help}</span>
          </>
        ) : (
          extra
        )
      }
    >
      {control}
    </Form.Item>
  );
}

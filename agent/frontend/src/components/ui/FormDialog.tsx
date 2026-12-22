// 권한과 검증 결과는 화면에서 전달하고 공통 입력·제출 동작 제공
import { useEffect, type ReactNode } from 'react';
import { Space } from 'antd';
import { Button } from './Button';
import Dialog from './Dialog';

export type FormDialogProps = {
  id: string;
  title: string;
  submitLabel: string;
  cancelLabel?: string;
  submitAriaLabel?: string;
  isOpen: boolean;
  isPending: boolean;
  canSubmit?: boolean;
  submitDisabled?: boolean;
  danger?: boolean;
  wide?: boolean;
  width?: number;
  className?: string;
  headerActions?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  feedback?: ReactNode;
  footerNote?: ReactNode;
  scrollToFeedback?: boolean;
  children: ReactNode;
};

export default function FormDialog({
  id,
  title,
  submitLabel,
  cancelLabel = '취소',
  submitAriaLabel = submitLabel,
  isOpen,
  isPending,
  canSubmit = true,
  submitDisabled = false,
  danger = false,
  wide = false,
  width,
  className,
  headerActions = false,
  onClose,
  onSubmit,
  feedback,
  footerNote,
  scrollToFeedback = false,
  children,
}: FormDialogProps) {
  useEffect(() => {
    if (isOpen && scrollToFeedback) {
      document
        .getElementById(`${id}-form`)
        ?.parentElement?.querySelector<HTMLElement>('[role="alert"]')
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [id, isOpen, scrollToFeedback]);

  if (!isOpen) {
    return null;
  }

  const cancel = (
    <Button intent="secondary" disabled={isPending} onClick={onClose}>
      {cancelLabel}
    </Button>
  );
  return (
    <Dialog
      title={title}
      className={className}
      closable={!headerActions}
      width={width ?? (wide ? 760 : 560)}
      open
      busy={isPending}
      onCancel={onClose}
      footer={
        <>
          {footerNote && <p className="monitor-dialog-note">{footerNote}</p>}
          <Space>
            {!headerActions && cancel}
            {canSubmit && (
              <Button
                intent={danger ? 'secondary' : 'primary'}
                danger={danger}
                htmlType="submit"
                form={`${id}-form`}
                aria-label={submitAriaLabel}
                loading={isPending}
                disabled={isPending || submitDisabled}
              >
                {submitLabel}
              </Button>
            )}
            {headerActions && cancel}
          </Space>
        </>
      }
    >
      <form
        id={`${id}-form`}
        className={wide ? 'monitor-form-grid' : 'monitor-form-stack'}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && !isPending && !submitDisabled) {
            onSubmit();
          }
        }}
      >
        {children}
      </form>
      {feedback}
    </Dialog>
  );
}

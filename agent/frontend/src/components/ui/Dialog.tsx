// 등록·수정 창의 외형과 처리 중 닫기 방지 공유
import { Modal, theme, type ModalProps } from 'antd';
import { monitoringCssVariables } from '../../theme';
import './forms.css';

export type DialogProps = ModalProps & { busy?: boolean };

export default function Dialog({
  busy = false,
  className = '',
  onCancel,
  keyboard,
  closable,
  style,
  ...props
}: DialogProps) {
  const { token } = theme.useToken();
  return (
    <Modal
      centered
      destroyOnHidden
      transitionName=""
      maskTransitionName=""
      mask={{ closable: false }}
      {...props}
      style={{ ...monitoringCssVariables(token), ...style }}
      className={`monitor-form-modal ui-glass ${className}`}
      keyboard={busy ? false : keyboard}
      closable={busy ? { disabled: true } : closable}
      onCancel={(event) => {
        if (!busy) {
          onCancel?.(event);
        }
      }}
    />
  );
}

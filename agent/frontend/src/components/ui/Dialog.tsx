// 등록·수정 창의 외형과 처리 중 닫기 방지 공유
import { Modal, theme, type ModalProps } from 'antd';
import { monitoringCssVariables } from '../../theme';
import './forms.css';
import '../checks/ApiSettingsDialog.css';

export type DialogProps = ModalProps & { busy?: boolean; compact?: boolean };

export default function Dialog({
  busy = false,
  compact = false,
  rootClassName,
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
      data-density={compact ? 'compact' : undefined}
      rootClassName={compact ? `api-settings-dialog ${rootClassName ?? ''}` : rootClassName}
      style={compact ? style : { ...monitoringCssVariables(token), ...style }}
      className={compact ? className : `monitor-form-modal ${className}`}
      keyboard={busy ? false : keyboard}
      closable={closable !== false && busy ? { disabled: true } : closable}
      onCancel={(event) => {
        if (!busy) {
          onCancel?.(event);
        }
      }}
    />
  );
}

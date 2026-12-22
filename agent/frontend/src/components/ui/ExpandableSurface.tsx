import { FullscreenExitOutlined, FullscreenOutlined } from '@ant-design/icons';
import { Modal } from 'antd';
import { useRef, useState, type ComponentProps } from 'react';
import Surface from './Surface';
import { TextButton } from './Button';

type Props = ComponentProps<typeof Surface> & { 'aria-label': string };

export default function ExpandableSurface({ action, ...props }: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  const label = props['aria-label'] + (open ? ' 전체 화면 닫기' : ' 전체 화면');
  const panel = (
    <Surface
      {...props}
      action={
        <>
          {action}
          <TextButton
            className="ui-panel-zoom"
            title={label}
            aria-label={label}
            aria-haspopup="dialog"
            ref={open ? undefined : trigger}
            onClick={open ? close : () => setOpen(true)}
          >
            {open ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
          </TextButton>
        </>
      }
    />
  );
  return open ? (
    <Modal
      open
      centered
      getContainer={false}
      className="ui-panel-dialog"
      width="calc(100vw - 32px)"
      aria-label={props['aria-label']}
      onCancel={close}
      closable={false}
      footer={null}
      transitionName=""
      maskTransitionName=""
      styles={{ container: { padding: 0 } }}
    >
      {panel}
    </Modal>
  ) : (
    panel
  );
}

// 넓은 화면에서는 목록 옆에 상세를 유지하고 작은 화면에서는 접근성 Drawer 사용
import { Card, Drawer, Grid, theme, type DrawerProps } from 'antd';
import { monitoringCssVariables } from '../theme';
import { useEffect } from 'react';

type Props = Pick<
  DrawerProps,
  | 'className'
  | 'title'
  | 'open'
  | 'size'
  | 'extra'
  | 'onClose'
  | 'closable'
  | 'children'
  | 'aria-label'
>;
export default function DetailPanel(props: Props) {
  const screens = Grid.useBreakpoint();
  const { token } = theme.useToken();
  const inline = screens.xl === true;
  useEffect(() => {
    if (!inline || !props.open) {
      return;
    }
    const close = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
      ) {
        props.onClose?.(event as unknown as Parameters<NonNullable<DrawerProps['onClose']>>[0]);
      }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [inline, props.open, props.onClose]);
  if (!inline) {
    return (
      <Drawer
        {...props}
        rootClassName="monitor-glass-drawer ui-glass"
        rootStyle={monitoringCssVariables(token)}
      />
    );
  }
  return props.open ? (
    <Card
      className={`monitor-inline-detail monitor-list-card ${props.className ?? ''}`}
      size="small"
      title={props.title}
      extra={props.extra}
      role="region"
      aria-label={props['aria-label'] ?? String(props.title)}
    >
      {props.children}
    </Card>
  ) : null;
}

// 로그인·워크스페이스·포털에서 동일한 컨트롤 설정과 테마 공유
import type { ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import koKR from 'antd/locale/ko_KR';
import { DownOutlined, LoadingOutlined } from '@ant-design/icons';
import { getMonitoringTheme, useTheme } from '../../theme';
import './controls.css';

export default function UiProvider({
  children,
  surface = 'default',
}: {
  children: ReactNode;
  surface?: 'default' | 'glass';
}) {
  const appearance = useTheme();

  return (
    <ConfigProvider
      locale={koKR}
      theme={getMonitoringTheme(appearance)}
      button={{ className: 'ui-action', loadingIcon: <LoadingOutlined aria-hidden spin /> }}
      input={{ className: 'ui-input' }}
      modal={{ classNames: { root: surface === 'glass' ? 'monitor-glass-modal ui-glass' : '' } }}
      select={{
        className: 'ui-select',
        suffixIcon: <DownOutlined />,
        classNames: {
          popup: { root: `ui-select-menu${surface === 'glass' ? ' ui-select-menu--glass' : ''}` },
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
}

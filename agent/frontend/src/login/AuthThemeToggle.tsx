import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { Button } from '../components/ui';
import { setTheme, useTheme } from '../theme';

export function AuthThemeToggle() {
  const dark = useTheme() === 'dark';
  return (
    <Button
      className="login-theme-toggle"
      htmlType="button"
      icon={dark ? <SunOutlined /> : <MoonOutlined />}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
      aria-label={dark ? '라이트 모드로 전환' : '다크 모드로 전환'}
      shape="circle"
    />
  );
}

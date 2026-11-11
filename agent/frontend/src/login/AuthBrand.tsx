// 공개 인증 화면에서 브랜드와 테마 전환 공유
import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { useEffect } from 'react';
import { Button } from '../components/ui';
import { setTheme, useTheme } from '../theme';

export default function AuthBrand() {
  const dark = useTheme() === 'dark';
  useEffect(() => {
    const update = () =>
      document.documentElement.toggleAttribute('data-login-paused', document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      document.documentElement.removeAttribute('data-login-paused');
    };
  }, []);
  return (
    <>
      <Button
        className="login-theme-toggle"
        htmlType="button"
        icon={dark ? <SunOutlined /> : <MoonOutlined />}
        onClick={() => setTheme(dark ? 'light' : 'dark')}
        aria-label={dark ? '라이트 모드로 전환' : '다크 모드로 전환'}
        shape="circle"
      />
      <div className="login-brand">
        <img src="/monitoring.svg" alt="Monitoring" width={28} height={28} />
        <span>Monitoring</span>
      </div>
    </>
  );
}

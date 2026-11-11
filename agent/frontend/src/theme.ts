// 화면 모드 저장 및 차트·공통 화면 갱신
import { useSyncExternalStore, type CSSProperties } from 'react';
import { theme as antTheme, type ThemeConfig, type GlobalToken } from 'antd';

export type Theme = 'light' | 'dark';
const storageKey = 'monitoring.theme';
const themeEvent = 'monitoring-theme-change';

// 전환 전 브랜드 색상과 글꼴을 공식 디자인 토큰으로 공유
export function getMonitoringTheme(appearance: Theme): ThemeConfig {
  const dark = appearance === 'dark';
  return {
    // 다크 알고리즘이 시안의 브랜드·상태 색을 다시 어둡게 만들지 않도록 고정
    algorithm: dark
      ? (seed, map) => ({
          ...antTheme.darkAlgorithm(seed, map),
          colorPrimary: '#c4b5fd',
          colorPrimaryText: '#c4b5fd',
          colorPrimaryBg: '#2a1e49',
          colorSuccess: '#76dbad',
          colorSuccessText: '#76dbad',
          colorError: '#ff9da6',
          colorErrorText: '#ff9da6',
          colorWarning: '#f5c864',
          colorWarningText: '#f5c864',
        })
      : antTheme.defaultAlgorithm,
    components: {
      Button: {
        borderRadius: 6,
        paddingInline: 12,
        defaultShadow: 'none',
        primaryShadow: 'none',
        colorError: dark ? '#ff9da6' : '#b42318',
        colorErrorHover: dark ? '#ffbdc3' : '#912018',
        colorErrorActive: dark ? '#f58490' : '#7a1c14',
      },
      Select: {
        colorBgElevated: dark ? '#101f33' : '#ffffff',
        optionHeight: 32,
        optionPadding: '5px 12px',
        optionSelectedFontWeight: 600,
        optionSelectedBg: dark ? '#2a1e49' : '#ede9fe',
        borderRadius: 6,
      },
      Input: { borderRadius: 6 },
      InputNumber: { borderRadius: 6 },
      Form: { itemMarginBottom: 16, verticalLabelPadding: '0 0 8px' },
      Card: { headerFontSizeSM: 17, headerHeightSM: 52 },
      Tag: dark ? {} : { green7: '#237804' },
    },
    token: {
      fontFamily: '"Pretendard Variable", Pretendard, sans-serif',
      colorSuccess: dark ? '#76dbad' : '#237804',
      colorError: dark ? '#ff9da6' : '#b42318',
      colorWarning: dark ? '#f5c864' : '#8a5700',
      colorPrimary: dark ? '#c4b5fd' : '#5b21b6',
      colorPrimaryBg: dark ? '#2a1e49' : '#ede9fe',
      colorTextLightSolid: dark ? '#201039' : '#ffffff',
      colorBgLayout: dark ? '#081321' : '#f5f7fb',
      colorBgContainer: dark ? '#101f33' : '#ffffff',
      colorBgElevated: dark ? '#11243b' : '#ffffff',
      colorText: dark ? '#e8f0fb' : '#101828',
      colorTextSecondary: dark ? '#b4c5dc' : '#475467',
      colorTextTertiary: dark ? '#91a8c4' : '#667085',
      colorTextDescription: dark ? '#b4c5dc' : '#475467',
      colorBorder: dark ? '#3a5573' : '#b9c7d8',
      colorBorderSecondary: dark ? '#2b415b' : '#dce3ed',
      colorLink: dark ? '#c4b5fd' : '#5b21b6',
      colorLinkHover: dark ? '#ddd6fe' : '#4c1d95',
      colorLinkActive: dark ? '#ddd6fe' : '#4c1d95',
      borderRadius: 8,
    },
  };
}

// Ant Design과 직접 작성한 UI가 같은 색상 토큰을 사용하도록 연결
export function monitoringCssVariables(token: GlobalToken): CSSProperties {
  return {
    '--ui-canvas': token.colorBgLayout,
    '--ui-surface': token.colorBgContainer,
    '--ui-elevated': token.colorBgElevated,
    '--ui-text': token.colorText,
    '--ui-secondary': token.colorTextSecondary,
    '--ui-muted': token.colorTextTertiary,
    '--ui-border': token.colorBorderSecondary,
    '--ui-input-border': token.colorBorder,
    '--ui-brand': token.colorPrimary,
    '--ui-brand-soft': token.colorPrimaryBg,
    '--ui-on-brand': token.colorTextLightSolid,
    '--ui-success': token.colorSuccess,
    '--ui-danger': token.colorError,
    '--ui-warning': token.colorWarning,
    '--ui-font': token.fontFamily,
  } as CSSProperties;
}

export function initializeTheme() {
  let theme: Theme = 'dark';
  try {
    if (localStorage.getItem(storageKey) === 'light') {
      theme = 'light';
    }
  } catch {
    // 저장소 접근이 제한된 브라우저에서는 현재 탭에만 적용
  }
  document.documentElement.dataset.theme = theme;
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // 저장 실패와 관계없이 현재 화면 모드 적용
  }
  window.dispatchEvent(new Event(themeEvent));
}

function subscribe(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      initializeTheme();
      listener();
    }
  }
  window.addEventListener(themeEvent, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(themeEvent, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'),
    () => 'dark',
  );
}

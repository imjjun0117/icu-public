// 화면 모드 저장 및 차트·공통 화면 갱신
import { useSyncExternalStore, type CSSProperties } from 'react';
import { theme as antTheme, type ThemeConfig, type GlobalToken } from 'antd';

export type Theme = 'light' | 'dark';
const storageKey = 'monitoring.theme';
const themeEvent = 'monitoring-theme-change';

// 포털에서 열리는 모달과 드롭다운도 화면과 같은 색상을 사용한다.
export function getMonitoringTheme(appearance: Theme): ThemeConfig {
  const dark = appearance === 'dark';
  return {
    // 다크 알고리즘이 브랜드·상태 색을 다시 어둡게 만들지 않도록 고정
    algorithm: dark
      ? (seed, map) => ({
          ...antTheme.darkAlgorithm(seed, map),
          colorPrimary: '#2666ad',
          colorPrimaryText: '#a6c7ee',
          colorPrimaryBg: '#293e54',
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
        colorBgElevated: dark ? '#20262e' : '#ffffff',
        optionHeight: 32,
        optionPadding: '5px 12px',
        optionSelectedFontWeight: 600,
        optionSelectedBg: dark ? '#293e54' : '#eaf1fb',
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
      colorPrimary: '#2666ad',
      colorPrimaryBg: dark ? '#293e54' : '#eaf1fb',
      colorTextLightSolid: '#ffffff',
      colorBgLayout: dark ? '#15191f' : '#f4f6f9',
      colorBgContainer: dark ? '#20262e' : '#ffffff',
      colorBgElevated: dark ? '#20262e' : '#ffffff',
      colorText: dark ? '#e8f0fb' : '#101828',
      colorTextSecondary: dark ? '#b4c5dc' : '#475467',
      colorTextTertiary: dark ? '#91a8c4' : '#667085',
      colorTextDescription: dark ? '#b4c5dc' : '#475467',
      colorBorder: dark ? '#404d60' : '#d6e0ec',
      colorBorderSecondary: dark ? '#2b415b' : '#dce3ed',
      colorLink: dark ? '#a6c7ee' : '#245fa6',
      colorLinkHover: dark ? '#c4ddfa' : '#17487f',
      colorLinkActive: dark ? '#c4ddfa' : '#17487f',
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

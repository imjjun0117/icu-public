import { expect, test } from 'vitest';
import { theme } from 'antd';
import { getMonitoringTheme, monitoringCssVariables } from './theme';

test.each([
  ['light', '#5b21b6', '#237804', '#b42318'],
  ['dark', '#c4b5fd', '#76dbad', '#ff9da6'],
] as const)(
  'Figma %s colors survive Ant Design token derivation',
  (appearance, brand, success, error) => {
    const tokens = theme.getDesignToken(getMonitoringTheme(appearance));
    expect(tokens.colorPrimary).toBe(brand);
    expect(tokens.colorSuccess).toBe(success);
    expect(tokens.colorError).toBe(error);
    expect(monitoringCssVariables(tokens)).toMatchObject({
      '--ui-brand': brand,
      '--ui-success': success,
      '--ui-danger': error,
      '--ui-surface': tokens.colorBgContainer,
      '--ui-border': tokens.colorBorderSecondary,
    });
    expect(tokens.fontFamily).toContain('Pretendard Variable');
  },
);

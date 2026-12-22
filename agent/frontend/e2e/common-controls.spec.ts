import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

for (const appearance of ['light', 'dark'] as const) {
  test(`공통 컨트롤 ${appearance}: SPA 이동·포털·모달·키보드 선택 유지`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(
      (value) => localStorage.setItem('monitoring.theme', value),
      appearance,
    );
    await page
      .context()
      .addCookies([{ name: 'XSRF-TOKEN', value: 'controls-test', url: 'http://127.0.0.1:5173' }]);
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      let json: object = { items: [], total: 0, page: 0, size: 50 };
      if (path.endsWith('/session/me')) {
        json = { username: '운영자', role: 'ADMIN' };
      } else if (path.endsWith('/instances')) {
        json = {
          items: [
            {
              project_id: 'example',
              instance_id: 'prod',
              display_name: '운영',
              enabled: true,
              status: 'DOWN',
              collection_status: 'UP',
              last_seen_at: '2026-12-21T12:29:54Z',
            },
          ],
          total: 1,
        };
      } else if (path.endsWith('/logs')) {
        json = [];
      } else if (path.endsWith('/thresholds/rules')) {
        json = { rules: [], revision: 0 };
      } else if (path.endsWith('/resources')) {
        json = { latest: {}, disks: [], history: [], disk_history: [] };
      } else if (path.endsWith('/projects')) {
        json = {
          items: [
            {
              project_id: 'example',
              display_name: '예시 프로젝트',
              enabled: true,
              status: 'UP',
              instances: [],
            },
          ],
          total: 1,
          page: 0,
          size: 50,
        };
      } else if (path.endsWith('/dashboard')) {
        json = {
          projects: [],
          failed_api_count: 0,
          expiring_certificate_count: 0,
          service_balances: [],
          status_causes: [],
          history: { resources: [], api: [] },
        };
      } else if (path.endsWith('/xlog')) {
        json = {
          items: [],
          summary: { count: 0, errors: 0, average_ms: 0, p95_ms: 0 },
          enabled_projects: 0,
          eligible_instances: 0,
          connected_instances: 0,
        };
      }
      return route.fulfill({ json });
    });
    await page.goto('/?project=example');
    await page.locator('.dashboard-top').waitFor();
    await page.evaluate(() => {
      document.body.dataset.controlNavigationProbe = 'sameDocument';
    });
    const cases: object[] = [];
    for (const route of [
      '/',
      '/incidents',
      '/resources',
      '/api-monitoring',
      '/xlog',
      '/logs',
      '/certificates',
      '/settings/projects',
      '/settings/thresholds',
    ]) {
      const menu = page.getByRole('menu', { name: '주 메뉴', exact: true });
      const names: Record<string, string> = {
        '/': '종합 현황',
        '/incidents': '장애 관리',
        '/resources': '자원 현황',
        '/api-monitoring': 'API 모니터링',
        '/xlog': 'XLog',
        '/logs': '실시간 로그',
        '/certificates': '인증서 관리',
        '/settings/projects': '프로젝트 관리',
        '/settings/thresholds': '장애 규칙 등록',
      };
      if (route !== '/') {
        if (route === '/settings/projects') {
          await menu.getByText('설정', { exact: true }).click();
        }
        await menu.getByRole('link', { name: names[route], exact: true }).click();
      }
      await expect(page.locator('body')).toHaveAttribute(
        'data-control-navigation-probe',
        'sameDocument',
      );
      await expect(page.getByText('화면을 불러오는 중입니다.', { exact: true })).toBeHidden();
      await expect(page.locator('.dashboard-top h1')).toHaveText(names[route]);
      await expect(page.getByRole('menu', { name: '주 메뉴', exact: true })).toBeVisible();
      await expect(page.locator('.ant-select:not(.ui-select)')).toHaveCount(0);
      await expect(page.locator('.ant-btn:not(.ui-action)')).toHaveCount(0);
      if (route !== '/settings/projects') {
        const summary = page.locator('.dashboard-top .dashboard-summary');
        await expect(summary).toContainText('수집 정상');
        await expect(summary.locator('time')).toHaveAttribute('datetime', '2026-12-21T12:29:54Z');
      }
      const selector = page.locator('.dashboard-project-filter .ui-select');
      await selector.getByRole('combobox').click();
      const popup = page.locator('.ui-select-menu:visible');
      await expect(popup).toBeVisible();
      await expect(popup.getByText('전체 프로젝트', { exact: true })).toHaveCount(0);
      await expect(popup).not.toHaveClass(/ant-slide-up-(appear|enter)/);
      await expect(popup.getByRole('textbox', { name: '프로젝트명·ID 검색' })).toBeVisible();
      const geometry = await selector.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const arrow = node.querySelector('.ant-select-suffix')!.getBoundingClientRect();
        const popup = document.querySelector('.ui-select-menu:not(.ant-select-dropdown-hidden)')!;
        const menu = popup.getBoundingClientRect();
        const style = getComputedStyle(popup);
        const option = popup.querySelector('.ant-select-item-option')!;
        return {
          width: box.width,
          popupWidth: menu.width,
          leftError: Math.abs(box.x - menu.x),
          arrowCenter: Math.abs(arrow.y + arrow.height / 2 - box.y - box.height / 2),
          arrowRight: box.right - arrow.right,
          padding: style.padding,
          optionHeight: option.getBoundingClientRect().height,
          optionLineHeight: getComputedStyle(option).lineHeight,
          background: style.backgroundColor,
        };
      });
      expect(geometry.popupWidth).toBe(254);
      expect(geometry.leftError).toBeLessThanOrEqual(1);
      expect(geometry.arrowCenter).toBeLessThanOrEqual(1);
      expect(geometry.padding).toBe('5px');
      expect(geometry.optionHeight).toBeGreaterThanOrEqual(32);
      expect(geometry.optionLineHeight).toBe('20px');
      expect(geometry.background).toBe(
        appearance === 'dark' ? 'rgb(32, 38, 46)' : 'rgb(255, 255, 255)',
      );
      await page.keyboard.press('Escape');
      await expect(popup).toBeHidden();
      await expect(selector.locator('.ant-select-suffix')).toHaveCSS('transform', 'none');
      const fields = await page.locator('.dashboard-top .ui-select:visible').evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          const arrow = node.querySelector('.ant-select-suffix')!.getBoundingClientRect();
          return {
            right: box.right - arrow.right,
            center: Math.abs(arrow.y + arrow.height / 2 - box.y - box.height / 2),
          };
        }),
      );
      for (const field of fields) {
        expect(Math.abs(field.right - 12)).toBeLessThanOrEqual(1);
        expect(field.center).toBeLessThanOrEqual(1);
      }
      cases.push({ route, fields, ...geometry });
    }
    await page.goto('/settings/projects?project=example');
    await page.getByRole('button', { name: '프로젝트 등록', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '1 / 3 · 프로젝트 정보', exact: true });
    await expect(dialog).toBeVisible();
    const field = dialog.getByRole('textbox', { name: '프로젝트 ID' });
    await field.fill('draft-project');
    const select = dialog.getByRole('combobox').first();
    await select.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.ui-select-menu:visible')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('draft-project');
    await expect(dialog.locator('.ant-btn:not(.ui-action)')).toHaveCount(0);
    mkdirSync('../../.run/common-controls', { recursive: true });
    await page.screenshot({ path: `../../.run/common-controls/browser-modal-${appearance}.png` });
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/xlog?project=example');
    const mobileSelect = page.locator('.xl-actions .ant-select').first();
    await mobileSelect.getByRole('combobox').click();
    const mobilePopup = page.locator('.ui-compact-menu:visible');
    await expect(mobilePopup).toBeVisible();
    await expect
      .poll(async () => (await mobilePopup.boundingBox())!.width)
      .toBe((await mobileSelect.boundingBox())!.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
    writeFileSync(
      `../../.run/common-controls/browser-${appearance}.json`,
      JSON.stringify(cases, null, 2),
    );
  });
}

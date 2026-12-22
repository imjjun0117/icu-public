import { expect, test } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const template = readFileSync(resolve('../../agent/src/main/resources/login-page.html'), 'utf8');
const captures = resolve('../../.run/glass-implementation');

for (const appearance of ['light', 'dark']) {
  for (const width of [390, 1440]) {
    test(`인증 폼 ${appearance} ${width}: 시안 배치와 테마 전환·입력 검증 유지`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.addInitScript(
        (theme) => localStorage.setItem('monitoring.theme', theme),
        appearance,
      );
      await page.route(/\/(login|password-change)(\?.*)?$/, (route) => {
        return route.fulfill({
          contentType: 'text/html',
          body: template
            .replaceAll('{{CSRF_TOKEN}}', 'visual-test-token')
            .replace('{{LOGIN_ERROR}}', 'false')
            .replace('{{AUTH_PAGE}}', 'login')
            .replace('{{PANEL_CLASS}}', '')
            .replace('{{ERROR}}', ''),
        });
      });
      mkdirSync(captures, { recursive: true });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/login');
      await expect(page.locator('.login-form-content')).toBeVisible();
      const wave = () =>
        page
          .locator('.login-brand-panel')
          .evaluate((panel) => getComputedStyle(panel, '::before').animationName);
      await expect(page.locator('.login-entry')).toHaveCSS('animation-name', 'login-form-in');
      expect(await wave()).toBe('login-wave-in');
      await expect(page.getByRole('img', { name: 'ICU' })).toBeVisible();
      await expect(page.getByRole('link', { name: '회원가입' })).toHaveCount(0);
      await expect(page.locator('.login-entry a[target="_blank"]')).toHaveCount(0);
      const username = page.getByLabel('아이디', { exact: true });
      await username.fill('operator');
      await page.getByRole('button', { name: /모드로 전환/ }).click();
      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        appearance === 'dark' ? 'light' : 'dark',
      );
      await expect(username).toHaveValue('operator');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expect(page.locator('.login-entry')).toHaveCSS('animation-name', 'none');
      expect(await wave()).toBe('none');
      await page.getByRole('button', { name: /모드로 전환/ }).click();
      for (const path of ['/login', '/password-change']) {
        await page.goto(path);
        await expect(page.locator('.login-form-content')).toBeVisible();
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          return document.fonts.ready;
        });
        const layout = await page.evaluate(() => {
          const panel = document.querySelector('.login-panel')!;
          const rect = panel.getBoundingClientRect();
          return {
            width: rect.width,
            centered: Math.abs(rect.x + rect.width / 2 - innerWidth / 2) <= 1,
            fits: document.documentElement.scrollWidth === innerWidth,
            background: getComputedStyle(panel).backgroundColor,
            inputHeights: [...panel.querySelectorAll('input:not([type="hidden"])')].map(
              (node) =>
                (node.closest('.ant-input-affix-wrapper') ?? node).getBoundingClientRect().height,
            ),
          };
        });
        expect(layout.centered).toBe(true);
        expect(layout.fits).toBe(true);
        expect(layout.background).toBe(
          appearance === 'dark' ? 'rgb(35, 39, 45)' : 'rgb(255, 255, 255)',
        );
        expect(layout.width).toBe(width === 390 ? 354 : 1120);
        expect(layout.inputHeights).toEqual(width === 390 ? [46, 46] : [48, 48]);
        await page.screenshot({
          path: resolve(captures, `${path.slice(1)}-${appearance}-${width}.png`),
          fullPage: true,
        });
      }
      await expect(page.locator('input[autocomplete="new-password"]')).toHaveCount(2);
    });
  }
}

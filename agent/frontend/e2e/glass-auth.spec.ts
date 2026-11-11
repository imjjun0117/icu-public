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
      await page.route(/\/(login|signup)(\?.*)?$/, (route) => {
        const signup = new URL(route.request().url()).pathname === '/signup';
        return route.fulfill({
          contentType: 'text/html',
          body: template
            .replaceAll('{{CSRF_TOKEN}}', 'visual-test-token')
            .replace('{{LOGIN_ERROR}}', 'false')
            .replace('{{AUTH_PAGE}}', signup ? 'signup' : 'login')
            .replace('{{PANEL_CLASS}}', signup ? 'auth-panel--signup' : '')
            .replace('{{ERROR}}', ''),
        });
      });
      mkdirSync(captures, { recursive: true });
      await page.goto('/login');
      await expect(page.locator('.login-form-content')).toBeVisible();
      const username = page.getByLabel('아이디', { exact: true });
      await username.fill('operator');
      await page.getByRole('button', { name: /모드로 전환/ }).click();
      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        appearance === 'dark' ? 'light' : 'dark',
      );
      await expect(username).toHaveValue('operator');
      await page.getByRole('button', { name: /모드로 전환/ }).click();
      for (const path of ['/login', '/signup']) {
        await page.goto(path);
        await expect(
          page.locator(path === '/login' ? '.login-form-content' : '.auth-field-grid'),
        ).toBeVisible();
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
        expect(layout.background).toBe('rgba(0, 0, 0, 0)');
        expect(layout.width).toBe(width === 390 ? 342 : path === '/login' ? 380 : 496);
        expect(layout.inputHeights.every((height) => height === 48)).toBe(true);
        await page.screenshot({
          path: resolve(captures, `${path.slice(1)}-${appearance}-${width}.png`),
          fullPage: true,
        });
      }
      await page.getByLabel('이름', { exact: true }).fill('홍길동');
      await page.getByLabel('이메일', { exact: true }).fill('operator@example.com');
      await page.getByLabel('아이디', { exact: true }).fill('operator');
      await page.getByLabel('비밀번호', { exact: true }).fill('long-enough-password');
      await page.getByLabel('비밀번호 확인', { exact: true }).fill('different-password');
      await page.getByRole('button', { name: '가입 신청', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('비밀번호가 일치하지 않습니다.');
    });
  }
}

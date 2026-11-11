import { chromium, webkit, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const template = readFileSync(resolve('../../agent/src/main/resources/login-page.html'), 'utf8');

for (const browserName of ['chromium', 'webkit'] as const) {
  test.describe(`모바일 입력 ${browserName}`, () => {
    for (const theme of ['light', 'dark']) {
      test(`${theme}: 입력 글꼴 하한과 포커스 전후 배율 유지`, async ({ baseURL }) => {
        test.setTimeout(60_000);
        const browser = await (browserName === 'chromium' ? chromium : webkit).launch();
        try {
          const context = await browser.newContext({ baseURL, isMobile: true, hasTouch: true });
          const page = await context.newPage();
          await page.addInitScript(
            (value) => localStorage.setItem('monitoring.theme', value),
            theme,
          );
          await page.route(/\/(login|signup)$/, (route) => {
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
          for (const width of [390, 844]) {
            await page.setViewportSize({ width, height: width === 390 ? 844 : 390 });
            for (const path of ['/login', '/signup']) {
              await page.goto(path);
              await expect(
                page.locator(path === '/login' ? '.login-fields' : '.auth-field-grid'),
              ).toBeVisible();
              const inputs = page.locator('.login-panel input:not([type="hidden"])');
              for (const input of await inputs.all()) {
                expect(
                  await input.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
                ).toBeGreaterThanOrEqual(16);
                const before = await page.evaluate(() => window.visualViewport?.scale ?? 1);
                await input.tap();
                expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(before);
              }
              expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
              const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
              expect(viewport).not.toMatch(/maximum-scale|user-scalable\s*=\s*(?:no|0)/);
            }
          }
          // 검색·숫자·긴 메모에도 같은 하한 적용 및 큰 부모 글꼴 유지
          const native = await page.evaluate(() => {
            const form = document.createElement('div');
            form.innerHTML =
              '<input type="number" style="font-size:12px"><input type="search" class="ant-select-input" style="font-size:12px"><textarea style="font-size:12px"></textarea><select style="font-size:12px"><option>선택</option></select><div contenteditable="true" style="font-size:12px">메모</div><div style="font-size:20px"><input type="text"></div>';
            document.body.appendChild(form);
            // 실제 폼처럼 테두리를 지정해 WebKit의 OS 기본 위젯 글꼴 대신 CSS 글꼴 검사
            for (const node of form.querySelectorAll<HTMLElement>('input, textarea, select')) {
              node.style.border = '1px solid transparent';
            }
            return [...form.querySelectorAll('input, textarea, select, [contenteditable]')].map(
              (node) => parseFloat(getComputedStyle(node).fontSize),
            );
          });
          expect(native, JSON.stringify(native)).toEqual([16, 16, 16, 16, 16, 20]);
        } finally {
          await browser.close();
        }
      });
    }
  });
}

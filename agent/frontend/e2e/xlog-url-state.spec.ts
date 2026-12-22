import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const credentials = JSON.parse(
  readFileSync(resolve(process.cwd(), '../../.run/e2e/credentials.json'), 'utf8'),
) as { username: string; password: string };

test('XLog browser history restores request tabs and query parameters', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('textbox', { name: '아이디' }).fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('heading', { name: '종합 현황' })).toBeVisible();

  await page.goto('/xlog');
  const errors = page.getByRole('button', { name: /^HTTP 오류/ });
  await expect(errors).toHaveAttribute('aria-pressed', 'false');
  await errors.click();
  await expect(page).toHaveURL(/errorsOnly=true/);
  await expect(errors).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page).not.toHaveURL(/errorsOnly=true/);
  await expect(errors).toHaveAttribute('aria-pressed', 'false');
  await page.goForward();
  await expect(page).toHaveURL(/errorsOnly=true/);
  await expect(errors).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'XLog 요청 목록' })).toBeVisible();
});

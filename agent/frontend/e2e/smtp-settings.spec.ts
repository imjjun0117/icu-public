import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mockSettings } from './fixtures/settings';

for (const theme of ['light', 'dark']) {
  test(`SMTP ${theme}: 고정 카드·비밀번호 유지·연결·발송·실패·초기화`, async ({ page, context }) => {
    test.setTimeout(90_000);
    await mockSettings(page);
    await page.setViewportSize({ width: 1440, height: 1040 });
    await page.addInitScript((value) => localStorage.setItem('monitoring.theme', value), theme);
    await context.addCookies([{ name: 'XSRF-TOKEN', value: 'smtp-test', url: 'http://127.0.0.1:5173' }]);
    let saved = { host: 'smtp.example.com', port: 587, security: 'STARTTLS', authentication: true, username: 'monitor@example.com', passwordConfigured: true, senderEmail: 'monitor@example.com', senderName: 'Monitoring 모니터링', enabled: true };
    let fail = false;
    let sends = 0;
    await page.route('**/api/v1/settings/smtp**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/connect')) {
        await route.fulfill({ json: { state: fail ? 'FAILED' : 'CONNECTED', code: fail ? 'SMTP_AUTH_FAILED' : 'SMTP_CONNECTED', checkedAt: new Date().toISOString() } });
      } else if (path.endsWith('/send-test')) {
        sends++;
        expect(request.postDataJSON().recipient).toBe('alerts@example.com');
        await route.fulfill({ json: { state: 'SENT', code: 'SMTP_TEST_SENT', checkedAt: new Date().toISOString() } });
      } else {
        if (request.method() === 'PUT') {
          const { password, ...fields } = request.postDataJSON();
          expect(password).toBe('');
          saved = { ...fields, passwordConfigured: true };
        }
        await route.fulfill({ json: saved });
      }
    });
    await page.goto('/settings/smtp?project=sample-a');
    const form = page.getByRole('form', { name: 'SMTP 설정', exact: true });
    await expect(form).toBeVisible();
    const cards = form.locator('.smtp-card');
    await expect(cards).toHaveCount(4);
    const boxes = await cards.evaluateAll((nodes) => nodes.map((node) => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
    expect(boxes).toEqual([{ x: 256, y: 186, width: 564, height: 320 }, { x: 844, y: 186, width: 564, height: 320 }, { x: 256, y: 530, width: 564, height: 320 }, { x: 844, y: 530, width: 564, height: 320 }]);
    const saveBefore = await form.locator('.smtp-save').boundingBox();
    await expect(page.getByLabel('비밀번호', { exact: true })).toHaveValue('');
    await expect(page.getByRole('button', { name: '테스트 메일 발송', exact: true })).toBeDisabled();
    mkdirSync('../../.run/figma-glass-rollout/source', { recursive: true });
    await page.screenshot({ path: `../../.run/figma-glass-rollout/source/smtp-draft-${theme}.png`, fullPage: true });
    await page.getByRole('button', { name: '연결 테스트', exact: true }).click();
    await expect(form.getByText('연결됨', { exact: true })).toBeVisible();
    await page.getByLabel('수신 이메일', { exact: true }).fill('alerts@example.com');
    await page.getByRole('button', { name: '테스트 메일 발송', exact: true }).click();
    await expect(form.getByText('테스트 메일을 발송했습니다.')).toBeVisible();
    expect(sends).toBe(1);
    expect(await form.locator('.smtp-save').boundingBox()).toEqual(saveBefore);
    await page.screenshot({ path: `../../.run/figma-glass-rollout/source/smtp-sent-${theme}.png`, fullPage: true });
    fail = true;
    await page.getByRole('button', { name: '다시 연결 테스트', exact: true }).click();
    await expect(form.getByText('연결 실패', { exact: true })).toBeVisible();
    expect(await form.locator('.smtp-save').boundingBox()).toEqual(saveBefore);
    await page.screenshot({ path: `../../.run/figma-glass-rollout/source/smtp-failed-${theme}.png`, fullPage: true });
    await page.getByLabel('발신자 이름', { exact: true }).fill('운영 알림');
    await expect(form.getByRole('button', { name: '저장', exact: true })).toBeEnabled();
    await form.getByRole('button', { name: '저장', exact: true }).click();
    await expect(form.getByText('SMTP 설정을 저장했습니다.')).toBeVisible();
    await page.getByLabel('발신자 이름', { exact: true }).fill('초기화할 값');
    await form.getByRole('button', { name: '초기화', exact: true }).click();
    await expect(page.getByLabel('발신자 이름', { exact: true })).toHaveValue('운영 알림');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
}

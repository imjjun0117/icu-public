import { expect, test } from '@playwright/test';
import { mockSettings } from './fixtures/settings';

for (const theme of ['light', 'dark']) {
  test(`SMTP ${theme}: 설정·발송 경로·오류 복구·변경 취소`, async ({ page, context }, testInfo) => {
    test.setTimeout(90_000);
    await mockSettings(page);
    await page.setViewportSize({ width: 1440, height: 1040 });
    await page.addInitScript((value) => localStorage.setItem('monitoring.theme', value), theme);
    await context.addCookies([
      { name: 'XSRF-TOKEN', value: 'smtp-test', url: 'http://127.0.0.1:5173' },
    ]);
    let saved = {
      host: 'smtp.example.com',
      port: 587,
      security: 'STARTTLS',
      authentication: true,
      username: 'monitor@example.com',
      passwordConfigured: true,
      senderEmail: 'monitor@example.com',
      senderName: 'ICU 모니터링',
      enabled: true,
    };
    let fail = '';
    let sends = 0;
    await page.route('**/api/v1/settings/smtp**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/connect')) {
        await route.fulfill({
          json: {
            state: fail ? 'FAILED' : 'CONNECTED',
            code: fail || 'SMTP_CONNECTED',
            checkedAt: new Date().toISOString(),
          },
        });
      } else if (path.endsWith('/send-test')) {
        sends++;
        expect(request.postDataJSON().recipient).toBe('alerts@example.com');
        await route.fulfill({
          json: {
            state: sends === 1 ? 'SENT' : 'FAILED',
            code: sends === 1 ? 'SMTP_TEST_SENT' : 'SMTP_SEND_FAILED',
            checkedAt: new Date().toISOString(),
          },
        });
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
    const panel = page.getByRole('region', { name: '발송 테스트' });
    const editor = await form.boundingBox();
    const testPanel = await panel.boundingBox();
    expect(testPanel!.x).toBeGreaterThanOrEqual(editor!.x + editor!.width - 1);
    expect(testPanel!.y).toBeCloseTo(editor!.y, 0);
    const save = page.getByRole('button', { name: '저장', exact: true });
    await expect(save).toBeDisabled();
    const saveBefore = await save.boundingBox();
    const host = form.getByRole('textbox', { name: 'SMTP 호스트' });
    expect((await form.locator('.ant-select').boundingBox())!.height).toBe(
      (await host.boundingBox())!.height,
    );
    await expect(page.getByLabel('비밀번호', { exact: true })).toHaveValue('');
    await expect(
      page.getByRole('button', { name: '테스트 메일 발송', exact: true }),
    ).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath(`smtp-draft-${theme}.png`), fullPage: true });
    await page.getByRole('button', { name: '연결 테스트', exact: true }).click();
    await expect(page.getByText('연결됨', { exact: true })).toBeVisible();
    await page.getByLabel('수신 이메일', { exact: true }).fill('alerts@example.com');
    await page.getByRole('button', { name: '테스트 메일 발송', exact: true }).click();
    await expect(page.getByText('테스트 메일을 발송했습니다.')).toBeVisible();
    expect(sends).toBe(1);
    expect(await save.boundingBox()).toEqual(saveBefore);
    await page.screenshot({ path: testInfo.outputPath(`smtp-sent-${theme}.png`), fullPage: true });
    await page.getByRole('button', { name: '다시 발송' }).click();
    await expect(panel.getByText('발송 실패', { exact: true })).toBeVisible();
    fail = 'SMTP_AUTH_FAILED';
    await page.getByRole('button', { name: '다시 연결 테스트' }).click();
    await expect(panel.getByText('인증 실패', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: '인증 정보 수정' }).click();
    await expect(form.getByRole('textbox', { name: '계정' })).toBeFocused();
    fail = 'SMTP_CONNECTION_FAILED';
    await page.getByRole('button', { name: '다시 연결 테스트', exact: true }).click();
    await expect(page.getByText('연결 실패', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: '서버 정보 수정' }).click();
    await expect(host).toBeFocused();
    expect(await save.boundingBox()).toEqual(saveBefore);
    await page.screenshot({
      path: testInfo.outputPath(`smtp-failed-${theme}.png`),
      fullPage: true,
    });
    await page.getByLabel('발신자 이름', { exact: true }).fill('운영 알림');
    await expect(panel.getByText('연결 전')).toBeVisible();
    await expect(panel.getByText('운영 알림', { exact: false })).toBeVisible();
    await expect(panel.getByText('입력한 값으로 테스트')).toBeVisible();
    await expect(panel.getByRole('button', { name: '테스트 메일 발송' })).toBeDisabled();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText('SMTP 설정을 저장했습니다.')).toBeVisible();
    await page.getByLabel('발신자 이름', { exact: true }).fill('초기화할 값');
    await page.getByRole('button', { name: '변경 취소', exact: true }).click();
    await expect(page.getByLabel('발신자 이름', { exact: true })).toHaveValue('운영 알림');
    await page.getByRole('switch', { name: '인증 사용' }).click();
    await expect(form.getByRole('textbox', { name: '계정' })).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByRole('switch', { name: '메일 발송' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: '연결 테스트' })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath('mobile.png'), fullPage: true });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
}

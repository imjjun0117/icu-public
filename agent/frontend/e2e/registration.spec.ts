import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const password = 'registration-e2e-password';
const username = `signup-${Date.now()}`;

test('signup, rejected login, resubmission and admin approval preserve project scope', async ({ browser }) => {
  const applicant = await browser.newContext();
  const admin = await browser.newContext();
  try {
    const page = await applicant.newPage();
    const manager = await admin.newPage();
    await page.goto('/login');
    await page.getByRole('link', { name: '회원가입', exact: true }).click();
    await expect(page.getByRole('heading', { name: '회원가입' })).toBeVisible();
    await page.getByLabel('이름', { exact: true }).fill('홍길동');
    await page.getByLabel('이메일', { exact: true }).fill('applicant@example.com');
    await page.getByLabel('아이디', { exact: true }).fill(username);
    await page.getByLabel('비밀번호', { exact: true }).fill(password);
    await page.getByLabel('비밀번호 확인', { exact: true }).fill(password);
    await page.getByRole('button', { name: '가입 신청', exact: true }).click();
    await expect(page.getByRole('heading', { name: '가입 신청이 완료됐습니다' })).toBeVisible();
    await expect(page.getByText('승인 대기', { exact: true })).toBeVisible();
    expect((await applicant.request.get('/api/v1/projects')).status()).toBe(401);
    await page.getByRole('link', { name: '로그인으로' }).click();
    await expect(page.locator('.login-form-content')).toBeVisible();
    await page.getByLabel('아이디', { exact: true }).fill(username);
    await page.getByLabel('비밀번호', { exact: true }).fill(password);
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await expect(page.getByText('관리자 승인을 기다리고 있습니다.')).toBeVisible();
    await page.getByRole('link', { name: '신청 상태 확인' }).click();
    await manager.goto('/login');
    await expect(manager.locator('.login-form-content')).toBeVisible();
    await manager.getByLabel('아이디', { exact: true }).fill('signup_admin');
    await manager.getByLabel('비밀번호', { exact: true }).fill('signup-admin-test-only');
    await manager.getByRole('button', { name: '로그인', exact: true }).click();
    await manager.waitForURL('/');
    await manager.goto('/settings/users');
    await manager.getByRole('tab', { name: /가입 신청/ }).click();
    const row = manager.getByRole('row').filter({ hasText: username });
    await row.getByRole('button', { name: '검토', exact: true }).click();
    await expect(manager.getByRole('button', { name: '승인', exact: true })).toBeDisabled();
    await manager.screenshot({ path: '.run/registration-review.png' });
    await manager.getByRole('button', { name: '반려', exact: true }).click();
    await manager.getByRole('textbox', { name: '반려 사유' }).fill('담당 부서와 소속을 확인해주세요.');
    await manager.getByRole('button', { name: '반려', exact: true }).click();
    await expect(manager.getByText('가입 신청을 반려했습니다.')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: '가입 신청이 반려됐습니다' })).toBeVisible();
    await expect(page.getByText('담당 부서와 소속을 확인해주세요.')).toBeVisible();
    await page.getByRole('link', { name: '신청 내용 수정' }).click();
    await expect(page.getByLabel('아이디', { exact: true })).toHaveValue(username);
    await expect(page.getByLabel('아이디', { exact: true })).toBeDisabled();
    await page.getByLabel('비밀번호', { exact: true }).fill(password);
    await page.getByLabel('비밀번호 확인', { exact: true }).fill(password);
    await page.getByRole('button', { name: '다시 신청' }).click();
    await expect(page.getByText('승인 대기', { exact: true })).toBeVisible();
    await manager.reload();
    await manager.getByRole('tab', { name: /가입 신청/ }).click();
    await manager.getByRole('row').filter({ hasText: username }).getByRole('button', { name: '검토', exact: true }).click();
    await manager.getByRole('combobox', { name: '승인 담당 프로젝트' }).click();
    await manager.locator('.ant-select-item-option-content').filter({ hasText: '가입 테스트' }).click();
    await manager.keyboard.press('Escape');
    await manager.getByRole('button', { name: '승인', exact: true }).click();
    await expect(manager.getByText('가입 신청을 승인했습니다. 계정과 담당 프로젝트가 적용되었습니다.')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: '가입 승인 완료' })).toBeVisible();
    await page.getByRole('link', { name: '로그인으로' }).click();
    await expect(page.locator('.login-form-content')).toBeVisible();
    await page.getByLabel('아이디', { exact: true }).fill(username);
    await page.getByLabel('비밀번호', { exact: true }).fill(password);
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await page.waitForURL('/');
    const session = await (await applicant.request.get('/api/v1/session/me')).json();
    expect(session.role).toBe('OPERATOR');
    expect(session.project_ids).toEqual(['signup-e2e']);
    expect((await applicant.request.get('/api/v1/settings/registrations')).status()).toBe(403);
  } finally { await applicant.close(); await admin.close(); }
});

for (const appearance of ['light', 'dark']) {
  for (const width of [390, 1440]) {
    test(`signup alignment and theme at ${width}px ${appearance}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.addInitScript((theme) => localStorage.setItem('monitoring.theme', theme), appearance);
      await page.goto('/signup');
      await expect(page.getByRole('button', { name: '가입 신청', exact: true })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const layout = await page.evaluate(() => {
        const card = document.querySelector('.login-panel')!.getBoundingClientRect();
        const inputs = [...document.querySelectorAll('.auth-field-grid input')].map((node) => node.getBoundingClientRect());
        return { fits: document.documentElement.scrollWidth === innerWidth, centered: Math.abs(card.left + card.width / 2 - innerWidth / 2) <= 1, cardWidth: card.width, inputHeights: inputs.map((rect) => rect.height), nestedForms: document.querySelectorAll('form form').length };
      });
      expect(layout.fits).toBe(true); expect(layout.centered).toBe(true); expect(layout.nestedForms).toBe(0);
      expect(layout.cardWidth).toBe(width === 390 ? 342 : 496);
      expect(layout.inputHeights.every((height) => height === 48)).toBe(true);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath('signup.png'), fullPage: true });
      await page.getByRole('button', { name: appearance === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환' }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', appearance === 'dark' ? 'light' : 'dark');
    });
  }
}

test('native login still works when the public React bundle is unavailable', async ({ page }) => {
  await page.route('**/assets/login.js', (route) => route.abort());
  await page.goto('/login');
  await expect(page.locator('.native-login-fields')).toBeVisible();
  await expect(page.locator('input[name="_csrf"]')).not.toHaveValue('');
  await page.getByLabel('아이디', { exact: true }).fill('signup_admin');
  await page.getByLabel('비밀번호', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('아이디 또는 비밀번호를 확인해 주세요.');
  await page.getByLabel('아이디', { exact: true }).fill('signup_admin');
  await page.getByLabel('비밀번호', { exact: true }).fill('signup-admin-test-only');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.waitForURL('/');
});

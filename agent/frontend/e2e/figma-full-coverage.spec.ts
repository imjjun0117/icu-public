import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const captures = resolve(process.cwd(), '../../.run/figma-full/verified');
mkdirSync(captures, { recursive: true, mode: 0o700 });
async function login(page: Page) {
  const credentials = JSON.parse(
    readFileSync(resolve(process.cwd(), '../../.run/e2e/credentials.json'), 'utf8'),
  );
  await page.goto('/login');
  await page.getByRole('textbox', { name: '아이디' }).fill(credentials.username);
  await page.locator('input[name=password]').fill(credentials.password);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page.getByRole('heading', { name: '종합 현황', exact: true })).toBeVisible();
}
async function capture(page: Page, name: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: resolve(captures, name + '.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}
for (const theme of ['light', 'dark']) {
  test(`login uses the centered reference card in ${theme}`, async ({ page }) => {
    await page.goto('/login');
    await page.evaluate((value) => localStorage.setItem('monitoring.theme', value), theme);
    await page.reload();
    const button = page.getByRole('button', { name: '로그인', exact: true });
    await expect(button).toBeVisible();
    const geometry = await page.evaluate(() => {
      const brand = document.querySelector('.login-brand-panel')!.getBoundingClientRect();
      const card = document.querySelector('.login-panel')!.getBoundingClientRect();
      return {
        brand: { x: brand.x, width: brand.width },
        card: { x: card.x, y: card.y, width: card.width, height: card.height },
      };
    });
    expect(geometry.brand.x).toBe(geometry.card.x);
    expect(geometry.brand.width).toBeCloseTo(geometry.card.width * 0.56, 1);
    expect(geometry.card.width).toBe(1120);
    expect(geometry.card.x + geometry.card.width / 2).toBe(720);
    expect(geometry.card.y + geometry.card.height / 2).toBeCloseTo(450, 0);
    await expect(page.locator('.login-theme-toggle')).toHaveText('');
    await expect(page.locator('#username')).toHaveAttribute('placeholder', '아이디를 입력하세요');
    await expect(page.locator('#password')).toHaveAttribute('placeholder', '비밀번호를 입력하세요');
    await capture(page, `login-${theme}`);
  });
  test(`desktop lists, inline details, settings and seven instance tabs in ${theme}`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await login(page);
    await page.evaluate((value) => localStorage.setItem('monitoring.theme', value), theme);
    const certificates = await page.request.get('/api/v1/certificates?project=sample-a');
    if (!(await certificates.json()).items.length) {
      await page.goto('/settings/certificates?project=sample-a');
      await page.getByRole('button', { name: '인증서 대상 등록', exact: true }).click();
      const dialog = page.getByRole('form', { name: '인증서 대상 등록' });
      await dialog.getByLabel('인증서 호스트', { exact: true }).fill('localhost');
      await dialog.getByLabel('포트', { exact: true }).fill('18443');
      await expect(dialog.getByLabel('SNI 호스트', { exact: true })).toHaveValue('localhost');
      await dialog.getByRole('button', { name: '인증서 대상 등록 확인' }).click();
      await expect(dialog).toBeHidden();
    }
    await page.goto('/projects?project=');
    await expect(page.getByRole('table', { name: '프로젝트 목록' })).toBeVisible();
    await expect(page.locator('.monitor-summary-cards > .ant-card')).toHaveCount(4);
    await page.getByRole('textbox', { name: '프로젝트명 검색' }).fill('없는 프로젝트');
    await expect(page.getByRole('table', { name: '프로젝트 목록' }).getByRole('link')).toHaveCount(
      0,
    );
    await page.getByRole('textbox', { name: '프로젝트명 검색' }).clear();
    await capture(page, `projects-${theme}`);
    for (const [name, route] of [
      ['instances', '/projects/sample-a'],
      ['api', '/api-monitoring?project=sample-a'],
      ['certificates', '/certificates?project=sample-a'],
      ...[
        'projects',
        'instances',
        'thresholds',
        'certificates',
        'users',
        'roles',
        'menus',
        'audit',
      ].map((section) => [`settings-${section}`, `/settings/${section}?project=sample-a`]),
      ...[
        'resources',
        'thresholds',
        'db-pools',
        'internal-checks',
        'xlog',
        'log-history',
        'logs',
      ].map((tab) => [`instance-${tab}`, `/projects/sample-a/instances/local-01?tab=${tab}`]),
    ]) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('.ant-spin-spinning, .monitor-panel-loading')).toHaveCount(0);
      if (name === 'api' || name === 'certificates') {
        const entry = page.locator('.monitor-list-card .ant-table-tbody button').first();
        await expect(entry).toBeVisible();
        await entry.click();
        const detail = page.locator('.monitor-inline-detail');
        await expect(detail).toBeVisible();
        const detailBox = (await detail.boundingBox())!;
        const listBox = (await page
          .locator('.monitor-split-workspace > .monitor-list-card')
          .first()
          .boundingBox())!;
        expect(detailBox.x - listBox.x - listBox.width).toBe(16);
        expect(Math.abs(detailBox.y - listBox.y)).toBeLessThanOrEqual(1);
      }
      if (name === 'settings-roles') {
        const panels = page.locator('.role-management > *');
        const left = (await panels.nth(0).boundingBox())!;
        const right = (await panels.nth(1).boundingBox())!;
        expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(right.x - left.x - left.width)).toBeLessThanOrEqual(1);
      }
      if (name === 'instance-resources') {
        await expect(page.locator('.metric-chart-bars canvas')).toHaveCount(4);
      }
      await capture(page, `${name}-${theme}`);
    }
    expect(errors).toEqual([]);
  });
}

test('low height edit keeps actions visible and errors preserve input', async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 1024, height: 576 });
  await page.goto('/settings/instances?project=sample-a');
  await page.getByRole('button', { name: '인스턴스 local-01 수정', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const body = dialog.locator('.ant-drawer-body');
  expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const save = dialog.getByRole('button', { name: '인스턴스 local-01 저장', exact: true });
  const saveBox = (await save.boundingBox())!;
  expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(576);
  await page.route('**/api/v1/projects/sample-a/instances/local-01', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
      : route.continue(),
  );
  await dialog.getByRole('textbox', { name: '인스턴스 local-01 표시명' }).fill('실패 시 유지');
  await save.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: '인스턴스 local-01 표시명' })).toHaveValue(
    '실패 시 유지',
  );
  await capture(page, 'low-height-edit-error');
  await dialog.getByRole('button', { name: '취소', exact: true }).click();
});

test('rule registration, CPU and SSL fields, edit and delete reuse actual instance validation', async ({
  page,
}) => {
  await login(page);
  await page.goto('/settings/thresholds?mode=limits&project=sample-a');
  await page.getByRole('button', { name: '규칙 등록', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: '장애 규칙 등록' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox', { name: '항목', exact: true }).click();
  await page
    .locator('.ant-select-dropdown:visible')
    .getByText('CPU 사용률', { exact: true })
    .click();
  await dialog.getByLabel('경고 기준', { exact: true }).fill('80');
  await dialog.getByLabel('위험 기준', { exact: true }).fill('90');
  await dialog.getByLabel('알림 이메일', { exact: true }).fill('ops@example.com');
  await capture(page, 'rule-cpu-register');
  await dialog.getByRole('button', { name: '규칙 등록', exact: true }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row').filter({ has: page.getByText('CPU 사용률', { exact: true }) });
  await expect(row).toContainText('수신자 1명');
  await row.getByRole('button', { name: 'CPU 사용률 수정', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '장애 규칙 수정' });
  await expect(dialog.getByLabel('경고 기준', { exact: true })).toHaveValue('80');
  await dialog.getByRole('button', { name: '취소', exact: true }).click();
  await row.getByRole('button', { name: 'CPU 사용률 삭제', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '규칙을 삭제할까요?' });
  await expect(dialog).toBeVisible();
  await capture(page, 'rule-delete-confirm');
  await dialog.getByRole('button', { name: '삭제', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);
  await page.getByRole('button', { name: '규칙 등록', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '장애 규칙 등록' });
  await dialog.getByRole('combobox', { name: '항목', exact: true }).click();
  await page
    .locator('.ant-select-dropdown:visible')
    .getByText('SSL 인증서 만료', { exact: true })
    .click();
  await expect(dialog.getByLabel('인증서 대상', { exact: true })).toBeEnabled();
  await dialog.getByLabel('경고 기준', { exact: true }).fill('30');
  await dialog.getByLabel('위험 기준', { exact: true }).fill('7');
  await capture(page, 'rule-ssl-register');
  await dialog.getByRole('button', { name: '취소', exact: true }).click();
});

test('native login fallback retains CSRF and submits without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    const credentials = JSON.parse(
      readFileSync(resolve(process.cwd(), '../../.run/e2e/credentials.json'), 'utf8'),
    );
    await page.goto('/login');
    await expect(page.locator('input[name="_csrf"]')).toHaveAttribute('value', /.+/);
    await page.locator('input[name=username]').fill(credentials.username);
    await page.locator('input[name=password]').fill(credentials.password);
    await capture(page, 'login-native-fallback');
    await page.getByRole('button', { name: '로그인', exact: true }).click();
    await page.waitForURL((url) => url.pathname === '/');
    expect((await page.request.get('/api/v1/session/me')).ok()).toBe(true);
  } finally {
    await context.close();
  }
});

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const measurements: unknown[] = [];

async function login(page: Page) {
  const credentials = JSON.parse(
    readFileSync(resolve(process.cwd(), '../../.run/e2e/credentials.json'), 'utf8'),
  ) as { username: string; password: string };
  await page.goto('/login');
  await page.getByRole('textbox', { name: '아이디' }).fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('heading', { name: '종합 현황', exact: true })).toBeVisible();
}

// 글자만 있는 버튼은 라벨 중심, 아이콘 버튼은 아이콘·라벨 묶음의 중심을 검사
async function checkAlignment(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => !document.querySelector('[class*="ant-btn-loading-icon-motion-"]'));
  const alignment = await page.evaluate(() => {
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
    };
    const dashboard = document.querySelector('.dashboard-top');
    const header = dashboard ?? document.querySelector('.monitor-workspace-header')!;
    const selectors = dashboard
      ? ['h1', '.dashboard-account', ...(header.querySelector('.dashboard-scope-toolbar') ? ['.dashboard-scope-toolbar'] : [])]
      : ['.monitor-workspace-path', '.global-project-selector', '.monitor-account-trigger'];
    const centers = selectors.map((selector) => {
      const box = header.querySelector(selector)!.getBoundingClientRect();
      return box.y + box.height / 2;
    });
    const buttons = [...document.querySelectorAll('.ant-btn')].filter(visible).flatMap((button) => {
      if (button.querySelector('.ant-space')) {
        return [];
      }
      const content = [...button.children].filter((child) => visible(child) && (child.tagName === 'SPAN' || child.classList.contains('ant-btn-loading-icon')));
      if (!content.length) {
        return [];
      }
      const boxes = content.map((child) => child.getBoundingClientRect());
      const box = button.getBoundingClientRect();
      const left = Math.min(...boxes.map((item) => item.left));
      const right = Math.max(...boxes.map((item) => item.right));
      const top = Math.min(...boxes.map((item) => item.top));
      const bottom = Math.max(...boxes.map((item) => item.bottom));
      return [
        {
          label: button.textContent,
          dx: Math.abs(box.x + box.width / 2 - (left + right) / 2),
          dy: Math.abs(box.y + box.height / 2 - (top + bottom) / 2),
        },
      ];
    });
    const arrows = [...document.querySelectorAll('.ant-select')]
      .filter(visible)
      .flatMap((select) => {
        const arrow = select.querySelector('.ant-select-suffix');
        if (!arrow) {
          return [];
        }
        const box = select.getBoundingClientRect();
        const icon = arrow.getBoundingClientRect();
        return [Math.abs(box.y + box.height / 2 - icon.y - icon.height / 2)];
      });
    return {
      headerDifference: Math.max(...centers) - Math.min(...centers),
      buttons,
      arrows,
      font: getComputedStyle(header).fontFamily,
    };
  });
  measurements.push({ route: page.url(), ...alignment });
  writeFileSync(resolve(process.cwd(), '../../.run/figma-full/alignment-metrics.json'), JSON.stringify(measurements, null, 2));
  expect(alignment.font).toContain('Pretendard Variable');
  expect(alignment.headerDifference).toBeLessThanOrEqual(1);
  expect(alignment.buttons.filter((item) => item.dx > 1 || item.dy > 1), page.url()).toEqual([]);
  expect(alignment.arrows.every((error) => error <= 1)).toBe(true);
}

for (const appearance of ['light', 'dark']) {
  test(`shared header, buttons, selects and seven registration dialogs align in ${appearance}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 1050 });
    await login(page);
    await page.evaluate((theme) => localStorage.setItem('monitoring.theme', theme), appearance);
    const routes = [
      '/',
      '/incidents',
      '/projects',
      '/api-monitoring',
      '/xlog',
      '/logs',
      '/certificates',
      '/settings/projects',
      '/settings/instances',
      '/settings/thresholds',
      '/settings/certificates',
      '/settings/users',
      '/settings/roles',
      '/settings/menus',
      '/settings/audit',
      '/instances',
      '/projects/sample-a',
      ...['resources', 'thresholds', 'db-pools', 'internal-checks', 'xlog', 'log-history', 'logs'].map(tab => `/projects/sample-a/instances/local-01?tab=${tab}`),
    ];
    for (const route of routes) {
      await page.goto(`${route}${route.includes('?') ? '&' : '?'}project=sample-a&instance=local-01`);
      await expect(page.locator('.monitor-account-trigger')).toBeVisible();
      await expect(page.getByText('화면을 불러오는 중입니다.', { exact: true })).toHaveCount(0);
      await expect(page.locator('.ant-spin-spinning, .monitor-panel-loading')).toHaveCount(0);
      await checkAlignment(page);
      if (route === '/settings/certificates') {
        await page.getByRole('button', { name: '인증서 대상 등록' }).click();
        await expect(page.getByRole('form', { name: '인증서 대상 등록' })).toBeVisible();
        await checkAlignment(page);
      }
    }
    for (const [route, trigger, width] of [
      ['/settings/projects', '프로젝트 등록', 560],
      ['/settings/instances', '인스턴스 등록', 760],
      ['/settings/roles', '역할 등록', 760],
      ['/logs', '로그 파일 등록', 560],
      ['/settings/thresholds', '규칙 등록', 960],
    ] as const) {
      await page.goto(route.startsWith('/settings/') ? `${route}?project=sample-a` : `${route}?project=sample-a&instance=local-01`);
      if (route === '/logs') await page.getByRole('button', { name: '로그 관리', exact: true }).click();
      await page.getByRole('button', { name: trigger, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect((await dialog.boundingBox())!.width).toBe(width);
      await checkAlignment(page);
      const select = dialog.locator('.ant-select').first();
      if (await select.count()) {
        await select.click();
        const menu = page.locator('.ant-select-dropdown:visible');
        await expect(menu).toBeVisible();
        const inputBox = (await select.boundingBox())!;
        const menuBox = (await menu.boundingBox())!;
        expect(Math.abs(inputBox.x - menuBox.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(inputBox.width - menuBox.width)).toBeLessThanOrEqual(1);
        const option = menu.locator('.ant-select-item-option').first();
        await expect.poll(async () => (await option.boundingBox())!.height).toBe(32);
        await page.keyboard.press('Escape');
      }
      await dialog.getByRole('button', { name: '취소', exact: true }).click();
      if (route === '/logs') await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}

test('registered log opens aligned controls without starting collection automatically', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await login(page);
  await page.goto('/logs?project=sample-a&instance=local-01');
  await page.getByRole('button', { name: '로그 관리', exact: true }).click();
  await page.getByRole('button', { name: '로그 파일 등록', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const name = `정렬 검증 ${Date.now()}`;
  await dialog.getByLabel('로그 이름', { exact: true }).fill(name);
  await dialog.getByLabel('파일 경로', { exact: true }).fill(`/logs/alignment-${Date.now()}.log`);
  await dialog.getByLabel('로그 조회', { exact: true }).click();
  await page.locator('.ant-select-item-option-content').getByText('사용', { exact: true }).click();
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/logs') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: '등록', exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByRole('dialog', { name: '로그 관리' })).toBeVisible();
  await page.getByRole('button', { name: `${name} 선택`, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.live-log-viewer-header .ant-select')).toContainText(name);
  await expect(page.getByRole('button', { name: '조회 시작', exact: true })).toBeEnabled();
  await expect(page.getByLabel('로그 원문', { exact: true })).toHaveCount(0);
  await checkAlignment(page);
  await page.route('**/logs/*/read*', (route) =>
    route.fulfill({
      json: {
        text: '14:32:13 INFO [sample] 정렬 검증 로그\n',
        cursor: '1',
        reset: false,
        limited: false,
        code: null,
        retry_after_seconds: 10,
      },
    }),
  );
  await page.getByRole('button', { name: '조회 시작', exact: true }).click();
  await expect(page.getByLabel('로그 원문', { exact: true })).toContainText('정렬 검증 로그');
  await page.getByRole('button', { name: '일시 정지', exact: true }).click();
  await expect(page.getByRole('button', { name: '조회 재개', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '맨 아래로', exact: true }).click();
  await page.getByRole('button', { name: '로그 관리', exact: true }).click();
  await page.getByRole('button', { name: `${name} 설정`, exact: true }).click();
  await expect(page.getByRole('dialog', { name: `로그 설정 · ${name}` })).toBeVisible();
  await expect(page.getByLabel('로그 이름', { exact: true })).toHaveValue(name);
});

import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function login(page: Page) {
  const credentials = JSON.parse(
    readFileSync(resolve(process.cwd(), '../../.run/e2e/credentials.json'), 'utf8'),
  ) as { username: string; password: string };
  await page.goto('/login');
  await page.getByRole('textbox', { name: '아이디' }).fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('heading', { name: '종합 현황' })).toBeVisible();
}

test('sidebar navigation retains readable contrast on repeated live theme changes without a reload', async ({
  page,
}) => {
  await login(page);
  const menu = page
    .locator('.ant-pro-base-menu-inline-item-text')
    .filter({ hasText: '장애 관리' })
    .first();
  for (const [label, appearance] of Array.from(
    { length: 3 },
    () =>
      [
        ['라이트 모드로 전환', 'light'],
        ['다크 모드로 전환', 'dark'],
      ] as const,
  ).flat()) {
    await page.getByRole('button', { name: /계정 메뉴/ }).click();
    await page.getByRole('menuitem', { name: label }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
    await expect(page.getByRole('menu', { name: '계정 메뉴' })).toBeHidden();
    await expect
      .poll(async () =>
        menu.evaluate((element) => {
          const color = getComputedStyle(element).color;
          const background = getComputedStyle(
            element.closest('.ant-layout-sider')!,
          ).backgroundColor;
          const luminance = (value: string) => {
            const rgb = value
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number);
            const linear = rgb.map((channel) => {
              const normalized = channel / 255;
              return normalized <= 0.04045
                ? normalized / 12.92
                : ((normalized + 0.055) / 1.055) ** 2.4;
            });
            return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
          };
          const foreground = luminance(color);
          const backdrop = luminance(background);
          return (Math.max(foreground, backdrop) + 0.05) / (Math.min(foreground, backdrop) + 0.05);
        }),
      )
      .toBeGreaterThanOrEqual(4.5);
    expect(
      (await new AxeBuilder({ page }).include('.ant-layout-sider').analyze()).violations.filter(
        (violation) => violation.id === 'color-contrast',
      ),
    ).toEqual([]);
  }
});

test('detailed XLog has separate summary, scatter, and request surfaces', async ({ page }) => {
  await login(page);
  await page.goto('/xlog');
  await expect(page.getByText('저장된 요청의 응답시간과 HTTP 결과를 조회합니다.')).toBeVisible();
  const refresh = page.getByRole('button', { name: 'XLog 새로고침' });
  await expect(refresh).toBeVisible();
  const refreshed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/v1/xlog' && response.request().method() === 'GET',
  );
  await refresh.click();
  expect((await refreshed).ok()).toBe(true);
  for (const label of ['XLog 요청 요약', 'XLog 요청 응답시간 분포', 'XLog 요청 목록']) {
    const surface = page.getByRole('region', { name: label });
    await expect(surface).toBeVisible();
    await expect(surface).toHaveClass(/ant-card/);
  }
});

test('desktop XLog filter and KPI are separate surfaces with a 16px gutter', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/xlog?project=sample-a&instance=local-01');
  const filter = page.getByRole('region', { name: 'XLog 필터' });
  const summary = page.getByRole('region', { name: 'XLog 요청 요약' });
  await expect(summary).toBeVisible();
  const filterBox = (await filter.boundingBox())!;
  const summaryBox = (await summary.boundingBox())!;
  expect(summaryBox.y - filterBox.y - filterBox.height).toBe(16);
});

test('instance connection is compact and retains its settings route', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/projects/sample-a/instances/local-01?tab=xlog');
  const status = page.getByRole('region', { name: 'Collector 연결 상태' });
  await expect(status).toBeVisible();
  await expect(status.getByRole('link', { name: '인스턴스 설정 →' })).toBeVisible();
  expect((await status.boundingBox())!.height).toBeLessThanOrEqual(80);
});

test('instance XLog keeps labeled filters inline without a separate filter card', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/projects/sample-a/instances/local-01?tab=xlog');
  const filters = page.getByRole('form', { name: 'XLog 필터' });
  await expect(filters).toBeVisible();
  for (const label of ['조회 기간', '요청 경로', 'HTTP 결과']) {
    await expect(
      filters.locator('.ant-form-item-label label').filter({ hasText: label }),
    ).toBeVisible();
  }
  await expect(filters.getByRole('textbox', { name: '요청 경로 검색' })).toBeVisible();
  await expect(filters.getByRole('checkbox', { name: 'HTTP 오류만' })).toBeVisible();
  expect(await page.locator('.xlog-filter-card.ant-card').count()).toBe(0);
  expect((await filters.boundingBox())!.height).toBeLessThanOrEqual(90);
});

test('instance XLog tab keeps detailed cards and captures actual light/dark states', async ({
  page,
}) => {
  mkdirSync(captureDirectory, { recursive: true, mode: 0o700 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/projects/sample-a/instances/local-01?tab=xlog');
  await expect(page.getByRole('tab', { name: 'XLog' })).toHaveAttribute('aria-selected', 'true');
  const backIcon = page.locator('.page-back-link svg');
  await expect(backIcon).toBeVisible();
  const backBox = await backIcon.boundingBox();
  expect(backBox).not.toBeNull();
  expect(backBox!.width).toBeLessThanOrEqual(24);
  expect(backBox!.height).toBeLessThanOrEqual(24);
  for (const appearance of ['light', 'dark'] as const) {
    if ((await page.locator('html').getAttribute('data-theme')) !== appearance) {
      await page.getByRole('button', { name: /계정 메뉴/ }).click();
      await page
        .getByRole('menuitem', {
          name: appearance === 'light' ? '라이트 모드로 전환' : '다크 모드로 전환',
        })
        .click();
      await expect(page.getByRole('menu', { name: '계정 메뉴' })).toBeHidden();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
    await expect(page.getByRole('tab', { name: 'XLog' })).toHaveAttribute('aria-selected', 'true');
    for (const label of ['XLog 요청 요약', 'XLog 요청 응답시간 분포', 'XLog 요청 목록']) {
      await expect(page.getByRole('region', { name: label })).toHaveClass(/ant-card/);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      1440,
    );
    await page.screenshot({
      path: resolve(captureDirectory, `instance-xlog-${appearance}-1440.png`),
      fullPage: true,
    });
  }
});

test('dashboard scope controls align their input baselines at desktop widths', async ({ page }) => {
  await login(page);
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const toolbar = page.locator('.dashboard-scope-toolbar');
    const controls = [
      toolbar.getByRole('combobox', { name: '대시보드 프로젝트 필터', exact: true }),
      toolbar.getByRole('combobox', { name: '인스턴스 선택', exact: true }),
      toolbar.getByRole('combobox', { name: '관제 조회 기간', exact: true }),
    ];
    const tops = await Promise.all(
      controls.map(async (control) => (await control.boundingBox())!.y),
    );
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
  }
});

test('dashboard resource plot retains meaningful vertical area inside its card', async ({
  page,
}) => {
  await login(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?project=sample-a&instance=local-01');
  const card = page.locator('.dashboard-resource-grid .metric-chart-card').first();
  await expect(card).toBeVisible();
  const cardHeight = (await card.boundingBox())!.height;
  const plotHeight = (await card.locator('.ui-metric__plot').boundingBox())!.height;
  expect(plotHeight).toBeGreaterThanOrEqual(160);
  expect(plotHeight / cardHeight).toBeGreaterThanOrEqual(0.36);
});

const captureDirectory = resolve(process.cwd(), '../../.run/figma-mcp-phase2');
test.describe('settled Figma surface captures from authenticated native Chrome', () => {
  for (const width of [1440, 1024, 390]) {
    test(`dashboard, incident list, and XLog at ${width}px in both themes`, async ({ page }) => {
      test.setTimeout(180_000);
      mkdirSync(captureDirectory, { recursive: true, mode: 0o700 });
      await page.setViewportSize({ width, height: 900 });
      await login(page);
      for (const appearance of ['light', 'dark'] as const) {
        if ((await page.locator('html').getAttribute('data-theme')) !== appearance) {
          await page.getByRole('button', { name: /계정 메뉴/ }).click();
          await page
            .getByRole('menuitem', {
              name: appearance === 'light' ? '라이트 모드로 전환' : '다크 모드로 전환',
            })
            .click();
          await expect(page.getByRole('menu', { name: '계정 메뉴' })).toBeHidden();
        }
        await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
        for (const [route, name, ready] of [
          ['/?project=sample-a&instance=local-01', 'dashboard', '종합 현황'],
          ['/incidents?project=sample-a', 'incident-list', '장애 목록'],
          ['/xlog?project=sample-a&instance=local-01', 'xlog', 'XLog 요청 요약'],
        ] as const) {
          await page.goto(route);
          await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
          if (name === 'dashboard') {
            await expect(page.getByRole('heading', { name: ready })).toBeVisible();
            await expect(page.locator('.dashboard-scope-toolbar')).toContainText('샘플 A');
            await expect(
              page.locator('.dashboard-resource-grid .metric-chart-card').first(),
            ).toBeVisible();
          } else if (name === 'incident-list') {
            await expect(page.getByRole('heading', { name: '장애 관리대장' })).toBeVisible();
            await expect(page.getByRole('region', { name: ready })).toBeVisible();
          } else {
            await expect(page.getByRole('region', { name: ready })).toBeVisible();
          }
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(width);
          await page.screenshot({
            path: resolve(captureDirectory, `${name}-${appearance}-${width}.png`),
          });
          if (name === 'dashboard' && appearance === 'light' && width === 1440) {
            await page.screenshot({
              path: resolve(captureDirectory, 'dashboard-light-1440-full.png'),
              fullPage: true,
            });
          }
          if (width === 390) {
            await page.screenshot({
              path: resolve(captureDirectory, `${name}-${appearance}-${width}-full.png`),
              fullPage: true,
            });
          }
        }
      }
    });
  }
});

test('desktop shell places brand in sidebar and project scope in workspace header', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await expect(
    page.locator('.ant-layout-sider').getByRole('link', { name: '종합현황으로 이동' }),
  ).toBeVisible();
  await expect(page.locator('.ant-layout-sider .monitor-side-brand-desktop')).toHaveText('Monitoring');
  const brandMark = await page.evaluate(async () => {
    const response = await fetch('/monitoring.svg');
    return response.text();
  });
  expect(brandMark).toContain('aria-label="Monitoring"');
  expect(brandMark).toMatch(/>Monitoring<\/text>/);
  expect(brandMark).not.toContain('>DC</text>');
  await expect(
    page.locator('.monitor-workspace-header').getByRole('combobox', { name: '프로젝트 선택' }),
  ).toBeVisible();
  const collapse = page.getByRole('button', { name: '사이드 메뉴 접기' });
  await collapse.focus();
  await collapse.press('Enter');
  await expect(page.locator('.ant-pro-sider')).toHaveClass(/ant-pro-sider-collapsed/);
  await page.getByRole('button', { name: '사이드 메뉴 펼치기' }).click();
  await expect(page.locator('.ant-pro-sider')).not.toHaveClass(/ant-pro-sider-collapsed/);
});

test('sidebar workspace eyebrow separates branding from the first navigation item', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const eyebrow = page.locator('.ant-layout-sider .monitor-sidebar-eyebrow');
  await expect(eyebrow).toHaveText('WORKSPACE');
  const first = page.locator('.ant-layout-sider .ant-menu-item').first();
  const eyebrowBox = (await eyebrow.boundingBox())!;
  const firstBox = (await first.boundingBox())!;
  expect(eyebrowBox.y).toBeGreaterThanOrEqual(88);
  expect(firstBox.y).toBeGreaterThanOrEqual(120);
});

test('sidebar brand mark occupies the 34px source square', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const logo = page.locator('.ant-layout-sider .monitor-side-brand img');
  await expect(logo).toBeVisible();
  const box = (await logo.boundingBox())!;
  expect(box.width).toBe(34);
  expect(
    box.height,
    JSON.stringify(
      await logo.evaluate((element) => ({
        inline: element.getAttribute('style'),
        computed: getComputedStyle(element).cssText,
        height: getComputedStyle(element).height,
        parentHeight: element.parentElement?.getBoundingClientRect().height,
      })),
    ),
  ).toBe(34);
});

test('dashboard priority and resource columns share the 752px boundary', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/?project=sample-a&instance=local-01');
  const priority = (await page.locator('.issue-panel').boundingBox())!;
  const resource = (await page.locator('.dashboard-resource-grid').boundingBox())!;
  const right = (await page
    .locator('.dashboard-priority-grid > .dashboard-external-service')
    .boundingBox())!;
  expect(priority.x).toBe(256);
  expect(priority.width).toBe(752);
  expect(resource.x).toBe(priority.x);
  expect(resource.width).toBe(priority.width);
  expect(right.x).toBe(1024);
  expect(right.width).toBe(384);
});

test('desktop overview follows source sidebar and content geometry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const sidebar = await page.locator('.ant-layout-sider').boundingBox();
  const heading = page.getByRole('heading', { name: '종합 현황' });
  const headingBox = await heading.boundingBox();
  const toolbarBox = await page.locator('.dashboard-scope-toolbar').boundingBox();
  expect(sidebar).not.toBeNull();
  expect(headingBox).not.toBeNull();
  expect(toolbarBox).not.toBeNull();

  expect(sidebar!.width).toBe(224);
  expect(headingBox!.x).toBe(256);
  expect(toolbarBox!.x).toBe(256);
  expect(toolbarBox!.width).toBe(1152);
  expect(await heading.evaluate((element) => getComputedStyle(element).fontSize)).toBe('28px');
});

test('desktop overview keeps visible scope labels and help in a compact surface', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  const toolbar = page.locator('.dashboard-scope-toolbar');
  for (const label of ['프로젝트', '인스턴스', '조회 기간']) {
    await expect(
      toolbar.locator('.ant-form-item-label label').filter({ hasText: label }),
    ).toBeVisible();
  }
  await expect(toolbar.getByText('최근 수집 데이터 기준')).toBeVisible();
  expect((await toolbar.boundingBox())!.height).toBeLessThanOrEqual(80);
});

test('overview resource cards retain chart and statistics at source grid proportions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto('/?project=sample-a&instance=local-01');
  const cards = page.locator('.dashboard-resource-grid .metric-chart-card');
  await expect(cards).toHaveCount(4);
  const first = (await cards.nth(0).boundingBox())!;
  const second = (await cards.nth(1).boundingBox())!;

  expect(first.width).toBeGreaterThanOrEqual(366);
  expect(first.width).toBeLessThanOrEqual(370);
  expect(second.x - first.x - first.width).toBe(16);
  expect(first.height).toBeLessThanOrEqual(380);
  expect((await cards.first().locator('.chart').boundingBox())!.height).toBeGreaterThanOrEqual(160);
  await expect(cards.first().getByRole('table', { name: /수집 표본 통계/ })).toBeVisible();
});

test('overview resource and XLog columns stack without clipping at tablet width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await login(page);
  await page.goto('/?project=sample-a&instance=local-01');
  const resource = page.locator('.dashboard-resource-grid');
  const xlog = page.locator('.instance-chart-grid > .xlog-chart-card');
  await expect(resource).toBeVisible();
  await expect(xlog).toBeVisible();
  const resourceBox = (await resource.boundingBox())!;
  const xlogBox = (await xlog.boundingBox())!;
  expect(xlogBox.y).toBeGreaterThanOrEqual(resourceBox.y + resourceBox.height);
  expect(xlogBox.x).toBe(resourceBox.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
});

for (const width of [320, 390]) {
  test(`mobile header and drawer keep brand, project and account accessible at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    const toggle = page.getByRole('button', { name: '메뉴 열기' });
    const brand = page.locator('.ant-pro-global-header .monitor-side-brand-mobile');
    await expect(brand).toHaveText('Monitoring');
    const brandBox = (await brand.boundingBox())!;
    const toggleBox = (await toggle.boundingBox())!;
    expect(brandBox.x).toBeGreaterThanOrEqual(toggleBox.x + toggleBox.width + 4);
    expect(brandBox.x).toBeLessThanOrEqual(80);
    for (const appearance of ['light', 'dark'] as const) {
      await toggle.click();
      const controls = page.locator('.ant-drawer .monitor-mobile-menu-controls');
      await expect(controls.getByRole('combobox', { name: '프로젝트 선택' })).toBeVisible();
      const account = controls.getByRole('button', { name: /계정 메뉴/ });
      await account.click();
      const option = page.getByRole('menuitem', {
        name: appearance === 'light' ? '라이트 모드로 전환' : '다크 모드로 전환',
      });
      if (await option.count()) {
        await option.click();
      } else {
        await page.keyboard.press('Escape');
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
      await expect(page.getByRole('menu', { name: '계정 메뉴' })).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(controls).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      mkdirSync(captureDirectory, { recursive: true, mode: 0o700 });
      await page.screenshot({
        path: resolve(captureDirectory, `mobile-brand-${appearance}-${width}.png`),
      });
    }
  });
}

test('overview chart spacing, collapsed brand, and connection dialog stay aligned in both themes', async ({
  page,
}) => {
  await login(page);
  await page.route('**/api/v1/xlog?*', async (route) => {
    const now = Date.now();
    await route.fulfill({
      json: {
        enabled_projects: 1,
        eligible_instances: 1,
        connected_instances: 1,
        summary: { count: 12, errors: 1, average_ms: 30, p95_ms: 100 },
        items: Array.from({ length: 12 }, (_, index) => ({
          id: index + 1,
          project_id: 'sample-a',
          instance_id: 'local-01',
          project_name: '샘플 A',
          instance_name: '샘플 A 1',
          received_at: new Date(now).toISOString(),
          payload: {
            started_at: now - index * 10000,
            duration_ms: 10 + index * 8,
            status: index === 0 ? 500 : 200,
            method: 'GET',
            path: '/example',
          },
        })),
      },
    });
  });
  for (const appearance of ['light', 'dark']) {
    await page.evaluate((value) => localStorage.setItem('monitoring.theme', value), appearance);
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 1050 });
      await page.goto('/?project=sample-a&instance=local-01');
      const card = page.getByRole('region', { name: 'XLog 그래프', exact: true });
      await expect(card.locator('.xlog-scatter canvas')).toBeVisible();
      await expect
        .poll(() =>
          card.evaluate((element) => {
            const surfaces = element.querySelectorAll('.xlog-inline-surface');
            return (
              surfaces[1].getBoundingClientRect().top - surfaces[0].getBoundingClientRect().bottom
            );
          }),
        )
        .toBe(24);
      const chart = (await card.locator('.xlog-scatter').boundingBox())!;
      const box = (await card.boundingBox())!;
      expect(chart.height).toBeGreaterThanOrEqual(300);
      expect(box.height).toBeLessThan(1000);
      expect(box.y + box.height - chart.y - chart.height).toBeLessThan(40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.getByRole('button', { name: '사이드 메뉴 접기', exact: true }).click();
    const sider = page.locator('.ant-layout-sider-collapsed');
    await expect(sider).toBeVisible();
    await expect(sider.locator('.monitor-side-brand > span')).toBeHidden();
    await expect(page.getByRole('button', { name: '사이드 메뉴 펼치기', exact: true })).toHaveCount(
      1,
    );
    await page.getByRole('button', { name: '사이드 메뉴 펼치기', exact: true }).click();
    await page.goto('/settings/instances?project=sample-a');
    await page.getByRole('button', { name: '인스턴스 local-01 연결 관리', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect.poll(async () => (await dialog.boundingBox())?.width).toBe(560);
    await expect(dialog.locator('.transport-panel-embedded')).toBeVisible();
    await expect(
      dialog.getByText('연결 확인은 Collector 접속 상태를 검사하며 수집 설정을 변경하지 않습니다.'),
    ).toBeVisible();
    await dialog.getByRole('button', { name: '연결 관리 닫기' }).click();
  }
});

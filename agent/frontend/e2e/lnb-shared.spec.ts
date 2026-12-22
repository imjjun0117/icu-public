// 메뉴가 먼저 열린 화면과 무관하게 같은 LNB·선택 상태·권한·모바일 동작을 제공하는지 검증
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const captured = resolve(process.cwd(), '../../.run/lnb-shared');
const routes = [
  ['/incidents', '장애 관리'],
  ['/', '종합 현황'],
  ['/resources', '자원 현황'],
  ['/instances', '자원 현황'],
  ['/api-monitoring', 'API 모니터링'],
  ['/xlog', 'XLog'],
  ['/logs', '실시간 로그'],
  ['/certificates', '인증서 관리'],
  ['/notices', '보안공지'],
  ...[
    'projects',
    'instances',
    'thresholds',
    'certificates',
    'users',
    'roles',
    'menus',
    'audit',
  ].map((section, index) => [
    `/settings/${section}`,
    [
      '프로젝트 관리',
      '프로젝트 관리',
      '장애 규칙 등록',
      '인증서 대상 관리',
      '사용자 관리',
      '역할·권한 관리',
      '메뉴 관리',
      '변경 이력',
    ][index],
  ]),
];

async function mockApi(page: Page, restricted = false) {
  await page
    .context()
    .addCookies([{ name: 'XSRF-TOKEN', value: 'navigation-test', url: 'http://127.0.0.1:5173' }]);
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: object = { items: [], total: 0, size: 50, page: 0 };
    if (path.endsWith('/session/me')) {
      json = {
        username: '운영자',
        role: restricted ? 'OPERATOR' : 'ADMIN',
        menus: restricted
          ? [
              {
                menuId: 'dashboard',
                label: '관제 홈',
                canRead: true,
                canWrite: false,
                sortOrder: 1,
              },
              {
                menuId: 'projects',
                label: '자원 관리',
                canRead: true,
                canWrite: false,
                sortOrder: 0,
              },
              { menuId: 'settings', label: '설정', canRead: true, canWrite: false, sortOrder: 2 },
              {
                menuId: 'settings_instances',
                label: '설정 · 인스턴스 관리',
                canRead: true,
                canWrite: false,
              },
              {
                menuId: 'settings_thresholds',
                label: '설정 · 장애 규칙 등록',
                canRead: true,
                canWrite: false,
              },
            ]
          : undefined,
      };
    } else if (restricted && path.endsWith('/instances')) {
      json = { items: [{instance_id:'prod',display_name:'운영 서버'}], total:1 };
    } else if (path.endsWith('/thresholds/rules')) {
      json = { rules: [], revision: 0 };
    } else if (path.endsWith('/resources')) {
      json = { latest: {}, disks: [], history: [], disk_history: [] };
    } else if (path.endsWith('/projects')) {
      json = {
        items: [
          {
            project_id: 'example',
            display_name: '예시 프로젝트',
            enabled: true,
            status: 'UP',
            instances: [],
          },
        ],
        total: 1,
        page: 0,
        size: 50,
      };
    } else if (path.endsWith('/dashboard')) {
      json = {
        projects: [],
        failed_api_count: 0,
        expiring_certificate_count: 0,
        service_balances: [],
        status_causes: [],
        history: { resources: [], api: [] },
      };
    } else if (path.endsWith('/xlog')) {
      json = {
        items: [],
        summary: { count: 0, errors: 0, average_ms: null, p95_ms: null },
        enabled_projects: 0,
        eligible_instances: 0,
        connected_instances: 0,
      };
    } else if (
      path.endsWith('/roles') ||
      path.endsWith('/menus') ||
      path.endsWith('/permissions')
    ) {
      json = [];
    }
    return route.fulfill({ json });
  });
}

test('화면 폭이 바뀌어도 종합 현황과 장애 관리의 메뉴 위치가 같다', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?project=example');
  const sider = page.locator('.ant-pro-sider');
  const first = sider.locator('.ant-menu-item').first();
  for (const [width, rail, row, font, icon] of [
    [1024, 156, 34, 12, 14],
    [1366, 176, 38, 13, 16],
    [1920, 184, 38, 14, 16],
    [2560, 184, 38, 14, 16],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(sider).toHaveCSS('width', rail + 'px');
    await expect(first).toHaveCSS('height', row + 'px');
    await expect(first.locator('a')).toHaveCSS('font-size', font + 'px');
    await expect(first.locator('.anticon')).toHaveCSS('font-size', icon + 'px');
    const box = await first.boundingBox();
    await sider.getByRole('link', { name: '장애 관리' }).click();
    await expect(page).toHaveURL(/incidents/);
    await expect(sider).toHaveCSS('width', rail + 'px');
    expect(await first.boundingBox()).toEqual(box);
    await first.locator('a').click();
    await expect(page.locator('.dashboard-top')).toBeVisible();
  }
  await page.setViewportSize({ width: 992, height: 900 });
  await page.goto('/settings/thresholds?project=example');
  const labels = sider.locator('.ant-menu-sub .ant-menu-title-content');
  await expect(labels.filter({ hasText: '인증서 대상 관리' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      labels.evaluateAll((items) =>
        items.filter((item) => item.scrollWidth > item.clientWidth).map((item) => item.textContent),
      ),
    )
    .toEqual([]);
});

for (const appearance of ['light', 'dark'] as const) {
  test(`공통 LNB ${appearance}: 접기 중 정렬·본문 폭 한 번 변경·동작 줄이기`, async ({ page }) => {
    await mockApi(page);
    await page.addInitScript(
      (value) => localStorage.setItem('monitoring.theme', value),
      appearance,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/settings/users?project=example');
    const toggle = page.getByRole('button', { name: '사이드 메뉴 접기', exact: true });
    await toggle.focus();
    const motion = await toggle.evaluate(async (button) => {
      const sider = document.querySelector('.ant-pro-sider')!;
      const spacer = sider.previousElementSibling!;
      const rect = (selector: string) => sider.querySelector(selector)!.getBoundingClientRect();
      const center = (selector: string) => {
        const r = rect(selector);
        return r.x + r.width / 2;
      };
      const icons = () =>
        [...sider.querySelectorAll('.workspace-navigation-icon')].map((icon) => {
          const r = icon.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
      const before = icons();
      const frames: {
        width: number;
        spacer: number;
        toggle: number;
        icons: { x: number; y: number }[];
      }[] = [];
      (button as HTMLButtonElement).click();
      const start = performance.now();
      await new Promise<void>((resolve) => {
        const sample = () => {
          frames.push({
            width: sider.getBoundingClientRect().width,
            spacer: spacer.getBoundingClientRect().width,
            toggle: center('.monitor-sidebar-toggle'),
            icons: icons(),
          });
          if (sider.getBoundingClientRect().width > 64 && performance.now() - start < 2_000)
            requestAnimationFrame(sample);
          else resolve();
        };
        requestAnimationFrame(sample);
      });
      return {
        before,
        frames,
        toggle: center('.monitor-sidebar-toggle'),
        transition: getComputedStyle(sider).transition,
        spacerTransition: getComputedStyle(spacer).transition,
      };
    });
    mkdirSync(captured, { recursive: true });
    writeFileSync(
      `${captured}/${appearance}-collapse-motion.json`,
      JSON.stringify(motion, null, 2),
    );
    expect(motion.frames.at(-1)!.width).toBe(64);
    expect(motion.toggle).toBe(32);
    expect(motion.transition).toContain('0.18s');
    expect(motion.spacerTransition).toContain('none');
    for (const frame of motion.frames) {
      expect(frame.spacer).toBe(64);
      expect(frame.toggle).toBe(32);
      frame.icons.forEach((icon, index) => {
        expect(icon.x).toBe(32);
        expect(Math.abs(icon.y - motion.before[index].y)).toBeLessThanOrEqual(1);
      });
    }
    const expand = page.getByRole('button', { name: '사이드 메뉴 펼치기', exact: true });
    await expect(expand).toBeFocused();
    await expand.press('Enter');
    await expect
      .poll(async () => (await page.locator('.ant-pro-sider').boundingBox())!.width)
      .toBe(176);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.ant-pro-sider')).toHaveCSS('transition-duration', '0s');
    await page.getByRole('button', { name: '사이드 메뉴 접기', exact: true }).click();
    expect((await page.locator('.ant-pro-sider').boundingBox())!.width).toBe(64);
  });

  test(`공통 LNB ${appearance}: 17개 화면의 외형·선택·접기·모바일 메뉴`, async ({ page }) => {
    test.setTimeout(120_000);
    await mockApi(page);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(
      (value) => localStorage.setItem('monitoring.theme', value),
      appearance,
    );
    await page.setViewportSize({ width: 1440, height: 1024 });
    mkdirSync(captured, { recursive: true });
    const snapshots: object[] = [];
    let baseline: unknown;
    for (const [path, selected] of routes) {
      await page.goto(`${path}?project=example`);
      const menu = page.getByRole('menu', { name: '주 메뉴', exact: true });
      await expect(menu).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const header = page.locator('.dashboard-top');
      await expect(header).toBeVisible();
      // 본문 여백은 각 화면에서만 적용하고 공통 헤더는 작업 영역에 맞춘다.
      const content = await page.locator('.ant-pro-layout-content').boundingBox();
      expect(await header.boundingBox()).toMatchObject({
        x: content!.x,
        y: content!.y,
        width: content!.width,
      });
      await expect(header.locator('h1')).toHaveText(path === '/instances' ? '전체 서버 수집 현황' : selected);
      await expect(header.locator('.dashboard-account')).toBeVisible();
      await expect(header.getByRole('button', { name: '새로고침' })).toHaveCount(0);
      await expect(header.getByRole('link', {name: '장애 관리대장'})).toHaveCount(0);
      await expect(page.locator('.ant-pro-sider .workspace-navigation-icon')).toHaveCount(9);
      await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(menu.getByRole('link', { name: selected, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(menu.getByRole('link', { name: selected, exact: true })).toHaveAttribute(
        'href',
        path.startsWith('/settings/') && path !== '/settings/thresholds' ? (path === '/settings/instances' ? '/settings/projects' : path) : /project=example/,
      );
      await expect(page.locator('.ant-pro-sider a[target="_blank"]')).toHaveCount(0);
      await expect(page.locator('.monitor-sidebar-eyebrow')).toHaveCount(0);
      await expect(page.locator('.ant-pro-sider')).toHaveCSS('width', '176px');
      const state = await page.evaluate(() => {
        const rect = (element: Element) => {
          const r = element.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        const sider = document.querySelector('.ant-pro-sider')!;
        const menu = sider.querySelector('[aria-label="주 메뉴"]')!;
        return {
          sider: rect(sider),
          logo: rect(sider.querySelector('.ant-pro-sider-logo')!),
          brand: rect(sider.querySelector('.monitor-side-brand img')!),
          rows: [...menu.children].map((item) =>
            rect(item.querySelector('.ant-menu-submenu-title') ?? item),
          ),
          icons: [...sider.querySelectorAll('.workspace-navigation-icon')].map((icon) => ({
            text: icon.textContent,
            ...rect(icon),
          })),
          background: getComputedStyle(sider).backgroundColor,
        };
      });
      expect(state.sider.width).toBe(176);
      expect(state.logo.height).toBe(52);
      expect(state.brand).toMatchObject({ width: 40, height: 18 });
      await expect(page.locator('.monitor-side-brand img')).toHaveAttribute(
        'src',
        appearance === 'dark' ? '/assets/icu-wordmark.svg' : '/assets/icu-wordmark-light.svg',
      );
      expect(state.rows[0].y).toBeCloseTo(64, 0);
      for (const row of state.rows) expect(row.height).toBe(38);
      const common = {
        logo: state.logo,
        brand: state.brand,
        rows: state.rows,
        icons: state.icons,
        background: state.background,
      };
      if (baseline === undefined) baseline = common;
      else expect(common).toEqual(baseline);
      snapshots.push({ path, selected, ...state });
      if (['/incidents', '/', '/settings/thresholds'].includes(path)) {
        await page.locator('.ant-pro-sider').screenshot({
          path: `${captured}/${appearance}-${path === '/' ? 'overview' : path.replaceAll('/', '-')}.png`,
        });
      }
    }
    await page.goto('/incidents?project=example');
    const fold = page.getByRole('button', { name: '사이드 메뉴 접기', exact: true });
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.ant-pro-sider')).toHaveClass(/ant-pro-sider-collapsed/);
    await expect(page.locator('.monitor-side-brand')).toBeHidden();
    await expect
      .poll(async () => (await page.locator('.ant-pro-sider').boundingBox())!.width)
      .toBeLessThanOrEqual(80);
    const expand = page.getByRole('button', { name: '사이드 메뉴 펼치기', exact: true });
    await expand.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.ant-pro-sider')).not.toHaveClass(/ant-pro-sider-collapsed/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/incidents?project=example');
    await page.getByRole('button', { name: '메뉴 열기', exact: true }).click();
    const mobileMenu = page.getByRole('menu', { name: '주 메뉴', exact: true });
    await expect(mobileMenu).toBeVisible();
    await expect(mobileMenu.locator('.workspace-navigation-icon')).toHaveCount(9);
    const drawer = page.getByRole('dialog');
    const closeMenu = drawer.getByRole('button', { name: '메뉴 닫기', exact: true });
    await expect(closeMenu).toBeVisible();
    const account = drawer.locator(
      '.monitor-mobile-menu-controls .monitor-account-trigger--sidebar',
    );
    await expect(account.locator('.anticon-user')).toBeVisible();
    await expect(account.locator('.account-username')).toHaveText('운영자');
    await expect(drawer.getByRole('combobox')).toHaveCount(0);
    await expect(account).toBeInViewport({ ratio: 1 });
    const footer = await drawer.locator('.monitor-mobile-menu-controls').boundingBox();
    const row = await account.boundingBox();
    expect(Math.abs(footer!.x + footer!.width / 2 - row!.x - row!.width / 2)).toBeLessThanOrEqual(1);
    await closeMenu.click();
    await expect(mobileMenu).toBeHidden();
    await page.getByRole('button', { name: '메뉴 열기', exact: true }).click();
    await expect(mobileMenu).toBeVisible();
    await account.click();
    await expect(page.getByRole('menu', { name: '계정 메뉴', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(mobileMenu).toBeVisible();
    await expect(page.getByRole('menu', { name: '계정 메뉴', exact: true })).toBeHidden();
    await expect(account).toHaveCSS('height', '52px');
    await page.screenshot({ path: `${captured}/mobile-sidebar-${appearance}.png` });
    await mobileMenu.getByRole('link', { name: '자원 현황', exact: true }).click();
    await expect(page).toHaveURL(/\/resources\?project=example/);
    await expect(mobileMenu).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect(errors).toEqual([]);
    writeFileSync(`${captured}/geometry-${appearance}.json`, JSON.stringify(snapshots, null, 2));
  });
}

test('공통 LNB는 사용자 메뉴 순서·이름·권한과 설정 하위 권한을 보존', async ({ page }) => {
  await mockApi(page, true);
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto('/settings/thresholds?project=example');
  const menu = page.getByRole('menu', { name: '주 메뉴', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.locator(':scope > li')).toHaveCount(3);
  await expect(menu.locator(':scope > li').first()).toContainText('자원 관리');
  await expect(menu.getByRole('link', { name: '장애 규칙 등록', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(menu.getByRole('link', { name: '사용자 관리', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: '프로젝트 관리', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: '인증서 대상 관리', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: '인스턴스 관리', exact: true })).toHaveCount(0);
  await expect(page.getByText('조회 전용', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '저장', exact: true })).toHaveCount(0);
});

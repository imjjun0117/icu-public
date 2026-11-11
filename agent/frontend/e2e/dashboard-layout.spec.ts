import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// 다섯 해상도의 차트 렌더링과 모바일 선택·접기 동작을 한 번에 확인
test.setTimeout(60_000);

const GB = 1024 ** 3;
const captured = resolve(process.cwd(), '../../.run/overview-rebuild');
const projectId = 'example';
const instanceId = 'api-01';

for (const appearance of ['light', 'dark'] as const) {
  test(`종합현황 ${appearance}: 화면 너비에 맞춰 확장하고 여러 디스크에서도 카드 정렬 유지`, async ({
    page,
  }) => {
    await page.addInitScript(
      (value) => localStorage.setItem('monitoring.theme', value),
      appearance,
    );
    await page
      .context()
      .addCookies([{ name: 'XSRF-TOKEN', value: 'layout-test', url: 'http://127.0.0.1:5173' }]);
    const now = Date.now();
    const instance = {
      project_id: projectId,
      instance_id: instanceId,
      display_name: 'API 서버',
      status: 'UP',
      collection_status: 'UP',
      last_seen_at: new Date(now).toISOString(),
    };
    const project = {
      project_id: projectId,
      display_name: '예시 프로젝트',
      status: 'UP',
      instances: [instance],
    };
    const history = [0.5, 0.78].map((value, index) => ({
      sampled_at: new Date(now - (1 - index) * 60_000).toISOString(),
      system_cpu_ratio: value,
      physical_memory_used_bytes: 8 * GB,
      physical_memory_total_bytes: 16 * GB,
      heap_used_bytes: GB,
      heap_max_bytes: 4 * GB,
    }));
    const disks = [
      { path_id: 'data', path_display: '/data', used_bytes: 51 * GB, total_bytes: 100 * GB },
      {
        path_id: 'logs',
        path_display: '/var/application/very-long-volume-name/logs',
        used_bytes: 26 * GB,
        total_bytes: 100 * GB,
      },
    ];
    const items = [200, 500].map((status, index) => ({
      id: index + 1,
      project_id: projectId,
      instance_id: instanceId,
      project_name: project.display_name,
      instance_name: instance.display_name,
      received_at: new Date(now).toISOString(),
      payload: {
        started_at: now - index * 60_000,
        duration_ms: 100 + index * 400,
        status,
        method: 'GET',
        path: '/checkout',
      },
    }));
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      let json: object = { items: [] };
      if (path.endsWith('/session/me')) json = { username: '운영자', role: 'ADMIN' };
      else if (path.endsWith('/projects')) json = { items: [project] };
      else if (path.endsWith('/instances')) json = { items: [instance] };
      else if (path.endsWith('/dashboard'))
        json = {
          projects: [project],
          failed_api_count: 1,
          expiring_certificate_count: 0,
          status_causes: [],
          service_balances: [],
          history: { resources: [], api: [] },
        };
      else if (path.endsWith('/resources'))
        json = {
          latest: history.at(-1),
          history,
          disks,
          disk_history: disks.map((disk) => ({ ...disk, sampled_at: new Date(now).toISOString() })),
          stale: false,
        };
      else if (path.endsWith('/db-pools'))
        json = {
          items: [
            {
              pool_id: 'main',
              name: '기본 DB 연결 풀',
              active: 0,
              max_size: 10,
              idle: 8,
              waiters: null,
            },
          ],
          history: [],
          stale: false,
        };
      else if (path.endsWith('/xlog'))
        json = {
          items,
          summary: { count: 2, errors: 1, average_ms: 300, p95_ms: 500 },
          enabled_projects: 1,
          eligible_instances: 1,
          connected_instances: 1,
        };
      return route.fulfill({ json });
    });
    mkdirSync(captured, { recursive: true });
    for (const width of [1440, 1920, 2560, 1024, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      await page.goto(`/?project=${projectId}&instance=${instanceId}`);
      await expect(page.locator('.ui-metric')).toHaveCount(4);
      await expect(page.locator('.ui-xlog')).toHaveCount(1);
      await expect(page.locator('.ui-metric .ui-title-icon')).toHaveCount(4);
      await expect(page.locator('.ui-xlog .ui-title-icon')).toHaveCount(1);
      await expect(page.locator('.dashboard-pool-heading h3')).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (width >= 1101) {
        const resetErrors = await page.locator('.ui-metric .ui-button').evaluateAll((buttons) =>
          buttons.map((button) => {
            const box = button.getBoundingClientRect();
            const children = [...button.children].map((child) => child.getBoundingClientRect());
            return Math.max(
              ...children.map((child) =>
                Math.abs(child.y + child.height / 2 - box.y - box.height / 2),
              ),
            );
          }),
        );
        expect(resetErrors.every((error) => error <= 1)).toBe(true);
      }
      const connection = page.getByRole('region', { name: 'DB Connection', exact: true });
      if (width >= 768) {
        await expect(connection.getByRole('heading', { name: 'DB Connection' })).toBeVisible();
        await expect(
          connection.getByRole('progressbar', { name: '기본 DB 연결 풀 DB 연결 사용률' }),
        ).toHaveAttribute('aria-valuenow', '0');
        await expect(connection.getByText('미수집', { exact: true })).toBeVisible();
      }
      const body = (await page.locator('.dashboard-summary').boundingBox())!;
      expect(body.width).toBe(width >= 992 ? width - 224 - 64 : width - 32);
      if (width >= 1101) {
        expect(body.x).toBe(256);
        const path = (await page.locator('.monitor-workspace-path').boundingBox())!;
        const actions = (await page.locator('.monitor-workspace-actions').boundingBox())!;
        expect(path.x).toBe(body.x);
        expect(actions.x + actions.width).toBe(body.x + body.width);
        const cards = await page.locator('.ui-metric').all();
        const cardHeight = (await cards[0].boundingBox())!.height;
        expect(cardHeight).toBeGreaterThanOrEqual(352);
        expect(cardHeight).toBeLessThanOrEqual(440);
        for (const card of cards) {
          const box = (await card.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(368);
          expect(box.height).toBe(cardHeight);
        }
        const grid = (await page.locator('.dashboard-resource-grid').boundingBox())!;
        const xlog = (await page.locator('.ui-xlog').boundingBox())!;
        expect(grid.height).toBe(cardHeight * 2 + 16);
        expect(xlog.height).toBe(grid.height);
        if (width === 1440) {
          expect(cardHeight).toBe(352);
        } else {
          expect(cardHeight).toBeGreaterThan(352);
          expect(
            (await cards[0].locator('.ui-metric__plot').boundingBox())!.height,
          ).toBeGreaterThan(182);
        }
        expect(grid.y).toBe(xlog.y);
        const disk = page.locator('.ui-metric').last();
        await expect(disk.getByText('51%', { exact: true }).first()).toBeVisible();
        await disk.getByRole('combobox', { name: '디스크 볼륨' }).click();
        await page
          .locator('.ant-select-item-option-content')
          .getByText(disks[1].path_display, { exact: true })
          .click();
        await expect(disk.getByText('26%', { exact: true }).first()).toBeVisible();
        expect((await disk.boundingBox())!.height).toBe(cardHeight);
        expect((await page.locator('.ui-metric').nth(2).boundingBox())!.height).toBe(cardHeight);
        const request = page.getByRole('link', { name: 'HTTP 오류 1건 보기' });
        await expect(request).toHaveAttribute('href', /errorsOnly=true/);
      } else if (width === 390) {
        expect(body.width).toBe(358);
        expect(body.height).toBe(240);
        const projectSelect = page.getByRole('combobox', { name: '대시보드 프로젝트 필터' });
        await projectSelect.click();
        const projectPopup = page.locator('.ui-select-menu:visible');
        await expect(projectPopup).toBeVisible();
        await expect.poll(async () => {
          const control = (await projectSelect.locator('..').boundingBox())!;
          const popup = (await projectPopup.boundingBox())!;
          return popup.y + popup.height <= control.y + 1;
        }).toBe(true);
        await page.keyboard.press('Escape');
        await expect(page.locator('.instance-dashboard')).toBeVisible();
        await expect(page.locator('.ui-disclosure__toggle')).toHaveCount(4);
        await expect(page.locator('.ui-metric').first()).toBeHidden();
        const cpuToggle = page.locator('.ui-disclosure__toggle').first();
        await cpuToggle.click();
        await expect(cpuToggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('.ui-metric').first()).toBeVisible();
        await cpuToggle.click();
        await expect(page.locator('.ui-metric').first()).toBeHidden();
        const diskToggle = page.locator('.ui-disclosure__toggle').last();
        await diskToggle.click();
        const mobileDisk = page
          .locator('.ui-disclosure__action')
          .getByRole('combobox', { name: '디스크 볼륨' });
        await mobileDisk.click();
        await page
          .locator('.ant-select-item-option-content')
          .getByText(disks[1].path_display, { exact: true })
          .click();
        await expect(diskToggle).toContainText('26%');
        await diskToggle.click();
      }
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        document.documentElement.style.scrollBehavior = 'auto';
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.screenshot({
        path: resolve(captured, `layout-${width}-${appearance}.png`),
        fullPage: true,
      });
    }
  });
}

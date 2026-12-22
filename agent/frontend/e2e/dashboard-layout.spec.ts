import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

// 8개 해상도의 배경·차트 렌더링과 모바일 패널 전환 동작을 한 번에 확인
test.setTimeout(90_000);

const GB = 1024 ** 3;
const captured = resolve(process.env.DASHBOARD_CAPTURE_DIR ?? '../../.run/overview-rebuild');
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
      host_name: 'api-01.example.test',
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
        duration_ms: index === 0 ? 100 : 1500,
        status,
        method: 'GET',
        path: '/checkout',
      },
    }));
    let stale = false;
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
          service_balances: [
            {
              project_id: projectId,
              instance_id: instanceId,
              check_id: 'messages',
              name: '발송 서비스',
              status: 'UP',
              service_info: {
                title: '팝빌 · 문자/알림톡',
                status: 'UP',
                description: '같은 과금 대상의 예상 건수는 합산하지 않습니다.',
                metrics: [
                  {
                    key: 'balance',
                    label: '알림톡 과금 잔액',
                    value: 186162,
                    unit: 'P',
                    warning: 10000,
                    critical: 0,
                    status: 'UP',
                  },
                  {
                    key: 'charged_points_30d',
                    label: '연동회원 최근 30일 충전 포인트',
                    value: null,
                    unit: 'P',
                    status: 'UNKNOWN',
                  },
                  {
                    key: 'balance_source',
                    label: '알림톡 과금 대상',
                    value: '파트너',
                    unit: '',
                    status: 'UP',
                  },
                  {
                    key: 'partner_balance',
                    label: '파트너 잔액',
                    value: 186162,
                    unit: 'P',
                    status: 'UP',
                  },
                  {
                    key: 'member_balance',
                    label: '연동회원 잔액',
                    value: 0,
                    unit: 'P',
                    status: 'UP',
                  },
                  ...['알림톡', 'SMS', 'LMS'].flatMap((type, index) => {
                    const key = ['ats', 'sms', 'lms'][index];
                    return [
                      {
                        key: key + '_balance_source',
                        label: type + ' 과금 대상',
                        value: '파트너',
                        unit: '',
                        status: 'UP',
                      },
                      {
                        key: key + '_unit_cost',
                        label: type + ' 건당 단가',
                        value: [8, 14, 34][index],
                        unit: 'P',
                        status: 'UP',
                      },
                      {
                        key: key + '_remaining_estimate',
                        label: type + ' 예상 발송 가능 건수',
                        value: [23270, 13297, 5475][index],
                        unit: '건',
                        critical: 0,
                        status: 'UP',
                      },
                    ];
                  }),
                ],
              },
            },
          ],
          history: { resources: [], api: [] },
        };
      else if (path.endsWith('/resources'))
        json = {
          latest: history.at(-1),
          history,
          disks,
          disk_history: disks.map((disk) => ({ ...disk, sampled_at: new Date(now).toISOString() })),
          stale,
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
          stale,
        };
      else if (path.endsWith('/xlog/rows')) json = items;
      else if (path.endsWith('/xlog'))
        json = {
          items: [],
          points: items.map(({ id, payload: p }) => [id, p.started_at, p.duration_ms, p.status]),
          summary: { count: 2, errors: 1, average_ms: 800, p95_ms: 1500 },
          enabled_projects: 1,
          eligible_instances: 1,
          connected_instances: 1,
        };
      return route.fulfill({ json });
    });
    mkdirSync(captured, { recursive: true });
    const dashboard = page.waitForRequest('**/api/v1/dashboard?*');
    let releaseDashboard!: () => void;
    let releaseXlog!: () => void;
    const dashboardReady = new Promise<void>((resolve) => (releaseDashboard = resolve));
    const xlogReady = new Promise<void>((resolve) => (releaseXlog = resolve));
    await page.route(
      '**/api/v1/dashboard?*',
      async (route) => {
        await dashboardReady;
        await route.fallback();
      },
      { times: 1 },
    );
    await page.route(
      '**/api/v1/xlog?*',
      async (route) => {
        await xlogReady;
        await route.fallback();
      },
      { times: 1 },
    );
    for (const width of [1440, 1920, 2560, 1024, 992, 991, 768, 390]) {
      stale = width === 1920 || width === 390;
      await page.setViewportSize({ width, height: 1050 });
      await page.goto(`/?project=${projectId}&instance=${instanceId}`);
      if (width === 1440) {
        await dashboard;
        const overlay = page.locator('.monitor-page-loading');
        await expect(overlay).toHaveCSS('opacity', '1');
        const logo = overlay.locator('img');
        const box = (await logo.boundingBox())!;
        expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
        expect(Math.abs(box.y + box.height / 2 - 525)).toBeLessThan(6);
        await page.screenshot({ path: resolve(captured, 'loading-' + appearance + '.png') });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(logo).toHaveCSS('animation-name', 'none');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        releaseDashboard();
        await expect(page.locator('.dashboard-requests .monitor-panel-loading')).toBeVisible();
        await expect(overlay).toHaveCount(0);
        await expect(page.getByText('데이터를 불러오는 중입니다.')).toHaveCount(0);
        await expect(page.locator('.dashboard-resource')).toHaveCount(4);
        const requests = page.locator('.ui-xlog__body');
        await expect(requests).toHaveCSS('animation-name', 'none');
        releaseXlog();
        await expect(page.locator('.monitor-panel-loading')).toHaveCount(0);
        await expect(requests).toHaveCSS('animation-name', 'dashboard-data-enter');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(requests).toHaveCSS('animation-name', 'none');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
      }
      await expect(page.locator('.dashboard-resource')).toHaveCount(4, { timeout: 15_000 });
      await expect(page.locator('.ui-metric')).toHaveCount(4);
      await expect(page.locator('.ui-xlog')).toHaveCount(1);
      await expect(page.getByRole('heading', { name: /자원 추이 ·/ })).toHaveCount(0);
      for (const name of ['서버 자원', 'DB 연결 풀']) {
        const header = page
          .getByRole('region', { name, exact: true })
          .locator('.ui-surface__header');
        const warning = header.getByRole('alert').filter({ hasText: '마지막 정상 데이터' });
        if (stale) await expect(warning).toBeVisible();
        else await expect(warning).toHaveCount(0);
      }
      await page.evaluate(() => document.fonts.ready);
      const service = page.locator('.dashboard-service-info');
      await expect(service.locator('.service-summary dd')).toHaveText([
        '186,162P',
        '23,270건',
        '13,297건',
        '5,475건',
      ]);
      if (width >= 1440) {
        expect((await service.boundingBox())!.height).toBeLessThanOrEqual(68);
        expect((await service.boundingBox())!.x).toBeCloseTo(
          (await page.locator('.dashboard-resources .ui-surface__header').boundingBox())!.x,
          0,
        );
      }
      if (width === 1440 || width === 390) {
        const details = service.locator('.service-details');
        await expect(details).toBeHidden();
        const reduced = appearance === 'dark';
        await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
        await service.getByRole('button', { name: /상세 보기/ }).press('Enter');
        await expect(details.locator('dd')).toHaveCount(14);
        await expect(details).toContainText('미수집');
        await expect(details).toHaveCSS('animation-name', reduced ? 'none' : 'dashboard-reveal');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await service.getByRole('button', { name: /상세 접기/ }).press('Space');
        await expect(details).toBeHidden();
        await expect(service.getByRole('button', { name: /상세 보기/ })).toBeFocused();
        await page.emulateMedia({ reducedMotion: 'no-preference' });
      }
      const scope = page.getByRole('form', { name: '대시보드 조회 범위' });
      await expect(scope.getByRole('combobox')).toHaveCount(2);
      await expect(page.getByRole('combobox', { name: '관제 조회 기간' })).toBeVisible();
      await expect(
        scope.getByRole('combobox', {
          name: width >= 992 ? '프로젝트 선택' : '대시보드 프로젝트 필터',
        }),
      ).toBeVisible();
      await expect(page.getByRole('region', { name: '마지막 API 점검 실패' })).toContainText(
        '마지막 점검 기준',
      );
      await expect(page.getByRole('link', { name: '실패 API 1개 목록' })).toHaveAttribute(
        'href',
        /status=DOWN&usage=used/,
      );
      await expect(page.getByRole('region', { name: /기본 DB 연결 풀/ })).toBeVisible();
      await expect(page.locator('.dashboard-pool-metrics')).toContainText('미수집');
      await expect(page.locator('.dashboard-pool-metrics')).toContainText('0/ 10');
      await expect(page.locator('.slow-requests button')).toHaveCount(2);
      await expect(page.locator('.slow-requests button').first()).toContainText('1.50 초');
      await expect(page.locator('.slow-requests button').last()).toContainText('100 ms');
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
      if (width >= 768) {
        const tops = await scope
          .locator('.ant-select')
          .evaluateAll((elements) => elements.map((e) => e.getBoundingClientRect().top));
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
      }
      if (width >= 992) {
        const plots = page.locator('.dashboard-resource-grid .ui-metric__plot');
        await expect(plots.locator('canvas')).toHaveCount(4);
        const rects = await plots.evaluateAll((elements) =>
          elements.map((e) => e.getBoundingClientRect().toJSON()),
        );
        for (const rect of rects) {
          expect(rect.x).toBeCloseTo(rects[0].x, 0);
          expect(rect.width).toBeCloseTo(rects[0].width, 0);
          expect(rect.height).toBeGreaterThan(60);
        }
        await page.getByText('오류만', { exact: true }).click();
        if (width === 1440) {
          const checked = page.locator('.slow-toolbar .ant-checkbox-checked');
          const accent = appearance === 'light' ? 'rgb(36, 95, 166)' : 'rgb(166, 199, 238)';
          await expect(checked).toHaveCSS('background-color', accent);
          await page.mouse.move(0, 0);
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          await expect(checked).toHaveCSS('outline-color', accent);
          await expect(checked).toHaveCSS('background-color', accent);
        }
        await expect(page.locator('.slow-requests > button')).toHaveCount(1);
        await expect(page.locator('.slow-requests > button')).toContainText('1.50 초');
        await page.getByText('오류만', { exact: true }).click();
        await page.getByText('1초 이하', { exact: true }).click();
        await expect(page.locator('.slow-requests > button')).toHaveCount(1);
        await expect(page.locator('.slow-requests > button')).toContainText('100 ms');
        await page.locator('.xlog-compact-plot-heading').getByText('전체', { exact: true }).click();
        if (width === 1440) {
          const plot = page.locator('.xlog-scatter');
          await expect(plot.locator('canvas').first()).toBeVisible();
          const rect = (await plot.boundingBox())!;
          await page.mouse.move(rect.x + 100, rect.y + 80);
          await page.mouse.down();
          await page.mouse.move(rect.x + 240, rect.y + 80, { steps: 10 });
          await page.mouse.up();
          await expect(page.locator('.slow-requests > button')).toHaveCount(0);
          const reset = page.getByRole('button', { name: 'XLog 확대 초기화' });
          await expect(page.getByRole('button', { name: '선택 구간 해제' })).toBeVisible();
          await reset.click();
          await expect(reset).toBeDisabled();
          await expect(page.locator('.slow-requests > button')).toHaveCount(2);
        }
        await plots.first().focus();
        await page.keyboard.press('End');
        await expect(page.locator('.sample-readout')).toContainText('78%');
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('.sample-readout')).toContainText('50%');
        await page.keyboard.press('Escape');
        await expect(page.locator('.sample-readout')).toBeHidden();
        await page.getByRole('button', { name: 'RAM 차트 확대' }).click();
        await expect(plots).toHaveCount(1);
        await expect(page.locator('.ui-metric__statistics')).toBeVisible();
        await page.getByText('비교', { exact: true }).click();
        await expect(plots).toHaveCount(4);
      }
      if (width >= 1100) {
        const resource = (await page.locator('.dashboard-resources').boundingBox())!;
        const db = (await page.locator('.dashboard-pool-card').boundingBox())!;
        const xlog = (await page.locator('.ui-xlog').boundingBox())!;
        const dashboard = (await page.locator('.dashboard-page').boundingBox())!;
        expect(resource.x - dashboard.x).toBeLessThanOrEqual(28);
        expect(dashboard.x + dashboard.width - xlog.x - xlog.width).toBeLessThanOrEqual(28);
        expect(resource.x).toBeCloseTo(db.x, 0);
        expect(resource.width).toBeCloseTo(db.width, 0);
        expect(resource.y).toBeCloseTo(xlog.y, 0);
        expect(db.y + db.height).toBeCloseTo(xlog.y + xlog.height, 0);
        expect(db.y + db.height).toBeLessThanOrEqual(1050);
      }
      if (width === 2560 || width === 390) {
        for (const id of [
          'dashboard-project-select',
          'instance-scope-select',
          'dashboard-period',
        ]) {
          const input = page.locator('#' + id);
          await input.click();
          const menu = page.locator('.ui-compact-menu:visible');
          await expect(menu).toBeInViewport();
          const selected = menu.locator('.ant-select-item-option-selected');
          await expect(selected).toHaveCSS(
            'background-color',
            appearance === 'dark' ? 'rgb(41, 62, 84)' : 'rgb(234, 241, 251)',
          );
          await expect(selected).toHaveCSS('font-size', '12px');
          await expect(selected.locator('.anticon-check')).toBeVisible();
          if (id === 'instance-scope-select') {
            const search = menu.getByRole('textbox', { name: '인스턴스명·호스트 검색' });
            await search.fill('no-such-host');
            await expect(menu.locator('.ant-select-item-option')).toHaveCount(0);
            await search.fill('example.test');
            await expect(selected).toContainText('api-01.example.test');
            await search.press('Enter');
          } else await input.press('Escape');
          await expect(menu).toBeHidden();
        }
      }
      if (width < 992) {
        await expect(page.locator('.ui-xlog')).toBeHidden();
        await page.locator('.dashboard-mobile-switch label').last().click();
        await expect(page.locator('.ui-xlog .xlog-scatter canvas').first()).toBeVisible();
        await expect(page.locator('.dashboard-primary')).toBeHidden();
        await page.locator('.dashboard-mobile-switch label').first().click();
        await expect(page.locator('.ui-metric').first()).toBeVisible();
      }
      if (width === 1440 || width === 390) {
        await page.getByRole('button', { name: '서버 자원 전체 화면' }).click();
        const dialog = page.getByRole('dialog');
        await expect(
          dialog.getByRole('button', { name: '서버 자원 전체 화면 닫기' }),
        ).toBeVisible();
        await expect(dialog.locator('.ui-metric')).toHaveCount(4);
        await expect(dialog.getByRole('link', { name: '서버 자원' })).toBeInViewport();
        if (stale) await expect(dialog.getByText('마지막 정상 데이터')).toBeInViewport();
        await dialog.getByRole('button', { name: 'RAM 차트 확대' }).click();
        await expect(dialog.locator('.ui-metric__statistics')).toBeVisible();
        await dialog.getByText('비교', { exact: true }).click();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(page.getByRole('button', { name: '서버 자원 전체 화면' })).toBeFocused();
      }
      await expect(page.getByRole('combobox', { name: '디스크 볼륨' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: '디스크 상세 보기' })).toHaveAttribute(
        'href',
        /disk=data/,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        document.documentElement.style.scrollBehavior = 'auto';
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
      if (width >= 992) {
        const brand = (await page.locator('.monitor-side-brand:visible').first().boundingBox())!;
        const title = (await page.locator('.dashboard-top h1').boundingBox())!;
        expect(brand.x + brand.width).toBeLessThan(title.x);
        await expect(page.getByRole('button', { name: /계정 메뉴/ })).toBeVisible();
      }
      await page.screenshot({
        path: resolve(captured, `layout-${width}-${appearance}.png`),
        fullPage: true,
      });
    }
  });
}

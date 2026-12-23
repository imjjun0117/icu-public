import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

for (const appearance of ['light', 'dark'] as const) {
  test(
    'XLog ' + appearance + ' 범위, 검색, 정렬, 페이지 이동, 구간 확대와 IP 관리',
    async ({ page }) => {
      test.setTimeout(90000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(
        (theme) => localStorage.setItem('monitoring.theme', theme),
        appearance,
      );
      await page
        .context()
        .addCookies([{ name: 'XSRF-TOKEN', value: 'layout-test', url: 'http://127.0.0.1:5173' }]);
      const now = Date.now();
      const capture = process.env.XLOG_CAPTURE_DIR;
      if (capture) mkdirSync(capture, { recursive: true });
      const paths = [
        '/api/catalog/search',
        '/account/orders/',
        '/assets/images/catalog/placeholder-thumbnail-optimized-1024x1024.png',
        '/help/terms/',
        '/products/categories/',
        '/images/cover.jpg',
        '/files/download',
        '/api/posts',
        '/api/announcements',
      ];
      const records = Array.from({ length: 1045 }, (_, i) => ({
        id: 1045 - i,
        project_id: 'example',
        instance_id: 'prod',
        project_name: 'SAMPLE',
        instance_name: 'SAMPLE 운영',
        received_at: new Date(now).toISOString(),
        payload: {
          started_at: now - i * 3400,
          duration_ms:
            i % 97 === 0
              ? 3227 + i * 6
              : i % 23 === 0
                ? 800 + (i % 180)
                : i % 3 === 0
                  ? 0
                  : ((i * 13) % 23) ** 2 % 147,
          client_ip: '192.0.2.' + ((i % 59) + 1),
          method: 'GET',
          path: paths[i % paths.length],
          status: i % 29 === 0 ? 500 : i % 5 === 1 ? 404 : 200,
        },
      }));
      let reads = 0,
        blockReads = 0;
      await page.route('**/api/v1/**', async (route) => {
        const url = new URL(route.request().url());
        let json: object = { items: [] };
        const params = url.searchParams;
        const term = params.get('search') || '';
        const matched = records.filter(
          ({ payload: p }) => !term || p.path.includes(term) || p.client_ip === term,
        );
        if (url.pathname.endsWith('/xlog/rows')) {
          const ids = params.get('ids')?.split(',').map(Number);
          if (ids) return route.fulfill({ json: records.filter((r) => ids.includes(r.id)) });
          const page = Number(params.get('page')),
            size = Number(params.get('size'));
          const key = params.get('sort') === 'duration_ms' ? 'duration_ms' : 'started_at';
          const direction = params.get('asc') === 'true' ? 1 : -1;
          const rows = matched
            .filter(
              ({ id, payload: p }) =>
                id <= Number(params.get('maxId')) &&
                p.started_at >= Number(params.get('fromMs')) &&
                (!params.has('toMs') || p.started_at <= Number(params.get('toMs'))) &&
                (params.get('errorsOnly') !== 'true' || p.status >= 400) &&
                (params.get('slow') !== 'true' || p.duration_ms > 1000),
            )
            .sort((a, b) => direction * (a.payload[key] - b.payload[key]) || b.id - a.id);
          return route.fulfill({ json: rows.slice(page * size, (page + 1) * size) });
        }
        if (url.pathname.endsWith('/session/me')) json = { username: 'operator', role: 'ADMIN' };
        else if (url.pathname.endsWith('/projects'))
          json = {
            items: [
              { project_id: 'example', display_name: 'SAMPLE', enabled: true, instances: [] },
            ],
          };
        else if (url.pathname.endsWith('/instances'))
          json = {
            items: [
              {
                project_id: 'example',
                instance_id: 'prod',
                display_name: 'SAMPLE 운영',
                enabled: true,
              },
            ],
          };
        else if (url.pathname.endsWith('/xlog')) {
          expect(url.searchParams.get('project')).toBe('example');
          expect(url.searchParams.get('instance')).toBe('prod');
          reads++;
          expect(params.get('chart')).toBe('true');
          const items = matched.filter(
            (r) => r.payload.started_at >= now - Number(url.searchParams.get('minutes')) * 60000,
          );
          json = {
            items: [],
            points: items
              .filter((r) => r.id > Number(params.get('afterId')))
              .map(({ id, payload: p }) => [id, p.started_at, p.duration_ms, p.status]),
            enabled_projects: 1,
            eligible_instances: 1,
            connected_instances: 1,
            window_start: now - Number(url.searchParams.get('minutes')) * 60000,
            summary: {
              count: items.length,
              errors: items.filter((i) => i.payload.status >= 400).length,
              average_ms: Math.round(
                items.reduce((s, r) => s + r.payload.duration_ms, 0) / items.length,
              ),
              p95_ms: items.map((i) => i.payload.duration_ms).sort((a, b) => a - b)[
                Math.floor(items.length * 0.95)
              ],
            },
          };
        } else if (url.pathname.endsWith('/ip-blocks')) {
          expect(route.request().method()).toBe('GET');
          expect(url.pathname).toContain('/projects/example/instances/prod/');
          blockReads++;
          json = {
            available: true,
            applied: true,
            ips: ['203.0.113.24', '198.51.100.19'],
            details: {
              '203.0.113.24': { requester: '운영팀', reason: '반복된 비정상 요청' },
              '198.51.100.19': { requester: '운영팀', reason: '허용되지 않은 경로 반복 접근' },
            },
          };
        }
        await route.fulfill({ json });
      });
      await page.setViewportSize({ width: 2000, height: 980 });
      await page.goto('/xlog?project=');
      const heading = page.locator('.dashboard-top');
      await expect(heading.getByRole('combobox')).toHaveCount(2);
      await expect(page).toHaveURL(/project=example&instance=prod/);
      const instanceSelect = heading.getByRole('combobox', { name: '인스턴스 선택' });
      await instanceSelect.click();
      const popup = page.locator('.ui-select-menu:visible');
      await expect(popup).toBeVisible();
      await expect(popup.getByText('전체 인스턴스', { exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(popup).toBeHidden();
      await expect(heading.getByRole('button', { name: /새로고침/ })).toHaveCount(0);
      const rows = page.locator('.xl-table tbody tr');
      await expect(rows).toHaveCount(20);
      const chart = page.locator('.xlog-scatter');
      await expect(chart.locator('canvas').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const shot = async (label: string) => {
        if (capture)
          await page.screenshot({
            path: capture + '/' + label + '-' + appearance + '.png',
            animations: 'disabled',
          });
      };
      const btn = (name: string) => page.getByRole('button', { name, exact: true });
      const checkSize = async (width: number, height: number) => {
        await page.setViewportSize({ width, height });
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBe(width);
        const top = await heading
          .locator('.ant-select')
          .evaluateAll((a) => a.map((x) => x.getBoundingClientRect().top));
        expect(Math.abs(top[0] - top[1])).toBeLessThan(2);
        if (width >= 1024) {
          const r = (await page.locator('.xl-pager').boundingBox())!;
          expect(r.y + r.height).toBeLessThanOrEqual(height + 1);
        }
        await page.waitForTimeout(220);
        await shot('menu-' + width);
      };
      await checkSize(2000, 980);
      await btn('IP 차단 관리').click();
      const dialog = page.getByRole('dialog', { name: 'IP 차단 관리' });
      await expect(dialog).toContainText('SAMPLE 운영');
      await expect(dialog).toContainText('반복된 비정상 요청');
      await expect(dialog.getByRole('combobox')).toHaveCount(0);
      await expect(dialog).toHaveCSS('opacity', '1');
      await shot('ip');
      await btn('차단 IP 등록').click();
      const register = page.getByRole('dialog', { name: '차단 IP 등록' });
      await expect(register.getByRole('combobox')).toHaveCount(0);
      const save = btn('저장');
      await expect(save).toBeDisabled();
      const canvas = appearance === 'dark' ? 'rgb(21, 25, 31)' : 'rgb(244, 246, 249)';
      const accent = appearance === 'dark' ? 'rgb(166, 199, 238)' : 'rgb(36, 95, 166)';
      await expect(save).toHaveCSS('background-color', canvas);
      await register.getByLabel('차단 IP', { exact: true }).focus();
      await page.keyboard.press('Shift+Tab');
      await expect(register.locator('.ant-modal-close')).toBeFocused();
      await expect(register.locator('.ant-modal-close')).toHaveCSS('outline-color', accent);
      await shot('register');
      await register.getByLabel('차단 IP', { exact: true }).fill('192.0.2.88');
      await expect(register.getByLabel('요청자')).toHaveValue('operator');
      await expect(register.getByLabel('요청자')).not.toBeEditable();
      await register.getByLabel('차단 사유').fill('동작 확인');
      await expect(save).toBeEnabled();
      await expect(save).toHaveCSS('background-color', accent);
      await btn('취소').click();
      await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
      await expect(dialog).toHaveCount(0);
      await checkSize(1440, 900);
      await btn('다음 페이지').click();
      await expect(page).toHaveURL(/page=2/);
      await expect(rows.first()).toContainText('192.0.2.21');
      await btn('응답시간').click();
      await expect(rows.first()).toContainText('9,047 ms');
      await page.getByRole('button', { name: /^1초 초과/ }).click();
      await expect(rows).toHaveCount(11);
      await page.getByRole('button', { name: /^HTTP 오류/ }).click();
      await expect(rows.first().locator('td').nth(3)).toHaveText(/^(404|500)$/);
      await page.getByRole('button', { name: /^전체/ }).click();
      const search = page.getByRole('textbox', { name: '요청 경로 또는 IP 검색' });
      await search.fill('192.0.2.59');
      await expect(rows).toHaveCount(17);
      await rows.first().click();
      await btn('같은 IP 보기').click();
      await expect(search).toHaveValue('192.0.2.59');
      await search.fill('/files/download');
      await expect(rows.first()).toContainText('/files/download');
      await search.clear();
      await expect(page).not.toHaveURL(/path=/);
      await expect(page.locator('.xl-summary strong').first()).toHaveText('1,045');
      await expect(chart.locator('canvas').first()).toBeVisible();
      const box = (await chart.boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.25, box.y + 65);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.65, box.y + 75, { steps: 12 });
      await page.mouse.up();
      await expect(btn('확대 초기화')).toBeEnabled();
      await expect(page.locator('.xl-summary strong').first()).not.toHaveText('1,045');
      const before = reads;
      await btn('차트 새로고침').click();
      await expect.poll(() => reads).toBeGreaterThan(before);
      await expect(btn('확대 초기화')).toBeEnabled();
      await btn('확대 초기화').click();
      await expect(page.locator('.xl-summary strong').first()).toHaveText('1,045');
      await btn('차트 확대').click();
      await expect(btn('차트 축소')).toBeVisible();
      await btn('차트 축소').click();
      await page.getByRole('combobox', { name: 'XLog 표시 개수' }).click();
      await page.locator('.ant-select-item-option').filter({ hasText: '50개' }).click();
      await expect(rows).toHaveCount(50);
      await page.getByRole('combobox', { name: 'XLog 조회 기간' }).click();
      await page.locator('.ant-select-item-option').filter({ hasText: '최근 5분' }).click();
      await expect(page.locator('.xl-summary strong').first()).toHaveText('89');
      // 5초 자동 갱신 때 새 요청이 들어와도 차트와 목록의 진입 효과는 반복하지 않는다.
      records.unshift({ ...records[0], id: 1046 });
      await expect(page.locator('.xl-summary strong').first()).toHaveText('90', { timeout: 10000 });
      const motions = await page
        .locator('.xlog-scatter, .xl-scroll tbody')
        .evaluateAll((nodes) => nodes.flatMap((node) => node.getAnimations().map((a) => a.id)));
      expect(motions).toEqual([]);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await btn('차트 확대').click();
      await expect(chart).toHaveCSS('animation-name', 'none');
      await btn('차트 축소').click();
      await checkSize(1366, 768);
      await checkSize(1024, 768);
      await checkSize(768, 930);
      await checkSize(390, 844);
      await checkSize(320, 700);
      await page.goto('/xlog?project=example');
      const prev = blockReads;
      await btn('IP 차단 관리').click();
      await expect(dialog.getByRole('combobox')).toHaveCount(0);
      await expect(dialog).toContainText('허용되지 않은 경로');
      expect(blockReads).toBeGreaterThan(prev);
      await shot('ip-mobile');
      await dialog.getByRole('button', { name: '닫기', exact: true }).last().click();
      await expect(dialog).toHaveCount(0);
      expect(errors).toEqual([]);
    },
  );
}

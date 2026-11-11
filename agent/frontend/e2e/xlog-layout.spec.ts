import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

for (const appearance of ['light', 'dark'] as const) {
  test(`XLog ${appearance}: 시안 배치·전체 페이징·필터·상세`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript((theme) => localStorage.setItem('monitoring.theme', theme), appearance);
    const records = Array.from({ length: 1045 }, (_, i) => ({
      id: 1045 - i, project_id: 'example', instance_id: 'prod', project_name: '예시 프로젝트', instance_name: 'API 서버', received_at: new Date().toISOString(),
      payload: { started_at: Date.now() - i * 2000, duration_ms: i % 7 === 0 ? 1284 : 84 + i % 300, method: 'GET', path: `/v1/requests/${i}`, status: i % 7 === 0 ? 500 : 200 },
    }));
    const reads: URL[] = [];
    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      let json: object = { items: [], total: 0, page: 0, size: 50 };
      if (url.pathname.endsWith('/session/me')) {
        json = { username: '운영자', role: 'ADMIN' };
      } else if (url.pathname.endsWith('/projects')) {
        json = { items: [{ project_id: 'example', display_name: '예시 프로젝트', enabled: true, instances: [] }], total: 1 };
      } else if (url.pathname.endsWith('/instances')) {
        json = { items: [{ project_id: 'example', instance_id: 'prod', display_name: 'API 서버', enabled: true }], total: 1 };
      } else if (url.pathname.endsWith('/xlog')) {
        reads.push(url);
        const filtered = records.filter((item) => (!url.searchParams.get('path') || item.payload.path.includes(url.searchParams.get('path')!)) && (url.searchParams.get('errorsOnly') !== 'true' || item.payload.status >= 400));
        const paged = url.searchParams.has('page');
        const size = Number(url.searchParams.get('size') || 20);
        const offset = Number(url.searchParams.get('page') || 0) * size;
        json = { enabled_projects: 1, eligible_instances: 1, connected_instances: 1, summary: { count: filtered.length, errors: filtered.filter((item) => item.payload.status >= 400).length, average_ms: 248, p95_ms: 912 }, items: paged ? filtered.slice(offset, offset + size) : filtered.slice(0, 1000) };
      }
      await route.fulfill({ json });
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/xlog?project=example');
    const list = page.getByRole('region', { name: 'XLog 요청 목록', exact: true });
    await expect(list.locator('tbody tr')).toHaveCount(20);
    const filters = page.getByRole('form', { name: 'XLog 필터' });
    await expect(filters.getByText('프로젝트', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: '프로젝트 선택' })).toBeVisible();
    const metrics = await page.evaluate(() => {
      const box = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      return { filter: box('.xlog-filter-card'), summary: box('.xlog-summary-surface'), chart: box('.xlog-plot-panel'), list: box('.xlog-list-panel'), row: box('.xlog-request-table tbody tr'), pager: box('.ui-pagination__track') };
    });
    mkdirSync('../../.run/xlog-rebuild', { recursive: true });
    writeFileSync(`../../.run/xlog-rebuild/metrics-${appearance}.json`, JSON.stringify(metrics, null, 2));
    expect(metrics.filter.x).toBe(256);
    expect(metrics.filter.y).toBe(195);
    expect(metrics.filter.height).toBe(134);
    expect(metrics.summary.height).toBe(88);
    expect(metrics.chart.height).toBe(410);
    expect(metrics.row.height).toBe(44);
    expect(Math.abs(metrics.pager.x + metrics.pager.width / 2 - (metrics.list.x + metrics.list.width / 2))).toBeLessThanOrEqual(1);
    const pager = page.getByRole('navigation', { name: 'XLog 요청 페이지 이동' });
    await expect(pager.getByRole('button', { name: /\d+ 페이지$/ })).toHaveCount(10);
    await pager.getByRole('button', { name: '다음 10페이지', exact: true }).click();
    await expect(page).toHaveURL(/page=11/);
    await expect(list.getByRole('button', { name: 'GET /v1/requests/200', exact: true })).toBeVisible();
    await pager.getByRole('button', { name: '이전 10페이지', exact: true }).click();
    await expect(list.getByRole('button', { name: 'GET /v1/requests/0', exact: true })).toBeVisible();
    for (let group = 1; group <= 5; group++) {
      await pager.getByRole('button', { name: '다음 10페이지', exact: true }).click();
      await expect(pager.getByRole('button', { name: `${group * 10 + 1} 페이지`, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(list.locator('.xlog-table-scroll')).toHaveAttribute('aria-busy', 'false');
    }
    await expect(list.getByRole('button', { name: 'GET /v1/requests/1000', exact: true })).toBeVisible();
    await pager.getByRole('button', { name: '53 페이지', exact: true }).click();
    await expect(list.locator('tbody tr')).toHaveCount(5);
    await expect(pager.getByRole('button', { name: '다음 페이지', exact: true })).toBeDisabled();
    await expect(pager.getByRole('button', { name: '다음 10페이지', exact: true })).toBeDisabled();
    for (let group = 4; group >= 0; group--) {
      await pager.getByRole('button', { name: '이전 10페이지', exact: true }).click();
      await expect(pager.getByRole('button', { name: `${group * 10 + 1} 페이지`, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(list.locator('.xlog-table-scroll')).toHaveAttribute('aria-busy', 'false');
    }
    await page.getByRole('combobox', { name: 'XLog 표시 개수' }).click();
    await page.locator('.ant-select-item-option[title="50개"]').click();
    await expect(list.locator('tbody tr')).toHaveCount(50);
    await page.goBack();
    await expect(list.locator('tbody tr')).toHaveCount(20);
    await list.getByRole('button', { name: 'GET /v1/requests/0', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '요청 정보' })).toContainText('GET /v1/requests/0');
    await page.getByRole('dialog', { name: '요청 정보' }).locator('.ant-modal-footer').getByRole('button', { name: '닫기', exact: true }).click();
    await page.getByText('HTTP 오류만', { exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'HTTP 오류만' })).toBeChecked();
    await expect.poll(() => reads.filter((url) => url.searchParams.has('page')).at(-1)?.searchParams.get('errorsOnly')).toBe('true');
    await expect(list.locator('tbody tr')).toHaveCount(20);
    await page.getByRole('textbox', { name: '요청 경로 검색' }).fill('/v1/requests/1044');
    await expect(list.locator('tbody tr')).toHaveCount(0);
    await page.getByText('HTTP 오류만', { exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'HTTP 오류만' })).not.toBeChecked();
    await expect(list.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('textbox', { name: '요청 경로 검색' }).fill('');
    await expect(list.locator('tbody tr')).toHaveCount(20);
    mkdirSync('../../.run/xlog-rebuild', { recursive: true });
    writeFileSync(`../../.run/xlog-rebuild/metrics-${appearance}.json`, JSON.stringify(metrics, null, 2));
    for (const width of [1440, 1920, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width < 768) {
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu', { name: '주 메뉴', exact: true })).toBeHidden();
      }
      await page.screenshot({ path: `../../.run/xlog-rebuild/source-${width}-${appearance}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}

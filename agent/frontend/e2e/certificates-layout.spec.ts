import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

test.use({ actionTimeout: 10_000 });

for (const appearance of ['light', 'dark']) {
  test(`인증서 ${appearance}: 시안 배치·필터·페이징·검사·등록과 수정`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    const requests: string[] = [];
    const saves: { method: string; body: Record<string, unknown> }[] = [];
    let checks = 0;
    let count = 3;
    const now = new Date().toISOString();
    const fixtures = Array.from({ length: 25 }, (_, i) => ({
      certificate_target_id: i + 1,
      project_id: 'example',
      hostname:
        ['api.example.com', 'portal.example.com', 'static.example.com'][i] ??
        `api-${i}.example.com`,
      port: 443,
      sni_hostname: 'api.example.com',
      enabled: true,
      check_interval_minutes: 60,
      subject: 'CN=api.example.com',
      issuer: 'Example Issuing CA',
      serial_number: '12:34:56',
      not_before: '2026-01-01T00:00:00Z',
      not_after: '2026-11-20T00:00:00Z',
      days_remaining: [12, 87, 132][i] ?? 20,
      chain_valid: true,
      hostname_valid: true,
      signature_algorithm: 'SHA256withRSA',
      status: i === 0 ? 'WARN' : 'UP',
      message: i === 0 ? 'CERTIFICATE_DAYS_WARNING' : 'OK',
      checked_at: now,
    }));
    await page.addInitScript((v) => localStorage.setItem('monitoring.theme', v), appearance);
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      requests.push(url.pathname + url.search);
      let json: unknown = { items: [], total: 0, page: 0, size: 20 };
      if (url.pathname.endsWith('/session/me')) {
        json = { username: '운영자', role: 'ADMIN' };
      } else if (url.pathname.endsWith('/settings/menus')) {
        json = [];
      } else if (url.pathname.endsWith('/projects')) {
        json = {
          items: [
            { project_id: 'example', display_name: '예시 프로젝트', enabled: true },
            { project_id: 'other', display_name: '다른 프로젝트', enabled: true },
          ],
          total: 2,
        };
      } else if (url.pathname.endsWith('/check')) {
        checks++;
        json = { status: 'ACCEPTED' };
      } else if (
        /\/certificates(?:\/\d+)?$/.test(url.pathname) &&
        ['POST', 'PUT'].includes(request.method())
      ) {
        saves.push({ method: request.method(), body: request.postDataJSON() });
        json = {};
      } else if (url.pathname.endsWith('/certificates')) {
        const current = Number(url.searchParams.get('page') ?? 0);
        const size = Number(url.searchParams.get('size') ?? 200);
        const items = fixtures
          .slice(0, count)
          .filter(
            (item) =>
              (!url.searchParams.get('project') ||
                item.project_id === url.searchParams.get('project')) &&
              (!url.searchParams.get('status') || item.status === url.searchParams.get('status')),
          );
        json = {
          items: items.slice(current * size, (current + 1) * size),
          total: items.length,
          page: current,
          size,
        };
      } else if (url.pathname.endsWith('/dashboard/summary')) {
        json = {
          status_causes: [
            {
              kind: 'CERTIFICATE',
              metric_key: 'CERTIFICATE_DAYS',
              status: 'WARN',
              result_code: null,
              subject_id: '1',
            },
          ],
        };
      }
      await route.fulfill({ json });
    });
    mkdirSync('../../.run/certificates', { recursive: true });
    await page.setViewportSize({ width: 1440, height: 1080 });
    await page.goto('/certificates?project=example');
    const table = page.getByRole('table', { name: '인증서 목록', exact: true });
    await expect(table.locator('tbody tr')).toHaveCount(3);
    await table.getByRole('button', { name: 'api.example.com:443', exact: true }).click();
    const detail = page.getByRole('region', { name: 'SSL 인증서 상세', exact: true });
    await expect(detail).toBeVisible();
    await expect(
      detail.getByRole('heading', { name: 'api.example.com:443', exact: true }),
    ).toBeVisible();
    await expect(detail.locator('.ui-facts > div')).toHaveCount(12);
    const geometry = await page.evaluate(() => {
      const box = (s: string) => {
        const r = document.querySelector(s)!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      return {
        filter: box('.certificate-filter-panel'),
        list: box('.certificate-list-panel'),
        detail: box('.certificate-detail-panel'),
      };
    });
    const wrapping = await page
      .locator('.certificate-filter-fields label')
      .evaluateAll((nodes) =>
        nodes.map(
          (n) => n.scrollHeight <= n.clientHeight + 1 && n.scrollWidth <= n.clientWidth + 1,
        ),
      );
    expect(wrapping).toEqual([true, true]);
    const filters = await page
      .locator('.certificate-filter-fields .ant-form-item')
      .evaluateAll((fields) =>
        fields.map((field) => {
          const label = field.querySelector('label')!.getBoundingClientRect();
          const box = field.querySelector('.ant-select')!.getBoundingClientRect();
          return {
            x: box.x,
            width: box.width,
            center: Math.abs(label.y + label.height / 2 - box.y - box.height / 2),
          };
        }),
      );
    expect(filters.map((field) => field.width)).toEqual([280, 180]);
    for (const field of filters) {
      expect(field.center).toBeLessThanOrEqual(1);
    }
    expect(geometry.filter).toEqual({ x: 256, y: 195, width: 1152, height: 112 });
    expect(geometry.list).toMatchObject({ x: 256, y: 325, width: 548 });
    expect(Math.abs(geometry.list.height - 252)).toBeLessThanOrEqual(1);
    expect(geometry.detail).toEqual({ x: 821, y: 325, width: 587, height: 687 });
    await page.mouse.move(220, 70);
    await page.screenshot({
      path: `../../.run/certificates/desktop-${appearance}.png`,
      fullPage: true,
      animations: 'disabled',
    });
    await detail.getByRole('button', { name: '지금 인증서 확인', exact: true }).click();
    await expect.poll(() => checks).toBe(1);
    await expect(detail.getByRole('button', { name: '지금 인증서 확인' })).toBeDisabled();
    await detail.getByRole('button', { name: '상세 닫기 ×' }).click();
    await expect(detail).toHaveCount(0);
    const project = page.getByRole('combobox', { name: '프로젝트 선택', exact: true });
    await project.click();
    await page.locator('.ant-select-item-option[title="다른 프로젝트"]:visible').click();
    await expect(table).toHaveCount(0);
    await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: '프로젝트 필터', exact: true })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: '프로젝트 선택', exact: true })).toHaveCount(1);
    await project.click();
    await page.locator('.ant-select-item-option[title="예시 프로젝트"]:visible').click();
    await expect(table.locator('tbody tr')).toHaveCount(3);
    await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
    await page.getByRole('combobox', { name: '상태 필터' }).click();
    await page.locator('.ant-select-item-option[title="경고"]:visible').click();
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: '필터 초기화', exact: true }).click();
    count = 25;
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(table.locator('tbody tr')).toHaveCount(20);
    await page
      .getByRole('navigation', { name: '인증서 페이지 이동' })
      .getByRole('button', { name: '2 페이지', exact: true })
      .click();
    await expect(table.locator('tbody tr')).toHaveCount(5);
    expect(
      requests.some(
        (url) => /certificates\?/.test(url) && url.includes('page=1') && url.includes('size=20'),
      ),
    ).toBe(true);
    for (const width of [1920, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/certificates?project=example&certificate=1');
      const panel = page.getByRole(width >= 1280 ? 'region' : 'dialog', {
        name: 'SSL 인증서 상세',
        exact: true,
      });
      await expect(panel).toBeVisible();
      if (width < 1280) {
        await page.waitForFunction(() => {
          const e = document.querySelector('.ant-drawer-content-wrapper');
          return (
            e &&
            getComputedStyle(e).transform === 'none' &&
            e.getBoundingClientRect().right <= innerWidth + 1
          );
        });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.mouse.move(220, 70);
      await page.screenshot({
        path: `../../.run/certificates/detail-${width}-${appearance}.png`,
        fullPage: true,
        animations: 'disabled',
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/settings/certificates?project=example');
    await page.getByRole('button', { name: '인증서 대상 등록', exact: true }).click();
    const modal = page.getByRole('dialog', { name: '인증서 대상 등록', exact: true });
    await expect(modal).toBeVisible();
    await page
      .getByRole('textbox', { name: '인증서 호스트', exact: true })
      .fill('gateway.example.com');
    await expect(page.getByRole('textbox', { name: 'SNI 호스트', exact: true })).toHaveValue('');
    const dimensions = await modal.boundingBox();
    expect(dimensions?.width).toBe(760);
    expect(dimensions?.height).toBe(442);
    expect(
      await page
        .locator('.certificate-form-dialog .ant-modal-container')
        .evaluate((node) => getComputedStyle(node).backgroundColor),
    ).toBe(appearance === 'dark' ? 'rgba(16, 24, 43, 0.86)' : 'rgba(255, 255, 255, 0.9)');
    expect(
      await page
        .locator('.certificate-form-dialog .ant-modal-container')
        .evaluate((node) => getComputedStyle(node).borderRadius),
    ).toBe('20px');
    const fields = await modal.locator('.ant-form-item').evaluateAll((items) =>
      items.map((item) => {
        const input = item.querySelector('input')!;
        const r =
          input.closest('.ant-select')?.getBoundingClientRect() ?? input.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          arrow: Boolean(item.querySelector('.ant-select-suffix')),
        };
      }),
    );
    expect(fields).toHaveLength(6);
    expect(fields.map((f) => f.h)).toEqual([32, 32, 32, 32, 32, 32]);
    expect(fields.map((f) => f.arrow)).toEqual([true, false, false, false, false, true]);
    expect(fields[0].x).toBe(fields[2].x);
    expect(fields[1].x).toBe(fields[3].x);
    const alignment = await modal.evaluate((root) => ({
      arrows: [...root.querySelectorAll('.ant-select')].map((node) => {
        const box = node.getBoundingClientRect();
        const arrow = node.querySelector('.ant-select-suffix')!.getBoundingClientRect();
        return {
          center: Math.abs(arrow.y + arrow.height / 2 - box.y - box.height / 2),
          right: box.right - arrow.right,
        };
      }),
      buttons: [...root.querySelectorAll('.ant-modal-footer button')].map((node) => {
        const box = node.getBoundingClientRect();
        const label = node.querySelector('span')!.getBoundingClientRect();
        return {
          x: Math.abs(label.x + label.width / 2 - box.x - box.width / 2),
          y: Math.abs(label.y + label.height / 2 - box.y - box.height / 2),
        };
      }),
    }));
    for (const arrow of alignment.arrows) {
      expect(arrow.center).toBeLessThanOrEqual(1);
      expect(Math.abs(arrow.right - 12)).toBeLessThanOrEqual(1);
    }
    for (const button of alignment.buttons) {
      expect(button.x).toBeLessThanOrEqual(1);
      expect(button.y).toBeLessThanOrEqual(1);
    }
    await page.mouse.move(220, 70);
    await page.screenshot({
      path: `../../.run/certificates/register-${appearance}.png`,
      animations: 'disabled',
    });
    await modal.getByRole('button', { name: '인증서 대상 등록 확인', exact: true }).click();
    await expect(modal).toHaveCount(0);
    expect(saves).toEqual([
      {
        method: 'POST',
        body: {
          projectId: 'example',
          hostname: 'gateway.example.com',
          port: 443,
          sniHostname: 'gateway.example.com',
          enabled: true,
          checkIntervalMinutes: 360,
        },
      },
    ]);
    await page.getByRole('button', { name: '인증서 1 수정', exact: true }).click();
    const edit = page.getByRole('dialog', { name: '인증서 대상 수정', exact: true });
    await page.getByRole('spinbutton', { name: '인증서 1 점검 간격', exact: true }).fill('120');
    await page.mouse.move(220, 70);
    await page.screenshot({
      path: `../../.run/certificates/edit-${appearance}.png`,
      animations: 'disabled',
    });
    await edit.getByRole('button', { name: '인증서 1 저장', exact: true }).click();
    await expect(edit).toHaveCount(0);
    expect(saves[1]).toMatchObject({
      method: 'PUT',
      body: { hostname: 'api.example.com', checkIntervalMinutes: 120 },
    });
    writeFileSync(
      `../../.run/certificates/geometry-${appearance}.json`,
      JSON.stringify({ geometry, fields, alignment, checks, saves: saves.length }, null, 2),
    );
    expect(errors).toEqual([]);
  });
}

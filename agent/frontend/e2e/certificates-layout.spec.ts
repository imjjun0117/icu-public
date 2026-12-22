import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

test.use({ actionTimeout: 10_000 });

test('단일 인증서는 목록 없이 점검 현황과 상세를 표시하고 헤더를 유지한다', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('monitoring.theme', 'light'));
  const certificate = {
    certificate_target_id: 4,
    project_id: 'example',
    hostname: 'api.example.com',
    port: 443,
    sni_hostname: 'api.example.com',
    enabled: true,
    check_interval_minutes: 60,
    subject: 'CN=api.example.com',
    issuer: 'CN=Example Issuing CA, O=Example, C=KR',
    serial_number: '1234567890abcdef1234567890abcdef',
    signature_algorithm: 'SHA256withRSA',
    checked_at: '2026-12-21T05:30:00Z',
    not_before: '2026-11-29T05:30:00Z',
    not_after: '2027-02-27T05:30:00Z',
    days_remaining: 68,
    warning_days: 45,
    critical_days: 14,
    hostname_valid: true,
    chain_valid: true,
    status: 'UP',
    message: null,
  };
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/instances')) {
      return route.fulfill({json:{items:[
        {instance_id:'prod', display_name:'운영 서버'},
        {instance_id:'dev', display_name:'개발 서버'},
      ], total:2}});
    }
    if (path.endsWith('/certificates') && new URL(route.request().url()).searchParams.get('instance') === 'dev') {
      return route.fulfill({json:{items:[], total:0, page:0, size:20}});
    }
    if (path.endsWith('/certificates/4/check')) {
      certificate.checked_at = '2026-12-21T05:31:00Z';
      return route.fulfill({ json: { status: 'ACCEPTED' } });
    }
    const json = path.endsWith('/session/me')
      ? { username: '운영자', role: 'ADMIN' }
      : path.endsWith('/settings/menus')
        ? []
        : path.endsWith('/projects')
          ? {
              items: [{ project_id: 'example', display_name: '예시 프로젝트', enabled: true }],
              total: 1,
            }
          : path.endsWith('/certificates')
            ? { items: [certificate], total: 1, size: 20, page: 0 }
            : { items: [], total: 0 };
    await route.fulfill({ json });
  });
  await page.setViewportSize({ width: 2000, height: 975 });
  await page.goto('/certificates?project=example');
  const instance = page.getByRole('combobox', { name: '인스턴스 선택' });
  await instance.click();
  await page.locator('.ant-select-item-option[title="개발 서버"]:visible').click();
  await expect(page.getByText('이 인스턴스에 표시할 인증서가 없습니다.')).toBeVisible();
  await expect(page.locator('.certificate-workspace, .certificate-filter-panel, .ant-empty')).toHaveCount(0);
  await expect(page.locator('.certificate-empty a')).toHaveAttribute('href', '/settings/certificates?project=example&instance=dev');
  await page.screenshot({ path: testInfo.outputPath('empty.png'), animations: 'disabled' });
  await instance.click();
  await page.locator('.ant-select-item-option[title="운영 서버"]:visible').click();
  await expect(page).toHaveURL(/instance=prod/);
  await expect(page.getByRole('tab', { name: '점검 현황' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText('경고 45일 전')).toBeVisible();
  await expect(page.getByText('위험 14일 전')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByLabel('상태 필터')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('overview.png'), animations: 'disabled' });
  await page.getByRole('button', { name: '상세 보기' }).click();
  await expect(page.getByText(certificate.serial_number)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('details.png'), animations: 'disabled' });
  await page.getByRole('button', { name: '다크 모드로 전환' }).click();
  await page.getByRole('tab', { name: '점검 현황' }).click();
  await expect(page.getByText('위험 14일 전')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('dark.png'), animations: 'disabled' });
  const active = page.getByRole('tabpanel');
  await expect(active).toHaveCSS('animation-duration', '0.15s');
  await page.getByRole('button', { name: '지금 인증서 확인' }).click();
  const state = page.locator('.cert-identity .ui-status-label');
  await expect(state).toHaveCSS('animation-name', 'certificate-result-enter');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('tab', { name: '인증서 상세' }).click();
  await expect(active).toHaveCSS('animation-name', 'none');
  await expect(state).toHaveCSS('animation-name', 'none');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 500 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(page.locator('.dashboard-top')).toBeInViewport({ ratio: 0.95 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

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
      } else if (url.pathname.endsWith('/instances')) {
        json = { items: [{ instance_id: 'prod', display_name: '운영 서버' }], total: 1 };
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
    expect(geometry.filter.height).toBeLessThanOrEqual(52);
    expect(geometry.list.x).toBe(geometry.filter.x);
    expect(geometry.list.y - geometry.filter.y - geometry.filter.height).toBe(12);
    expect(Math.abs(geometry.list.height - 252)).toBeLessThanOrEqual(1);
    expect(geometry.detail.y).toBe(geometry.list.y);
    expect(geometry.detail.x - geometry.list.x - geometry.list.width).toBeCloseTo(12);
    expect(geometry.detail.x + geometry.detail.width).toBeCloseTo(geometry.filter.x + geometry.filter.width);
    await page.mouse.move(220, 70);
    await page.screenshot({
      path: `../../.run/certificates/desktop-${appearance}.png`,
      fullPage: true,
      animations: 'disabled',
    });
    await detail.getByRole('button', { name: '지금 인증서 확인', exact: true }).click();
    await expect.poll(() => checks).toBe(1);
    await expect(detail.getByRole('button', { name: '지금 인증서 확인' })).toBeDisabled();
    await detail.getByRole('button', { name: '상세 닫기', exact: true }).click();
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
    count = 0;
    await page.getByRole('combobox', { name: '상태 필터' }).click();
    await page.locator('.ant-select-item-option[title="장애"]:visible').click();
    await expect(page.getByText('조건에 맞는 인증서가 없습니다.')).toBeVisible();
    await expect(page.locator('.certificate-workspace, .certificate-empty a')).toHaveCount(0);
    count = 25;
    await page.getByRole('button', { name: '필터 초기화', exact: true }).click();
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
    const form = page.getByRole('form', { name: '인증서 대상 등록', exact: true });
    await expect(page.locator('.ct-editor')).toHaveCount(1);
    await form.getByLabel('인증서 호스트', { exact: true }).fill('gateway.example.com');
    const sni = form.getByLabel('SNI 호스트', { exact: true });
    await expect(sni).toHaveValue('gateway.example.com');
    await expect(sni).toBeDisabled();
    const fields = await form.locator('.ct-pair').evaluateAll((items) =>
      items.map((row) => Array.from(row.children, (field) => {
        const { x, width } = field.getBoundingClientRect();
        return { x, width };
      })),
    );
    expect(fields).toHaveLength(2);
    expect(fields[0]).toEqual(fields[1]);
    await expect(form).toBeInViewport({ ratio: 1 });
    await page.mouse.move(220, 70);
    await page.screenshot({
      path: `../../.run/certificates/register-${appearance}.png`,
      animations: 'disabled',
    });
    await form.getByRole('button', { name: '인증서 대상 등록 확인', exact: true }).click();
    await expect(form).toHaveCount(0);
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
    await page.getByRole('button', { name: 'api.example.com 수정', exact: true }).click();
    const edit = page.getByRole('form', { name: '인증서 대상 설정', exact: true });
    await page.getByRole('spinbutton', { name: '인증서 1 점검 간격', exact: true }).fill('2');
    await page.mouse.move(220, 70);
    await page.screenshot({
      path: `../../.run/certificates/edit-${appearance}.png`,
      animations: 'disabled',
    });
    await edit.getByRole('button', { name: '인증서 1 저장', exact: true }).click();
    await expect(edit.getByText('저장했습니다.')).toBeVisible();
    expect(saves[1]).toMatchObject({
      method: 'PUT',
      body: { hostname: 'api.example.com', checkIntervalMinutes: 120 },
    });
    writeFileSync(
      `../../.run/certificates/geometry-${appearance}.json`,
      JSON.stringify({ geometry, fields, checks, saves: saves.length }, null, 2),
    );
    expect(errors).toEqual([]);
  });
}

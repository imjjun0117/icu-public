import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

for (const theme of ['light', 'dark']) {
  test(`실시간 로그 ${theme}: 시안 배치·검색·원문·관리 모달`, async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript((value) => localStorage.setItem('monitoring.theme', value), theme);
    let reads = 0;
    let readError = false;
    const writes: object[] = [];
    const text = Array.from({ length: 50 }, (_, i) => `${i} 14:32:18 ${i % 5 ? 'INFO' : 'ERROR'} [main] ${i % 5 ? 'Application started' : 'Timeout <script>literal</script>'}`).join('\n') + '\n    at example.Service.run(Service.java:20)\n';
    const sources = [
      { log_id: 1, name: '애플리케이션 로그', path: '/var/log/app/application.log', encoding: 'UTF-8', enabled: true, poll_interval_seconds: 5 },
      { log_id: 2, name: '접근 로그', path: '/var/log/app/access.log', encoding: 'UTF-8', enabled: true, poll_interval_seconds: 10 },
      { log_id: 3, name: '오류 로그', path: '/var/log/app/error.log', encoding: 'UTF-8', enabled: false, poll_interval_seconds: 10 },
    ];
    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      let json: object = { items: [], total: 0 };
      if (url.pathname.endsWith('/session/me')) {
        json = { username: '운영자', role: 'ADMIN' };
      } else if (url.pathname.endsWith('/projects')) {
        json = { items: [{ project_id: 'example', display_name: '예시 프로젝트', enabled: true }], total: 1 };
      } else if (url.pathname.endsWith('/instances')) {
        json = { items: [{ instance_id: 'prod', project_id: 'example', display_name: 'API 서버', enabled: true }], total: 1 };
      } else if (url.pathname.endsWith('/read')) {
        reads++;
        if (readError) {
          await route.fulfill({ json: { text: '', cursor: '', reset: false, limited: false, code: 'LOG_FILE_NOT_FOUND', retry_after_seconds: 60 } });
          return;
        }
        json = { text: reads === 1 ? text : '14:32:23 WARN New line\n', cursor: String(reads), reset: false, limited: false, code: null, retry_after_seconds: 5 };
      } else if (url.pathname.includes('/logs') && route.request().method() !== 'GET') {
        writes.push(route.request().postDataJSON());
        json = {};
      } else if (url.pathname.endsWith('/logs')) {
        json = sources;
      }
      await route.fulfill({ json });
    });
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.goto('/logs?project=example&instance=prod');
    const start = page.getByRole('button', { name: '조회 시작', exact: true });
    await expect(start).toBeEnabled();
    expect(reads).toBe(0);
    await page.evaluate(() => document.fonts.ready);
    const metrics = await page.evaluate(() => {
      const box = (selector: string) => {
        const r = document.querySelector(selector)!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      return { scope: box('.live-log-scope'), viewer: box('.live-log-viewer'), header: box('.live-log-viewer-header'), tools: box('.live-log-viewer-tools') };
    });
    mkdirSync('../../.run/logs-implementation', { recursive: true });
    writeFileSync(`../../.run/logs-implementation/metrics-${theme}.json`, JSON.stringify(metrics, null, 2));
    expect(metrics.scope).toEqual({ x: 256, y: 195, width: 1152, height: 94 });
    expect(metrics.viewer).toEqual({ x: 256, y: 305, width: 1152, height: 697 });
    expect(metrics.header.height).toBe(72);
    expect(metrics.tools.height).toBe(56);
    await page.screenshot({ path: `../../.run/logs-implementation/waiting-${theme}.png`, fullPage: true });
    await start.click();
    const output = page.getByLabel('로그 원문');
    await expect(output).toContainText('<script>literal</script>');
    expect(await output.locator('script').count()).toBe(0);
    const lineHeight = await output.locator('.live-log-line').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(lineHeight).toBe(24);
    await page.getByRole('textbox', { name: '로그 내용 검색' }).fill('Timeout');
    await expect(output.locator('mark')).toHaveText('Timeout');
    await expect(page.locator('.live-log-match-count')).toHaveText('1 / 10');
    await page.getByRole('textbox', { name: '로그 내용 검색' }).press('Enter');
    await expect(page.locator('.live-log-match-count')).toHaveText('2 / 10');
    await page.getByRole('button', { name: '전체 복사', exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
    await expect(page.getByRole('button', { name: /새 로그 \d+개/ })).toBeVisible({ timeout: 10000 });
    const overlap = await page.evaluate(() => {
      const a = document.querySelector('.live-log-output')!.getBoundingClientRect();
      const b = document.querySelector('.live-log-unread')!.getBoundingClientRect();
      return a.bottom - b.top;
    });
    expect(overlap).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `../../.run/logs-implementation/review-${theme}.png`, fullPage: true });
    await page.getByRole('button', { name: '일시 정지', exact: true }).click();
    await page.getByRole('button', { name: /새 로그 \d+개/ }).click();
    await expect(page.getByRole('button', { name: /새 로그 \d+개/ })).toHaveCount(0);
    readError = true;
    await page.getByRole('button', { name: '조회 재개', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('마지막으로 수신한 내용을 유지합니다.');
    await expect(output).toContainText('<script>literal</script>');
    await expect(page.getByRole('button', { name: '다시 조회', exact: true })).toBeEnabled();
    await page.screenshot({ path: `../../.run/logs-implementation/error-${theme}.png`, fullPage: true });
    await page.getByRole('button', { name: '로그 관리', exact: true }).click();
    const manager = page.getByRole('dialog', { name: '로그 관리', exact: true });
    await expect(manager).toBeVisible();
    const tableTheme = await manager.locator('th').first().evaluate((el) => ({ background: getComputedStyle(el).backgroundColor, border: getComputedStyle(el.closest('.ant-modal')!).getPropertyValue('--ui-border') }));
    expect(tableTheme.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(tableTheme.border.trim()).not.toBe('');
    await expect(manager.getByRole('button', { name: '오류 로그 선택' })).toBeDisabled();
    await page.screenshot({ path: `../../.run/logs-implementation/manager-${theme}.png`, fullPage: true });
    await manager.getByRole('button', { name: '로그 파일 등록' }).click();
    const registration = page.getByRole('dialog', { name: '로그 파일 등록', exact: true });
    await expect(registration.getByRole('spinbutton', { name: '조회 주기(초)' })).toHaveValue('10');
    await expect(registration.getByRole('button', { name: '등록', exact: true })).toBeDisabled();
    await registration.getByRole('textbox', { name: '로그 이름' }).fill('신규 로그');
    await registration.getByRole('textbox', { name: '파일 경로' }).fill('/var/log/app/new.log');
    await registration.getByRole('spinbutton', { name: '조회 주기(초)' }).fill('1');
    await expect(registration.getByRole('button', { name: '등록', exact: true })).toBeDisabled();
    await registration.getByRole('spinbutton', { name: '조회 주기(초)' }).fill('10');
    await page.screenshot({ path: `../../.run/logs-implementation/register-${theme}.png`, fullPage: true });
    const modalGeometry = await registration.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return { width: box.width, height: box.height };
    });
    expect(modalGeometry).toEqual({ width: 760, height: 442 });
    await registration.getByRole('button', { name: '등록', exact: true }).click();
    await expect(manager).toBeVisible();
    expect(writes[0]).toEqual({ name: '신규 로그', path: '/var/log/app/new.log', encoding: 'UTF-8', enabled: false, pollIntervalSeconds: 10 });
    await manager.getByRole('button', { name: '접근 로그 설정' }).click();
    await expect(page.getByRole('dialog', { name: '로그 설정 · 접근 로그' }).getByRole('textbox', { name: '파일 경로' })).toHaveValue('/var/log/app/access.log');
    await page.getByRole('button', { name: '취소', exact: true }).click();
    await manager.getByRole('button', { name: '접근 로그 선택' }).click();
    await expect(page.locator('.live-log-file h2')).toHaveText('접근 로그');
    await expect(page.getByRole('button', { name: '조회 시작', exact: true })).toBeEnabled();
    for (const width of [1920, 1024, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      if (width < 768) {
        await page.goto('/logs?project=example&instance=prod');
        await expect(page.getByRole('menu', { name: '주 메뉴', exact: true })).toBeHidden();
      }
      await expect(page.locator('.live-log-viewer')).toBeVisible();
      await expect(page.getByRole('button', { name: '로그 관리', exact: true })).toBeEnabled();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `../../.run/logs-implementation/source-${width}-${theme}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}

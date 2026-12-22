// 고정 API 응답으로 시안의 배치와 필터·페이지 이동·실패 시 데이터 보존 검증
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const captured = resolve(process.cwd(), '../../.run/incidents-rebuild');
const now = Date.parse('2026-11-07T05:32:00Z');
const states = ['OPEN', 'IN_PROGRESS', 'ACKNOWLEDGED', 'OPEN', 'OPEN'];
const kinds = ['CHECK', 'METRIC', 'CERTIFICATE', 'COLLECTION', 'METRIC'];
const names = [
  '결제 API 응답 시간 초과',
  'JVM Heap 임계치 초과',
  '인증서 만료 예정',
  'Collector 수집 지연',
  'DB 연결 풀 대기 증가',
];
const items = states.map((state, index) => {
  const observation = {
    project_id: 'example',
    instance_id: 'api-01',
    kind: kinds[index],
    status: 'DOWN',
    metric_key: index === 1 ? 'JVM_HEAP' : null,
    check_category: 'API',
    subject_id: `subject-${index}`,
    subject_name: names[index],
    value: index === 1 ? 0.82 : null,
    warning_value: 0.8,
    critical_value: 0.9,
    result_code: 'HTTP_STATUS_MISMATCH',
    observed_at: new Date(now).toISOString(),
  };
  return {
    incident_id: index + 1,
    project_id: 'example',
    project_name: '예시 · 커머스 서비스',
    instance_id: 'api-01',
    instance_name: 'API 서버 01',
    kind: kinds[index],
    metric_key: observation.metric_key,
    subject_id: observation.subject_id,
    subject_name: names[index],
    severity: 'DOWN',
    state,
    opened_at: new Date(now - (index + 3) * 60_000).toISOString(),
    last_detected_at: new Date(now).toISOString(),
    closed_at: null,
    assignee: index === 0 || index === 3 ? null : '운영 담당',
    version: 0,
    first_observation: observation,
    latest_observation: observation,
  };
});

test.use({ timezoneId: 'Asia/Seoul' });
for (const appearance of ['light', 'dark'] as const) {
  test(`장애 관리대장 ${appearance}: Figma 좌표·정렬과 상태별 조회 유지`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.clock.install({ time: now });
    await page.addInitScript(
      (value) => localStorage.setItem('monitoring.theme', value),
      appearance,
    );
    await page
      .context()
      .addCookies([{ name: 'XSRF-TOKEN', value: 'layout-test', url: 'http://127.0.0.1:5173' }]);
    let fail = false;
    let empty = false;
    let long = false;
    let total = 5;
    await page.route('**/api/v1/**', (route) => {
      const url = new URL(route.request().url());
      let json: object = { items: [] };
      if (url.pathname.endsWith('/session/me')) {
        json = { username: '운영자', role: 'ADMIN' };
      } else if (url.pathname.endsWith('/projects')) {
        json = { items: [{ project_id: 'example', display_name: '예시 · 커머스 서비스' }] };
      } else if (url.pathname.endsWith('/incidents')) {
        if (fail) {
          return route.fulfill({ status: 503, json: { message: '수집 서버 일시 오류' } });
        }
        const state = url.searchParams.get('state');
        const rows = empty
          ? []
          : items.filter((item) => !state || state === 'ACTIVE' || item.state === state);
        json = {
          items: long
            ? rows.map((item) => ({
                ...item,
                subject_name: item.subject_name.repeat(12),
                assignee: '긴 담당자 이름 '.repeat(10),
              }))
            : rows,
          total: state === 'ACTIVE' ? total : rows.length,
          size: 50,
          page: Number(url.searchParams.get('page') ?? 0),
        };
      }
      return route.fulfill({ json });
    });
    mkdirSync(captured, { recursive: true });
    for (const width of [1440, 1920, 2560, 1024, 390]) {
      await page.setViewportSize({ width, height: 1024 });
      await page.goto('/incidents?project=example');
      await expect(page.getByRole('region', { name: '장애 처리 현황' })).toBeVisible({
        timeout: 15_000,
      });
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(page.getByRole('heading', { name: '장애 관리대장', level: 1 })).toHaveCount(1);
      const geometry = await page.evaluate(() => {
        const box = (selector: string) => {
          const rect = document.querySelector(selector)!.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        };
        return {
          heading: box('.incident-ledger-heading'),
          summary: box('.incident-ledger-summary'),
          toolbar: box('.incident-ledger-toolbar'),
          list: box('.incident-ledger-list'),
        };
      });
      if (width >= 1440) {
        expect(geometry.heading.x).toBe(256);
        expect(geometry.heading.y).toBe(95);
        expect(geometry.summary).toMatchObject({ x: 256, y: 179, width: width - 288, height: 102 });
        expect(geometry.toolbar).toMatchObject({ x: 256, y: 297, height: 64 });
        expect(geometry.list).toMatchObject({ x: 256, y: 377 });
        expect(geometry.list.height).toBe(583);
        await expect(page.locator('tbody tr')).toHaveCount(5);
        const heights = await page
          .locator('tbody tr')
          .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
        expect(heights).toEqual([96, 96, 96, 96, 96]);
      } else if (width === 390) {
        expect(geometry.heading).toMatchObject({ x: 16, y: 88 });
        expect(geometry.summary).toMatchObject({ x: 16, y: 168, width: 358, height: 90 });
        expect(geometry.toolbar).toMatchObject({ x: 16, y: 274, width: 358, height: 90 });
        expect((await page.locator('.incident-state-filters').boundingBox())!.width).toBe(358);
        expect(geometry.list.y).toBe(380);
        const filterStyles = await page
          .locator('.incident-state-filter[aria-pressed="true"]')
          .evaluate((element) => {
            const style = getComputedStyle(element);
            return { color: style.color, background: style.backgroundColor };
          });
        expect(filterStyles.color).toBe(
          appearance === 'light' ? 'rgb(91, 33, 182)' : 'rgb(221, 209, 255)',
        );
        expect(filterStyles.background).toBe(
          appearance === 'light' ? 'rgba(124, 58, 237, 0.1)' : 'rgba(149, 117, 245, 0.14)',
        );
        await expect(page.locator('.incident-ledger-toolbar')).toHaveCSS('box-shadow', 'none');
        await expect(page.locator('.incident-ledger-list')).toHaveCSS(
          'background-color',
          'rgba(0, 0, 0, 0)',
        );
        await expect(page.locator('.incident-ledger-card')).toHaveCount(5);
        await expect(page.getByRole('table')).toHaveCount(0);
      }
      const offsets = await page
        .locator('.incident-state-filter, .incident-ledger-refresh')
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const box = button.getBoundingClientRect();
            const label = button.querySelector('span:last-child')!.getBoundingClientRect();
            return {
              x: Math.abs(label.x + label.width / 2 - box.x - box.width / 2),
              y: Math.abs(label.y + label.height / 2 - box.y - box.height / 2),
            };
          }),
        );
      for (const offset of offsets.slice(0, -1)) {
        expect(offset.x).toBeLessThanOrEqual(1);
        expect(offset.y).toBeLessThanOrEqual(1);
      }
      const buttonGaps = await page
        .locator('.incident-state-filter')
        .evaluateAll((buttons) =>
          buttons
            .slice(1)
            .map(
              (button, index) =>
                button.getBoundingClientRect().left - buttons[index].getBoundingClientRect().right,
            ),
        );
      expect(buttonGaps.every((gap) => gap >= (width === 390 ? 4 : 8))).toBe(true);
      expect(offsets.at(-1)!.y).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: `${captured}/list-${width}-${appearance}.png`,
        fullPage: true,
      });
      const filters = page.getByRole('group', { name: '장애 상태 필터' });
      await filters.getByRole('button', { name: '조치 중', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/state=IN_PROGRESS/);
      await expect(filters.getByRole('button', { name: '조치 중', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.locator(width === 390 ? '.incident-ledger-card' : 'tbody tr')).toHaveCount(
        1,
      );
      if (width === 1440 || width === 390) {
        await page.screenshot({
          path: `${captured}/in-progress-${width}-${appearance}.png`,
          fullPage: true,
        });
      }
      await expect(page.locator('.incident-list-title')).toHaveAttribute(
        'href',
        '/incidents/2?project=example',
      );
    }
    await page.setViewportSize({ width: 1440, height: 1024 });
    await page.goto('/incidents?project=example&state=ACTIVE&page=1');
    total = 101;
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(page.locator('.incident-ledger-footer')).toContainText('전체 101건');
    await page.getByTitle('다음 페이지').click();
    await expect(page).toHaveURL(/page=2/);
    await page
      .getByRole('group', { name: '장애 상태 필터' })
      .getByRole('button', { name: '확인됨', exact: true })
      .click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(page.locator('tbody tr')).toHaveCount(1);
    long = true;
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(page.locator('.incident-list-title')).toContainText(names[2].repeat(12));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
    fail = true;
    await page.getByRole('button', { name: '새로고침', exact: true }).click();
    await expect(page.getByText('갱신에 실패해 이전 데이터를 표시합니다.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('tbody tr')).toHaveCount(1);
    fail = false;
    empty = true;
    await page.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(page.locator('.monitor-query-empty strong')).toBeVisible();
  });
}

test('장애 상세: 카드 간격·메모 입력 정렬과 동작 줄이기 설정 유지', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('monitoring.theme', 'light'));
  await page
    .context()
    .addCookies([{ name: 'XSRF-TOKEN', value: 'layout-test', url: 'http://127.0.0.1:5173' }]);
  mkdirSync(captured, { recursive: true });
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: object = { items: [] };
    if (path.endsWith('/session/me')) {
      json = { username: '운영자', role: 'ADMIN' };
    } else if (path.endsWith('/projects')) {
      json = { items: [{ project_id: 'example', display_name: '예시 프로젝트' }] };
    } else if (path.endsWith('/incidents/1')) {
      json = { incident: items[0], events: [], assignees: ['운영자'] };
    } else if (path.endsWith('/evidence')) {
      json = {
        from: new Date(now - 900_000).toISOString(),
        to: new Date(now).toISOString(),
        resources: [],
        checks: [],
        logs: [],
        changes: [],
        logs_allowed: false,
        changes_allowed: false,
      };
    }
    return route.fulfill({ json });
  });

  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1024 });
    await page.goto('/incidents/1?project=example');
    const side = page.getByRole('complementary', { name: '담당자와 조치 기록' });
    await expect(side.getByRole('button', { name: '메모 등록' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const panels = await side.locator(':scope > *').evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        return { x: box.x, y: box.y, right: box.right, bottom: box.bottom };
      }),
    );
    expect(width === 1024 ? panels[1].x - panels[0].right : panels[1].y - panels[0].bottom).toBe(
      16,
    );
    const note = (await page.getByRole('textbox', { name: '조치 메모' }).boundingBox())!;
    const save = (await side.getByRole('button', { name: '메모 등록' }).boundingBox())!;
    expect(save.y).toBe(note.y);
    expect(save.x - note.x - note.width).toBe(8);
    expect(save.height).toBe(44);
    expect(note.height).toBe(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({
      path: `${captured}/detail-${width}-light.png`,
      fullPage: true,
      animations: 'disabled',
    });
  }

  const action = page.getByRole('button', { name: '담당자 저장' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(action).toHaveCSS('transition-duration', '0.12s, 0.12s, 0.12s, 0.12s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(action).toHaveCSS('transition-duration', '0s');
  await expect(page.locator('.ant-pro-page-container-children-container > div').last()).toHaveCSS(
    'animation-name',
    'none',
  );
});

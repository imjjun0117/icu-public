import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const runDirectory = resolve(process.cwd(), '../../.run/e2e');
const screenshotDirectory = resolve(process.cwd(), '../../.run/figma-mcp-phase3');
mkdirSync(screenshotDirectory, { recursive: true, mode: 0o700 });

// 격리된 E2E compose 데이터베이스에만 기록하고 테스트별 고유 키로 제거
function sql(command: string): string {
  const control = JSON.parse(readFileSync(resolve(runDirectory, 'control.json'), 'utf8')) as {
    composeProject: string;
  };
  if (!/^hermes-monitor-e2e-[1-9]\d*$/.test(control.composeProject)) {
    throw new Error('Invalid isolated E2E compose project');
  }
  const result = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      control.composeProject,
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'hermes',
      '-d',
      'hermes_monitor',
      '-v',
      'ON_ERROR_STOP=1',
      '-qAt',
      '-c',
      `set lock_timeout = '5s'; ${command}`,
    ],
    { encoding: 'utf8', timeout: 10_000 },
  );
  expect(
    result.status,
    `isolated E2E SQL failed: status=${result.status} signal=${result.signal} error=${result.error?.message ?? 'none'} stdoutBytes=${result.stdout.length} stderr=${result.stderr}`,
  ).toBe(0);
  return result.stdout.trim();
}

function sqlIntegers(command: string): number[] {
  return sql(command)
    .split('\n')
    .map((row) => {
      if (!/^\d+$/.test(row)) {
        throw new Error('Invalid isolated E2E SQL integer result');
      }
      const value = Number(row);
      if (!Number.isSafeInteger(value)) {
        throw new Error('Isolated E2E SQL integer exceeds safe range');
      }
      return value;
    });
}

async function login(page: Page) {
  const credentials = JSON.parse(
    readFileSync(resolve(runDirectory, 'credentials.json'), 'utf8'),
  ) as {
    username: string;
    password: string;
  };
  await page.goto('/login');
  await page.getByRole('textbox', { name: '아이디' }).fill(credentials.username);
  await page.locator('input[name="password"]').fill(credentials.password);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('heading', { name: '종합 현황' })).toBeVisible();
}

async function captureResponsive(
  page: Page,
  screen: string,
  ready: string,
  fixture?: string,
  incidentId?: number,
) {
  for (const appearance of ['light', 'dark'] as const) {
    await page.evaluate((theme) => localStorage.setItem('monitoring.theme', theme), appearance);
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
      if ((screen === 'xlog-list' || screen === 'instance-xlog') && fixture) {
        const filteredResponse = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return url.pathname === '/api/v1/xlog' && url.searchParams.get('path') === fixture;
        });
        await page.getByRole('textbox', { name: '요청 경로 검색' }).fill(fixture);
        expect((await filteredResponse).ok()).toBe(true);
      }
      await expect(page.locator(ready)).toBeVisible();
      if (screen === 'incident-detail') {
        await expect(page.getByLabel('장애 처리')).toBeVisible();
        await expect(page.getByLabel('장애 조사', { exact: true })).toBeVisible();
        await expect(page.getByLabel('장애 조사 자료')).toBeVisible();
      }
      if (screen === 'xlog-list' || screen === 'instance-xlog') {
        await expect(page.getByRole('img', { name: 'XLog 요청 응답시간 분포 차트' })).toBeVisible();
        await expect
          .poll(async () =>
            page.locator('.xlog-scatter').evaluate(async (element) => {
              const resource = performance
                .getEntriesByType('resource')
                .map((entry) => entry.name)
                .find((name) => /\/echarts-[^/]+\.js/.test(name));
              if (!resource) {
                return 0;
              }
              const echarts = (await import(/* @vite-ignore */ resource)) as typeof import('echarts');
              return echarts
                .init(element as HTMLDivElement)
                .getOption()
                .series!.reduce(
                  (count, series) => count + ((series as { data?: unknown[] }).data?.length ?? 0),
                  0,
                );
            }),
          )
          .toBeGreaterThan(0);
      }
      if (incidentId) {
        await expect(page.locator(`a[href="/incidents/${incidentId}?project=sample-b"]`)).toBeVisible();
      } else if (screen === 'dashboard' && fixture) {
        await expect(
          page.locator('.issue-panel').getByRole('link', {
            name: new RegExp(fixture),
          }),
        ).toBeVisible();
      } else if (fixture) {
        await expect(page.getByRole('row').filter({ hasText: fixture }).first()).toBeVisible();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({
        path: resolve(screenshotDirectory, `${screen}-${appearance}-${width}.png`),
        fullPage: true,
      });
      const violations = (await new AxeBuilder({ page }).analyze()).violations;
      // Ant Design의 모바일 tabs overflow 버튼은 tablist의 허용 자식이 아님. 별도 제품 수정 필요.
      expect(
        violations.filter(
          (violation) =>
            violation.id !== 'aria-required-children' ||
            !violation.nodes.every((node) => node.target.includes('.ant-tabs-nav')),
        ),
      ).toEqual([]);
    }
  }
}

test('incident list filter opens detail, saves assignee, and starts work over Spring API', async ({
  page,
}) => {
  // 실제 수집 주기·장애 생성 대기와 반응형 캡처/Axe 검증을 한 흐름에서 완료
  test.setTimeout(240_000);
  const fixture = '시스템 CPU';
  const baselineRows = sqlIntegers('select coalesce(max(incident_id), 0) from incidents;');
  expect(baselineRows).toHaveLength(1);
  const baselineIncidentId = baselineRows[0];
  let incidentId = 0;
  let thresholdCreated = false;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);
    await page.goto('/settings/thresholds?project=sample-b');
    await page.getByRole('combobox', { name: '인스턴스', exact: true }).click();
    await page
      .locator('.ant-select-dropdown:visible')
      .getByText('샘플 B 1', { exact: true })
      .click();
    await page.getByRole('button', { name: '규칙 등록', exact: true }).click();
    const thresholdDialog = page.getByRole('dialog', { name: '장애 규칙 등록' });
    await thresholdDialog.getByRole('combobox', { name: '항목', exact: true }).click();
    await page
      .locator('.ant-select-dropdown:visible')
      .getByText('CPU 사용률', { exact: true })
      .click();
    await thresholdDialog.getByLabel('경고 기준', { exact: true }).fill('5');
    await thresholdDialog.getByLabel('위험 기준', { exact: true }).fill('10');
    const createdThreshold = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          '/api/v1/projects/sample-b/instances/local-01/thresholds' &&
        response.request().method() === 'PUT',
    );
    await thresholdDialog.getByRole('button', { name: '등록', exact: true }).click();
    expect((await createdThreshold).ok()).toBe(true);
    thresholdCreated = true;
    await expect(thresholdDialog).toBeHidden();
    await page.goto('/incidents?project=sample-b&state=RECOVERED');
    await expect(
      page.getByRole('group', { name: '장애 상태 필터' }).getByRole('button', { name: '복구' }),
    ).toHaveAttribute('aria-pressed', 'true');
    const filtered = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/v1/incidents' && url.searchParams.get('state') === 'OPEN';
    });
    const openFilter = page
      .getByRole('group', { name: '장애 상태 필터' })
      .getByRole('button', { name: '미확인' });
    await openFilter.focus();
    await expect(openFilter).toBeFocused();
    await page.keyboard.press('Enter');
    expect((await filtered).ok()).toBe(true);
    // 기존 장애는 조치·삭제하지 않고 새로 생성된 대상·항목만 선택
    const newlyCreatedIncidentId = () => {
      const rows = sqlIntegers(`
        select coalesce(max(incident_id), 0)
        from incidents
        where
            incident_id > ${baselineIncidentId}
            and project_id = 'sample-b'
            and instance_id = 'local-01'
            and kind = 'METRIC'
            and metric_key = 'SYSTEM_CPU'
            and state = 'OPEN'
            and assignee is null;
      `);
      expect(rows).toHaveLength(1);
      return rows[0];
    };
    await expect
      .poll(newlyCreatedIncidentId, { timeout: 20_000 })
      .toBeGreaterThan(baselineIncidentId);
    const candidateId = newlyCreatedIncidentId();
    expect(candidateId).toBeGreaterThan(baselineIncidentId);
    const row = page.getByRole('row').filter({
      has: page.locator(`a[href="/incidents/${candidateId}?project=sample-b"]`),
    });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText(fixture);
    await expect(row).toContainText('샘플 B 1');
    await expect(row).toContainText('미지정');
    const incidentLink = row.getByRole('link', { name: /시스템 CPU/ });
    expect(await incidentLink.getAttribute('href')).toBe(
      `/incidents/${candidateId}?project=sample-b`,
    );
    incidentId = candidateId;
    await incidentLink.click();
    await expect(page).toHaveURL(new RegExp(`/incidents/${incidentId}\\?project=sample-b`));
    await expect(page.getByRole('heading', { level: 1, name: /시스템 CPU/ })).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    const actions = page.getByLabel('장애 처리');
    const saveAssignee = actions.getByRole('button', { name: '담당자 저장' });
    const selectBox = await actions.locator('.incident-assignee-row .ant-select').boundingBox();
    await expect(saveAssignee).toBeEnabled();
    const saveBox = await saveAssignee.boundingBox();
    expect(selectBox).not.toBeNull();
    expect(saveBox).not.toBeNull();
    expect(
      Math.abs(selectBox!.y + selectBox!.height - saveBox!.y - saveBox!.height),
    ).toBeLessThanOrEqual(4);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const card = (await actions.boundingBox())!;
      const assigneeLabel = (await actions
        .locator('label[for="incident-assignee"]')
        .boundingBox())!;
      const assigneeControl = (await actions
        .locator('.incident-assignee-row .ant-select')
        .boundingBox())!;
      const noteLabel = (await actions.locator('label[for="incident-note"]').boundingBox())!;
      const noteControl = (await actions.locator('#incident-note').boundingBox())!;
      const save = (await saveAssignee.boundingBox())!;
      expect(assigneeLabel.y + assigneeLabel.height).toBeLessThanOrEqual(assigneeControl.y);
      expect(noteLabel.y + noteLabel.height).toBeLessThanOrEqual(noteControl.y);
      expect(noteControl.width).toBeGreaterThanOrEqual(card.width - 64);
      expect(save.x).toBeGreaterThanOrEqual(assigneeControl.x + assigneeControl.width);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const assignee = await test.step('select an available incident assignee', async () => {
      await actions.getByRole('combobox', { name: '담당자' }).click();
      const assignees = page.locator(
        '.ant-select-dropdown:visible .ant-select-item-option:not(.ant-select-item-option-disabled)',
      );
      await expect(assignees.last()).toBeVisible();
      const selected = (await assignees.last().innerText()).trim();
      expect(selected).not.toBe('미지정');
      await assignees.last().click();
      return selected;
    });
    const assigned = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/incidents/${incidentId}/actions` &&
        response.request().method() === 'POST',
    );
    await actions.getByRole('button', { name: '담당자 저장' }).click();
    expect((await assigned).ok()).toBe(true);
    await expect(
      page.getByRole('status').filter({ hasText: '조치 기록을 저장했습니다.' }),
    ).toBeVisible();
    await expect(page.getByLabel('장애 요약')).toContainText(assignee);
    const started = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/incidents/${incidentId}/actions` &&
        response.request().method() === 'POST',
    );
    await actions.getByRole('button', { name: '조치 시작' }).click();
    expect((await started).ok()).toBe(true);
    await expect(page.getByLabel('장애 요약')).toContainText('조치 중');
    await page.goto('/?project=sample-b&instance=local-01');
    const queue = page.locator('.issue-panel');
    await expect(queue.getByRole('link', { name: /시스템 CPU/ })).toBeVisible();
    await captureResponsive(page, 'dashboard', '.issue-panel', fixture);
    await page.goto(`/incidents/${incidentId}?project=sample-b`);
    await page.reload();
    await expect(page.getByLabel('장애 요약')).toContainText(assignee);
    await expect(page.getByLabel('장애 요약')).toContainText('조치 중');
    await expect(actions.getByRole('button', { name: '조치 중', exact: true })).toBeDisabled();
    await captureResponsive(page, 'incident-detail', '[aria-label="장애 요약"]');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/incidents?project=sample-b&state=IN_PROGRESS');
    await expect(
      page.getByRole('row').filter({
        has: page.locator(`a[href="/incidents/${incidentId}?project=sample-b"]`),
      }),
    ).toContainText(assignee);
    await captureResponsive(
      page,
      'incident-list',
      '[aria-label="장애 목록"]',
      fixture,
      incidentId,
    );
  } finally {
    try {
      if (thresholdCreated && !page.isClosed()) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/settings/thresholds?project=sample-b');
        await page.getByRole('combobox', { name: '인스턴스', exact: true }).click();
        await page
          .locator('.ant-select-dropdown:visible')
          .getByText('샘플 B 1', { exact: true })
          .click();
        await page.getByRole('row').filter({ has: page.getByText('CPU 사용률', { exact: true }) }).getByRole('button', { name: '삭제', exact: true }).click();
        const removal = page.getByRole('dialog', { name: '규칙을 삭제할까요?' });
        await removal.getByRole('button', { name: '삭제', exact: true }).click();
        await expect(removal).toBeHidden();
      }
    } finally {
      if (incidentId > 0) {
        sql(`
        delete from incidents
        where
            incident_id = ${incidentId}
            and incident_id > ${baselineIncidentId}
            and project_id = 'sample-b'
            and instance_id = 'local-01'
            and kind = 'METRIC'
            and metric_key = 'SYSTEM_CPU';
      `);
      }
    }
  }
});

test('XLog scatter click selects a real request and mouse drag zooms time', async ({ page }) => {
  test.setTimeout(240_000);
  const fixture = `qa-xlog-${randomUUID()}`;
  try {
    const inserted = sqlIntegers(`
    with points as (
      select n, (extract(epoch from now()) * 1000)::bigint - (60 - n * 8) * 60000 as started_at
      from generate_series(1, 6) as n
    )
    insert into collector_events(project_id, instance_id, kind, payload)
    select 'sample-b', 'local-02', 'XLOG', jsonb_build_object(
      'started_at', started_at, 'duration_ms', 100 + n * 120,
      'method', 'GET', 'path', '/${fixture}/' || n, 'status', case when n = 4 then 503 else 200 end)
    from points
    returning id;
  `).length;
    expect(inserted).toBe(6);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page);
    const response = page.waitForResponse((received) => {
      const url = new URL(received.url());
      return url.pathname === '/api/v1/xlog' && url.searchParams.get('path') === fixture;
    });
    await page.goto('/xlog?project=sample-b&instance=local-02&minutes=60');
    await page.getByRole('textbox', { name: '요청 경로 검색' }).fill(fixture);
    const data = await response;
    expect(data.ok()).toBe(true);
    const body = (await data.json()) as { items: Array<{ payload: { path: string } }> };
    expect(body.items).toHaveLength(6);
    await expect(page.getByRole('img', { name: 'XLog 요청 응답시간 분포 차트' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'XLog 요청 목록' }).getByRole('row')).toHaveCount(
      7,
    );
    const chart = page.locator('.xlog-scatter');
    const chartBox = (await chart.boundingBox())!;
    const point = await chart.evaluate(async (element, path) => {
      const resource = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .find((name) => /\/echarts-[^/]+\.js/.test(name));
      if (!resource) throw new Error('ECharts browser bundle not loaded');
      const echarts = (await import(/* @vite-ignore */ resource)) as typeof import('echarts');
      const instance = echarts.init(element as HTMLDivElement);
      const item = instance
        .getOption()
        .series!.flatMap(
          (series) =>
            (series as { data: Array<{ value: number[]; item: { payload: { path: string } } }> })
              .data,
        )
        .find((candidate) => candidate.item.payload.path === `${path}/4`);
      if (!item) throw new Error('Seeded scatter point missing');
      return instance.convertToPixel({ seriesIndex: 1 }, item.value) as number[];
    }, `/${fixture}`);
    await page.mouse.click(chartBox.x + point[0], chartBox.y + point[1]);
    const modal = page.getByRole('dialog', { name: '요청 정보' });
    await expect(modal).toContainText(`/${fixture}/4`);
    await modal.getByRole('button', { name: '닫기' }).last().click();
    const before = await chart.evaluate(async (element) => {
      const resource = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .find((name) => /\/echarts-[^/]+\.js/.test(name))!;
      const echarts = (await import(/* @vite-ignore */ resource)) as typeof import('echarts');
      return Number(
        (echarts.init(element as HTMLDivElement).getOption().dataZoom![1] as { start: number })
          .start,
      );
    });
    await chart.screenshot({ path: resolve(screenshotDirectory, 'xlog-scatter-before-zoom.png') });
    // 슬라이더 왼쪽 핸들(차트 grid 좌측 62px + 손잡이 4px)을 실제 마우스로 드래그
    await page.mouse.move(chartBox.x + 66, chartBox.y + chartBox.height - 14);
    await page.mouse.down();
    await page.mouse.move(chartBox.x + chartBox.width * 0.32, chartBox.y + chartBox.height - 14, {
      steps: 12,
    });
    await page.mouse.up();
    await expect
      .poll(async () =>
        chart.evaluate(async (element) => {
          const resource = performance
            .getEntriesByType('resource')
            .map((entry) => entry.name)
            .find((name) => /\/echarts-[^/]+\.js/.test(name))!;
          const echarts = (await import(/* @vite-ignore */ resource)) as typeof import('echarts');
          return Number(
            (echarts.init(element as HTMLDivElement).getOption().dataZoom![1] as { start: number })
              .start,
          );
        }),
      )
      .toBeGreaterThan(before);
    const visibleWindow = () =>
      chart.evaluate(async (element) => {
        const resource = performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .find((name) => /\/echarts-[^/]+\.js/.test(name))!;
        const echarts = (await import(/* @vite-ignore */ resource)) as typeof import('echarts');
        const option = echarts.init(element as HTMLDivElement).getOption() as {
          xAxis: Array<{ min: number; max: number }>;
          dataZoom: Array<{
            start: number;
            end: number;
            startValue?: number;
            endValue?: number;
          }>;
        };
        const axis = option.xAxis[0];
        const zoom = option.dataZoom[1];
        return {
          start: Number(zoom.startValue ?? axis.min + ((axis.max - axis.min) * zoom.start) / 100),
          end: Number(zoom.endValue ?? axis.min + ((axis.max - axis.min) * zoom.end) / 100),
          axisEnd: Number(axis.max),
        };
      });
    const selectedWindow = await visibleWindow();
    const nextPoll = page.waitForResponse(
      (received) => {
        const url = new URL(received.url());
        return (
          received.request().method() === 'GET' &&
          url.pathname === '/api/v1/xlog' &&
          url.searchParams.get('path') === fixture
        );
      },
      { timeout: 15_000 },
    );
    expect((await nextPoll).ok()).toBe(true);
    await expect
      .poll(async () => (await visibleWindow()).axisEnd)
      .toBeGreaterThan(selectedWindow.axisEnd);
    const refreshedWindow = await visibleWindow();
    expect(Math.abs(refreshedWindow.start - selectedWindow.start)).toBeLessThan(1_000);
    expect(Math.abs(refreshedWindow.end - selectedWindow.end)).toBeLessThan(1_000);
    await chart.screenshot({ path: resolve(screenshotDirectory, 'xlog-scatter-after-zoom.png') });
    await captureResponsive(page, 'xlog-list', '.xlog-list-panel', fixture);
    await page.goto('/projects/sample-b/instances/local-02?tab=xlog');
    await captureResponsive(page, 'instance-xlog', '.xlog-list-panel', fixture);
  } finally {
    sql(
      `delete from collector_events where kind = 'XLOG' and project_id = 'sample-b' and instance_id = 'local-02' and payload->>'path' like '/${fixture}/%';`,
    );
  }
});

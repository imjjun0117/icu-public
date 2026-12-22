// 고정 API로 장애 규칙 목록·모달 배치와 실제 저장 요청의 범위·단위·대상 보존 검증
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

test.use({ actionTimeout: 10_000 });

const captured = resolve(process.cwd(), '../../.run/rules-rebuild');
const metric = (
  metricKey: string,
  warningValue: number,
  criticalValue: number,
  emails: string[] = [],
) => ({
  metricKey,
  warningValue,
  criticalValue,
  defaultWarningValue: warningValue,
  defaultCriticalValue: criticalValue,
  useDefault: false,
  recipientEmails: emails,
});

async function select(page: Page, control: Locator, label: string) {
  await control.click();
  await page.locator('.ant-select-dropdown:visible').getByText(label, { exact: true }).click();
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
}
async function buttonCenters(dialog: Locator) {
  const offsets = await dialog.locator('.rule-dialog-actions .ant-btn').evaluateAll((buttons) =>
    buttons.map((button) => {
      const r = button.getBoundingClientRect();
      const label = button.querySelector('span:last-child')!.getBoundingClientRect();
      return {
        x: Math.abs(r.x + r.width / 2 - label.x - label.width / 2),
        y: Math.abs(r.y + r.height / 2 - label.y - label.height / 2),
      };
    }),
  );
  for (const offset of offsets) {
    expect(offset.x).toBeLessThanOrEqual(1);
    expect(offset.y).toBeLessThanOrEqual(1);
  }
}

for (const appearance of ['light', 'dark'] as const) {
  test(`장애 규칙 ${appearance}: 목록·CPU·SSL·삭제 시안과 저장 범위 유지`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(
      (value) => localStorage.setItem('monitoring.theme', value),
      appearance,
    );
    await page
      .context()
      .addCookies([{ name: 'XSRF-TOKEN', value: 'rule-test', url: 'http://127.0.0.1:5173' }]);
    const instances = [
      { instance_id: 'api-01', display_name: 'API 서버 01' },
      { instance_id: 'api-02', display_name: 'API 서버 02' },
    ];
    const configs: Record<
      string,
      { metrics: ReturnType<typeof metric>[]; recipientEmails: string[] }
    > = {
      'api-01': {
        metrics: [
          metric('SYSTEM_CPU', 0.8, 0.9, ['cpu@example.com']),
          metric('JVM_HEAP', 0.8, 0.9),
          metric('API_LATENCY_MS', 2000, 5000),
        ],
        recipientEmails: ['default@example.com'],
      },
      'api-02': {
        metrics: [
          {
            ...metric('CERTIFICATE_DAYS', 30, 7, ['ssl@example.com']),
            certificateTargetId: 41,
            certificateTargetLabel: 'TLS 인증서 A',
          } as ReturnType<typeof metric>,
        ],
        recipientEmails: [],
      },
    };
    const writes: Array<{
      instance: string;
      body: { metrics: Array<Record<string, unknown>>; recipientEmails: string[] };
    }> = [];
    let failWrite = false;
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      let json: object = { items: [] };
      if (path.endsWith('/session/me')) {
        json = { username: '운영자', role: 'ADMIN' };
      } else if (path.endsWith('/projects')) {
        json = {
          items: [
            { project_id: 'example', display_name: '예시 · 커머스 서비스' },
            { project_id: 'other', display_name: '다른 프로젝트' },
          ],
        };
      } else if (path.endsWith('/instances')) {
        json = { items: instances };
      } else if (path.endsWith('/thresholds/certificates')) {
        json = [{ id: 41, label: 'TLS 인증서 A' }];
      } else if (path.endsWith('/thresholds') && path.includes('/instances/')) {
        const instance = path.split('/instances/')[1].split('/')[0];
        if (route.request().method() === 'PUT') {
          if (failWrite) {
            return route.fulfill({ status: 503, json: { code: 'WRITE_FAILED' } });
          }
          const body = route.request().postDataJSON();
          writes.push({ instance, body });
          configs[instance] = {
            ...body,
            metrics: body.metrics.map((item: Record<string, unknown>) => ({
              ...item,
              defaultWarningValue: item.warningValue,
              defaultCriticalValue: item.criticalValue,
              ...(item.certificateTargetId ? { certificateTargetLabel: 'TLS 인증서 A' } : {}),
            })),
          };
        }
        json = {
          ...configs[instance],
          projectName: '예시 · 커머스 서비스',
          instanceName: instances.find((item) => item.instance_id === instance)!.display_name,
        };
      }
      return route.fulfill({ json });
    });
    mkdirSync(captured, { recursive: true });
    for (const width of [1440, 1920, 2560, 1024, 390]) {
      await page.setViewportSize({ width, height: 1024 });
      await page.goto('/settings/thresholds?mode=limits&project=example');
      await expect(page.locator('.rules-count')).toHaveText('등록된 규칙 · 4개');
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole('heading', { name: '장애 규칙 등록', level: 1 })).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (width >= 1440) {
        const geometry = await page.evaluate(() =>
          Object.fromEntries(
            ['.rules-page-heading', '.rules-feature-note', '.rules-filters', '.rules-list'].map(
              (s) => {
                const r = document.querySelector(s)!.getBoundingClientRect();
                return [s, { x: r.x, y: r.y, height: r.height, width: r.width }];
              },
            ),
          ),
        );
        expect(geometry['.rules-page-heading']).toMatchObject({ x: 256, y: 95 });
        expect(geometry['.rules-feature-note']).toMatchObject({ x: 256, y: 183, height: 58 });
        expect(geometry['.rules-filters']).toMatchObject({ x: 256, y: 259, height: 86 });
        expect(geometry['.rules-list']).toMatchObject({
          x: 256,
          y: 363,
          height: 448,
          width: width - 288,
        });
        expect(
          await page
            .locator('.rules-table tbody tr')
            .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height)),
        ).toEqual([86, 86, 86, 86]);
      } else if (width === 390) {
        await expect(page.getByRole('button', { name: '규칙 등록', exact: true })).toBeDisabled();
        await expect(page.locator('.rule-mobile-card')).toHaveCount(4);
      }
      await page.screenshot({
        path: `${captured}/list-${width}-${appearance}.png`,
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 1440, height: 1024 });
    await page.goto('/settings/thresholds?mode=limits&project=example');
    await page.getByRole('button', { name: 'CPU 사용률 수정', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: '장애 규칙 수정', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#rule-name')).toHaveCount(0);
    await expect(dialog.locator('#threshold-duration')).toHaveCount(0);
    const panel = await dialog.boundingBox();
    expect(panel).toMatchObject({ x: 352, width: 960 });
    expect(panel!.height).toBeLessThan(944);
    await buttonCenters(dialog);
    expect(await dialog.locator('#rule-project').boundingBox()).toMatchObject({
      x: 384,
      width: 430,
      height: 42,
    });
    expect(await dialog.locator('#threshold-warning').boundingBox()).toMatchObject({
      x: 384,
      width: 430,
      height: 42,
    });
    writeFileSync(
      `${captured}/geometry-${appearance}.json`,
      JSON.stringify(
        await page.evaluate(() =>
          Object.fromEntries(
            [
              '.rules-filters .ant-form-item-label',
              '.rules-filters .ant-form-item-row',
              '.rules-filters .ant-form-item-control',
              '.rule-dialog .ant-modal-container',
              '.rule-dialog .ant-modal-body',
              '.rule-editor-fields .ant-form-item-label',
              '.rule-editor-fields .ant-form-item-row',
              '.rule-editor-fields .ant-form-item-control',
              '#rule-project',
              '#threshold-warning',
            ].map((selector) => {
              const el = document.querySelector(selector)!;
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return [
                selector,
                {
                  x: r.x,
                  y: r.y,
                  height: r.height,
                  padding: s.padding,
                  lineHeight: s.lineHeight,
                  gap: s.gap,
                  display: s.display,
                },
              ];
            }),
          ),
        ),
        null,
        2,
      ),
    );
    await page.screenshot({ path: `${captured}/cpu-edit-${appearance}.png`, fullPage: true });
    const metricSelect = dialog.getByRole('combobox', { name: '항목', exact: true });
    await metricSelect.click();
    const popup = page.locator('.ant-select-dropdown:visible');
    const inputBox = await metricSelect.evaluate((element) => {
      const r = element.closest('.ant-select')!.getBoundingClientRect();
      return { x: r.x, width: r.width };
    });
    const popupBox = await popup.boundingBox();
    expect(Math.abs(popupBox!.x - inputBox!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(popupBox!.width - inputBox!.width)).toBeLessThanOrEqual(1);
    await expect
      .poll(
        async () => (await popup.locator('.ant-select-item-option-selected').boundingBox())!.height,
      )
      .toBe(32);
    await page.keyboard.press('Escape');
    await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0);
    await dialog.getByLabel('경고 기준', { exact: true }).fill('75');
    await dialog
      .getByLabel('알림 이메일', { exact: true })
      .fill('ops@example.com, oncall@example.com');
    failWrite = true;
    await dialog.getByRole('button', { name: '규칙 저장', exact: true }).click();
    await expect(
      dialog.getByText('요청을 처리하지 못했습니다. 입력값과 서버 상태를 확인하세요.'),
    ).toBeVisible();
    await expect(dialog.getByLabel('경고 기준', { exact: true })).toHaveValue('75');
    failWrite = false;
    await dialog.getByRole('button', { name: '규칙 저장', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(writes.at(-1)!.instance).toBe('api-01');
    expect(writes.at(-1)!.body.metrics).toContainEqual(
      expect.objectContaining({
        metricKey: 'SYSTEM_CPU',
        warningValue: 0.75,
        recipientEmails: ['ops@example.com', 'oncall@example.com'],
      }),
    );
    expect(writes.at(-1)!.body.metrics).toContainEqual(
      expect.objectContaining({
        metricKey: 'API_LATENCY_MS',
        warningValue: 2000,
        criticalValue: 5000,
      }),
    );
    expect(writes.at(-1)!.body.recipientEmails).toEqual(['default@example.com']);
    await page.getByRole('button', { name: '규칙 등록', exact: true }).click();
    dialog = page.getByRole('dialog', { name: '장애 규칙 등록', exact: true });
    await select(
      page,
      dialog.getByRole('combobox', { name: '규칙 인스턴스', exact: true }),
      'API 서버 02',
    );
    await select(page, dialog.getByRole('combobox', { name: '항목', exact: true }), 'CPU 사용률');
    await dialog.getByLabel('경고 기준', { exact: true }).fill('80');
    await dialog.getByLabel('위험 기준', { exact: true }).fill('90');
    await dialog.getByLabel('알림 이메일', { exact: true }).fill('cpu2@example.com');
    await page.screenshot({ path: `${captured}/cpu-register-${appearance}.png`, fullPage: true });
    await dialog.getByRole('button', { name: '규칙 등록', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(writes.at(-1)!.instance).toBe('api-02');
    expect(writes.at(-1)!.body.metrics).toContainEqual(
      expect.objectContaining({ metricKey: 'CERTIFICATE_DAYS', certificateTargetId: 41 }),
    );
    await expect(page.locator('.rules-count')).toHaveText('등록된 규칙 · 5개');
    await select(
      page,
      page.getByRole('combobox', { name: '인스턴스', exact: true }),
      'API 서버 02',
    );
    await page.getByRole('button', { name: 'CPU 사용률 삭제', exact: true }).click();
    dialog = page.getByRole('dialog', { name: '규칙을 삭제할까요?', exact: true });
    await expect(dialog).toBeVisible();
    expect(await dialog.boundingBox()).toMatchObject({ x: 592, y: 368, width: 480, height: 288 });
    await buttonCenters(dialog);
    await page.screenshot({ path: `${captured}/delete-${appearance}.png`, fullPage: true });
    await dialog.getByRole('button', { name: '삭제', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(writes.at(-1)!.body.metrics).toHaveLength(1);
    expect(writes.at(-1)!.body.metrics[0]).toMatchObject({
      metricKey: 'CERTIFICATE_DAYS',
      certificateTargetId: 41,
    });
    await page.getByRole('button', { name: 'SSL 인증서 만료 수정', exact: true }).click();
    dialog = page.getByRole('dialog', { name: '장애 규칙 수정', exact: true });
    await expect(dialog.getByRole('combobox', { name: '인증서 대상', exact: true })).toBeEnabled();
    await expect(dialog.locator('#rule-name')).toHaveCount(0);
    await expect(dialog.getByLabel('경고 기준', { exact: true })).toHaveValue('30');
    await page.screenshot({ path: `${captured}/ssl-edit-${appearance}.png`, fullPage: true });
    const writeCount = writes.length;
    await dialog.getByLabel('위험 기준', { exact: true }).fill('40');
    await dialog.getByRole('button', { name: '규칙 저장', exact: true }).click();
    await expect(dialog.getByText(/SSL 인증서 만료: 일수는/)).toBeVisible();
    expect(writes).toHaveLength(writeCount);
    await dialog.getByLabel('위험 기준', { exact: true }).fill('7');
    await page.setViewportSize({ width: 1440, height: 720 });
    expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(640);
    await expect(dialog.getByRole('button', { name: '규칙 저장', exact: true })).toBeInViewport();
    const scroll = await dialog
      .locator('.ant-modal-body')
      .evaluate((element) => ({ content: element.scrollHeight, visible: element.clientHeight }));
    expect(scroll.visible).toBeGreaterThan(0);
    await page.screenshot({ path: `${captured}/low-height-${appearance}.png`, fullPage: true });
    await dialog.getByRole('button', { name: '규칙 저장', exact: true }).click();
    await expect(dialog).toBeHidden();
  });
}

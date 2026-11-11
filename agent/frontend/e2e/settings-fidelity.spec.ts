// 피그마 설정 목록·모달 치수 및 실패/모바일 상태의 배치 회귀 검사
import { expect, test, type Locator } from '@playwright/test';
import { mockSettings } from './fixtures/settings';

async function box(
  locator: Locator,
  expected: { x?: number; y?: number; width?: number; height?: number },
) {
  const actual = await locator.boundingBox();
  expect(actual).not.toBeNull();
  for (const [key, value] of Object.entries(expected)) {
    expect(
      Math.abs(actual![key as keyof typeof expected]! - value),
      `${key}: ${JSON.stringify(actual)} / ${JSON.stringify(expected)}`,
    ).toBeLessThanOrEqual(1);
  }
}
for (const theme of ['light', 'dark']) {
  test(`설정 ${theme}: 8개 메뉴와 등록·수정·삭제·오류·낮은 화면·모바일`, async ({ page }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(10_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await mockSettings(page);
    await page.addInitScript((value) => localStorage.setItem('monitoring.theme', value), theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [section, y, rowHeight, count] of [
      ['projects', 344, 66, 3],
      ['instances', 344, 72, 3],
      ['certificates', 344, 66, 3],
      ['users', 400, 69, 3],
      ['menus', 301, 66, 5],
      ['audit', 355, 67, 4],
    ] as const) {
      await page.goto(`/settings/${section}${section === 'instances' ? '?project=sample-a' : ''}`);
      const table = page.locator('.settings-list-table .ant-table-container');
      await expect(table).toBeVisible();
      await box(table, { x: 256, y, width: 1152 });
      await box(table.locator('thead'), { height: 49 });
      const rows = table.locator('tbody > tr:not(.ant-table-measure-row)');
      await expect(rows).toHaveCount(count);
      for (const row of await rows.all()) {
        await box(row, { height: rowHeight });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
    }
    await page.goto('/settings/roles?project=sample-a');
    await box(page.getByRole('region', { name: '역할 목록', exact: true }), {
      x: 256,
      y: 242,
      width: 376,
      height: 400,
    });
    await box(page.locator('.role-permissions > .ant-pro-table'), { x: 672, y: 401, height: 325 });
    await page.goto('/settings/thresholds?project=sample-a');
    await expect(page.getByRole('heading', { name: '장애 규칙 등록', exact: true })).toBeVisible();
    for (const [section, action, width, height, viewportHeight] of [
      ['projects', '프로젝트 등록', 560, 442, 1000],
      ['instances', '인스턴스 등록', 760, 520, 1000],
      ['certificates', '인증서 대상 등록', 760, 442, 1000],
      ['users', '사용자 등록', 760, 442, 1000],
      ['roles', '역할 등록', 760, 442, 1000],
      ['users', 'operator.demo 계정 수정', 596, 735, 900],
      ['instances', '인스턴스 live-01 수정', 944, 954, 1080],
      ['instances', '인스턴스 live-01 삭제', 530, 406, 900],
    ] as const) {
      await page.setViewportSize({ width: 1440, height: viewportHeight });
      await page.goto(`/settings/${section}?project=sample-a`);
      await page.getByRole('button', { name: action, exact: true }).first().click();
      const dialog = page.getByRole('dialog').last();
      await box(dialog, { x: (1440 - width) / 2, y: (viewportHeight - height) / 2, width, height });
      await dialog.getByRole('button', { name: '취소', exact: true }).click();
      await expect(dialog).not.toBeVisible();
    }
    await page.setViewportSize({ width: 1440, height: 1080 });
    await page.goto('/settings/instances?project=sample-a');
    await page.getByRole('button', { name: '인스턴스 live-01 수정', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('textbox', { name: '인스턴스 live-01 표시명', exact: true })
      .fill('저장 실패 시 유지할 값');
    await page.getByRole('button', { name: '인스턴스 live-01 저장', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('일부 설정이 반영됐을 수');
    await expect(
      dialog.getByRole('textbox', { name: '인스턴스 live-01 표시명', exact: true }),
    ).toHaveValue('저장 실패 시 유지할 값');
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.getByRole('button', { name: '인스턴스 live-01 수정', exact: true }).click();
    await box(dialog, { width: 560, height: 640 });
    await box(dialog.locator('.ant-modal-body'), { height: 482 });
    await dialog.locator('.ant-modal-body').evaluate((e) => {
      e.scrollTop = e.scrollHeight;
    });
    await expect(
      dialog.getByRole('button', { name: '인스턴스 live-01 저장', exact: true }),
    ).toBeInViewport();
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings/instances?project=sample-a');
    const list = page.locator('.monitor-mobile-instance-list');
    await expect(list.getByText('live-01', { exact: true })).toBeVisible();
    await expect(list.getByRole('button')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
      false,
    );
    expect(errors).toEqual([]);
  });
}

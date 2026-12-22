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
      ['projects', 0, 0, 3],
      ['instances', 0, 0, 3],
      ['certificates', 0, 0, 3],
      ['users', 400, 69, 3],
      ['menus', 0, 0, 5],
      ['audit', 0, 46, 4],
    ] as const) {
      await page.goto(`/settings/${section}${section === 'instances' ? '?project=sample-a' : ''}`);
      if (section === 'menus') {
        const tree = page.getByRole('region', { name: '메뉴 목록' });
        await expect(tree.locator(':scope > ul > li')).toHaveCount(count);
        await tree.getByTitle('자원 현황', { exact:true }).click();
        await expect(page.getByLabel('메뉴 이름')).toHaveValue('자원 현황');
        await expect(page.getByLabel('메뉴 이름')).toHaveAttribute('placeholder','메뉴에 표시할 이름');
        await tree.getByTitle('설정', { exact:true }).click({button:'right'});
        await page.getByRole('menuitem', {name:'하위 메뉴 추가'}).click();
        await expect(page.getByLabel('연결 화면')).toBeVisible();
        await expect(page.getByRole('button', {name:'추가',exact:true})).toBeDisabled();
        continue;
      }
      if (section === 'certificates') {
        const targets = page.getByRole('table', { name: '인증서 대상 설정' });
        await expect(targets.locator('tbody tr')).toHaveCount(count);
        await page.getByRole('button', { name: '인증서 대상 등록' }).click();
        await expect(page.getByRole('form', { name: '인증서 대상 등록' })).toBeInViewport({ ratio: 1 });
        await expect(targets).toBeInViewport({ ratio: 1 });
        continue;
      }
      if (section === 'projects' || section === 'instances') {
        const projects = page.getByRole('table', { name: '프로젝트 설정' });
        const instances = page.getByRole('table', { name: '인스턴스 설정' });
        await expect(projects.locator('tbody tr')).toHaveCount(count);
        await expect(instances.locator('tbody tr')).toHaveCount(count);
        await expect(projects).toBeInViewport({ ratio: 1 });
        await expect(instances).toBeInViewport({ ratio: 1 });
        continue;
      }
      if (section === 'audit') {
        const audit = page.getByRole('table', { name: '변경 이력' });
        await expect(audit.locator('.audit-row')).toHaveCount(count);
        await box(audit.locator('.audit-row').first(), { height: rowHeight });
        await audit.getByRole('button', { name: '인스턴스 수정' }).click();
        await expect(audit.getByRole('table', { name: '변경 전후' })).toBeInViewport();
        continue;
      }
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
    await expect(page.getByRole('region', { name: '역할 목록' })).toBeVisible();
    await expect(page.getByRole('table', { name: '역할별 메뉴 권한' })).toBeVisible();
    for (const enabled of [false, true]) {
      if (enabled) await page.getByRole('checkbox', { name: 'settings_projects 메뉴 사용' }).click();
      for (const name of ['취소', '저장']) {
        const button = page.locator('.role-panel footer').getByRole('button', { name, exact: true });
        await expect(button).toBeEnabled({ enabled });
        const rect = (await button.boundingBox())!;
        const text = (await button.getByText(name, { exact: true }).boundingBox())!;
        expect(Math.abs(text.x + text.width / 2 - rect.x - rect.width / 2)).toBeLessThan(1);
      }
    }
    await page.locator('.role-panel footer').getByRole('button', { name: '취소' }).click();
    await page.goto('/settings/thresholds?project=sample-a');
    await expect(page.getByRole('heading', { name: '장애 규칙 등록', exact: true })).toBeVisible();
    for (const [section, action, width, height, viewportHeight] of [
      ['projects', '프로젝트 등록', 560, 442, 1000],
      ['instances', '인스턴스 등록', 760, 520, 1000],
      ['roles', '역할 등록', 760, 442, 1000],
      ['users', 'operator.demo 계정 수정', 596, 735, 900],
      ['instances', '인스턴스 live-01 삭제', 530, 406, 900],
    ] as const) {
      await page.setViewportSize({ width: 1440, height: viewportHeight });
      await page.goto(`/settings/${section}?project=sample-a`);
      if (action === '인스턴스 live-01 삭제')
        await page.getByRole('button', { name: '인스턴스 live-01 수정' }).click();
      await page.getByRole('button', { name: action, exact: true }).first().click();
      const dialog = page.getByRole('dialog').last();
      if (section === 'instances' || section === 'projects') {
        await box(dialog, { x: (1440 - width) / 2, width });
        await expect(dialog).toBeInViewport({ ratio: 1 });
      } else {
        await box(dialog, {
          x: (1440 - width) / 2,
          y: (viewportHeight - height) / 2,
          width,
          height,
        });
      }
      await dialog.getByRole('button', { name: '취소', exact: true }).click();
      await expect(dialog).not.toBeVisible();
    }
    await page.setViewportSize({ width: 1440, height: 1080 });
    await page.goto('/settings/instances?project=sample-a');
    await page.getByRole('button', { name: '인스턴스 live-01 수정', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await box(dialog, { width: 600 });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await dialog
      .getByRole('textbox', { name: '인스턴스 live-01 표시명', exact: true })
      .fill('저장 실패 시 유지할 값');
    await page.getByRole('button', { name: '인스턴스 live-01 저장', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('변경 내용을 저장하지 못했습니다');
    await expect(
      dialog.getByRole('textbox', { name: '인스턴스 live-01 표시명', exact: true }),
    ).toHaveValue('저장 실패 시 유지할 값');
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    await page.setViewportSize({ width: 1024, height: 560 });
    await page.getByRole('button', { name: '인스턴스 live-01 수정', exact: true }).click();
    await box(dialog, { width: 600 });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    expect(
      await dialog.locator('.ant-drawer-body').evaluate((e) => e.scrollHeight > e.clientHeight),
    ).toBe(true);
    await dialog.locator('.ant-drawer-body').evaluate((e) => {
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

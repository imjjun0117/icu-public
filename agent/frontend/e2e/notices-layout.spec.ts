import { expect, test } from '@playwright/test';

test('보안공지 목록과 상세의 페이지, 필터, 저장, 동작 줄이기 설정을 연동한다', async ({ page }) => {
  const names = [
    'F5',
    'Ascensio System',
    'Node.js',
    'SonicWall',
    'Fortinet',
    'PHP',
    '지란지교시큐리티',
    'Trellix',
    'Cisco',
    'Apache',
    'Oracle',
    'IIS.NET',
  ];
  const items = Array.from({ length: 52 }, (_, index) => ({
    id: 52 - index,
    title: names[index]
      ? names[index] + ' 제품 보안 업데이트 권고'
      : '보안 업데이트 권고 ' + (52 - index),
    isNew: index < 2,
    publishedOn: '2026-12-' + String(21 - Math.floor((index + 2) / 4)).padStart(2, '0'),
  }));
  await page
    .context()
    .addCookies([{ name: 'XSRF-TOKEN', value: 'notice-test', url: 'http://127.0.0.1:5173' }]);
  let releaseDetail!: () => void;
  const detailReady = new Promise<void>((resolve) => (releaseDetail = resolve));
  await page.route('**/api/v1/**', async (route) => {
    const { pathname, searchParams: q } = new URL(route.request().url());
    if (pathname.endsWith('/session/me'))
      return route.fulfill({ json: { username: '운영자', role: 'ADMIN' } });
    if (pathname.endsWith('/notices')) {
      const offset = Number(q.get('page')),
        size = Number(q.get('size'));
      const ids = q.getAll('ids');
      const matches = items.filter(
        (item) =>
          (!q.has('newOnly') || item.isNew) &&
          (!ids.length || ids.includes(String(item.id))) &&
          item.title.includes(q.get('keyword') ?? ''),
      );
      if (q.get('sort') === 'date,asc') matches.reverse();
      return route.fulfill({
        json: {
          items: matches.slice(offset * size, (offset + 1) * size),
          total: matches.length,
          page: offset,
          size,
        },
      });
    }
    const item = items.find((row) => pathname.endsWith('/notices/' + row.id));
    if (item === items[0]) await detailReady;
    if (item)
      return route.fulfill({
        json: {
          ...item,
          attachments: [{ name: '보안 업데이트 안내.pdf', url: 'https://www.boho.or.kr/file.pdf' }],
          sourceUrl: 'https://www.boho.or.kr/',
          bodyHtml:
            '<h3>개요</h3><p>보안 업데이트 대상 제품의 설치 버전을 확인해 주세요.</p><h3>점검 대상</h3><table><tr><th>제품명</th><th>확인 사항</th></tr><tr><td>예시 제품</td><td>현재 사용 중인 버전과 보안 패치 수준</td></tr></table><h3>조치 방법</h3><p>원문에서 제조사별 업데이트 방법을 확인해 주세요.</p>',
        },
      });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.setViewportSize({ width: 2000, height: 1005 });
  await page.goto('/notices');
  const reader = page.locator('.notice-copy'),
    current = page.locator('.notice-position');
  const loading = page.locator('.notice-reader .monitor-panel-loading');
  await expect(loading).toHaveText('공지 상세 불러오는 중');
  releaseDetail();
  await expect(reader).toContainText(items[0].title);
  await expect(loading).toHaveCount(0);
  await expect(page.locator('.notice-badge').first()).toBeVisible();
  await expect(reader).toHaveCSS('animation-duration', '0.16s');
  await page.getByRole('link', { name: items[19].title, exact: true }).click();
  await page.getByRole('button', { name: '다음 공지', exact: true }).click();
  await expect(current).toHaveText('21 / 52');
  await expect(page.getByRole('button', { name: '2 페이지', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('button', { name: '이전 공지' }).click();
  await expect(current).toHaveText('20 / 52');
  await page.getByRole('button', { name: '3 페이지', exact: true }).click();
  await expect(current).toHaveText('41 / 52');
  await page.locator('.notice-detail .notice-star').click();
  await page.locator('.notice-tabs button').last().click();
  await expect(current).toHaveText('1 / 1');
  await expect(page.locator('.notice-pages')).toHaveCount(0);
  await page.locator('.notice-detail .notice-star').click();
  await expect(page.getByText('저장한 공지가 없습니다.')).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: /새 공지/ }).click();
  await expect(current).toHaveText('1 / 2');
  await expect(reader).toHaveCSS('animation-name', 'none');
  await page.locator('.notice-tabs button').first().click();
  await page.getByRole('button', { name: '최신순' }).click();
  await expect(reader).toContainText(items[51].title);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/notices');
  await page.getByRole('button', { name: '2 페이지', exact: true }).click();
  await page.getByRole('link', { name: items[20].title, exact: true }).click();
  await expect(current).toHaveText('21 / 52');
  await page.getByRole('link', { name: '보안공지 목록' }).click();
  await expect(page.getByRole('button', { name: '2 페이지', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});

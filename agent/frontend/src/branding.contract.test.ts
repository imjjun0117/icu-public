import { expect, test, vi } from 'vitest';

import indexHtml from '../index.html?raw';
import workspace from './components/WorkspaceLnb.tsx?raw';

const { readFileSync } = await vi.importActual<{
  readFileSync(path: string, encoding: string): string;
}>('node:fs');

test('SPA publishes the ICU title and shared SVG favicon', () => {
  expect(indexHtml).toContain('<title>ICU</title>');
  expect(indexHtml).toContain('rel="icon" type="image/svg+xml" href="/assets/icu-favicon.svg"');
});

test('메뉴와 로그인 화면에서 ICU 로고를 표시한다', () => {
  expect(workspace).toContain('<IcuLogo');
  expect(readFileSync('../src/main/resources/login-page.html', 'utf8')).toContain(
    '/assets/icu-wordmark.svg',
  );
});

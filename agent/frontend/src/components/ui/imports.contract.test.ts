// 화면별 기본 컨트롤 구현이 다시 분산되지 않도록 공통 진입점 검사
import { expect, test } from 'vitest';

const sources = import.meta.glob('../../**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

test('화면의 기본 컨트롤은 공통 UI 진입점을 사용', () => {
  const violations: string[] = [];
  const controls = new Set([
    'Button',
    'Input',
    'Select',
    'InputNumber',
    'Checkbox',
    'Switch',
    'Radio',
    'Form',
    'Pagination',
  ]);
  for (const [path, source] of Object.entries(sources)) {
    if (
      path.startsWith('./') ||
      path.includes('/ui/') ||
      path.includes('.test.') ||
      path.includes('/generated/')
    ) {
      continue;
    }
    for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]antd['"]/g)) {
      const names = match[1].split(',').map((name) => name.trim().split(/\s/)[0]);
      if (names.some((name) => controls.has(name))) {
        violations.push(path);
      }
    }
  }
  expect(violations).toEqual([]);
});

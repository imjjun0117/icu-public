import { expect, test, vi } from 'vitest';

const { readFileSync } = await vi.importActual<{
  readFileSync(path: string, encoding: string): string;
}>('node:fs');
const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
const source = (file: string) => readFileSync(`${cwd}/src/${file.replace(/^\.\//, '')}`, 'utf8');

test('the application loads only component-neutral layout and chart/log styles', () => {
  const entry = source('./main.tsx');
  const app = source('./App.tsx');
  const html = source('../index.html');
  const vite = source('../vite.config.ts');

  expect(entry).not.toContain('tailadmin.css');
  expect(app).not.toContain('monitoring-theme.css');
  expect(html).toContain('/assets/fonts/fonts.css');
  expect(app).toContain('<UiProvider>');
  expect(app).toContain('data-density="compact"');
  expect(html).not.toContain('/assets/glass.css');
  expect(source('./components/ui/UiProvider.tsx')).toContain(
    'theme={getMonitoringTheme(appearance)}',
  );
  expect(source('./theme.ts')).toContain('Pretendard Variable');
  expect(vite).not.toContain('@tailwindcss/vite');
});

test('custom styles retain official Ant Design components and shared tokens', () => {
  const styles = [
    source('./app.css'),
    source('./pro-layout.css'),
    source('./pages/incidents/incidents.css'),
    source('./pages/settings/settings.css'),
  ].join('\n');

  expect(styles).not.toMatch(
    /\.app-shell|\.side-rail|\.topbar|\.ta-(?:button|input|select|table|modal|tab|alert)/,
  );
  expect(styles).not.toMatch(/(?:--hm-|--background:|--foreground:|--primary:|--card:|--ring:)/);
  expect(styles).not.toMatch(
    /(?:font-family:\s*['"]?(?:Outfit|Noto Sans)|@import\s*['"]tailwindcss)/,
  );
});

test('reference layout groups overview evidence and XLog panels', () => {
  const app = source('./app.css');
  const overview = source('./pages/dashboard/dashboard.css');
  const incidents = source('./pages/incidents/incident-list.css');
  expect(overview).toMatch(/\.dashboard-priority-grid\s*\{[^}]*grid-template-columns:/);
  expect(overview).toMatch(/\.dashboard-pool-metrics\s*\{[^}]*grid-template-columns:/);
  expect(app).toMatch(/\.xlog-plot-panel\s*\{[^}]*min-height:/);
  expect(incidents).toMatch(/\.incident-summary-grid\s*\{[^}]*grid-template-columns:/);
});

test('chart internals, readable log/code content, focus and responsive layouts survive', () => {
  const app = source('./app.css');
  const layout = source('./components/dashboard-layout.css');
  const incidents = source('./pages/incidents/incidents.css');
  const chart = source('./components/charts/MetricChart.tsx');

  expect(chart).not.toMatch(/Outfit Variable|Noto Sans KR Variable/);
  expect(app).toMatch(/\.chart\s*\{[^}]*min-height:/);
  expect(app).toMatch(/\.service-info-metrics\s*\{[^}]*grid-template-columns:/);
  expect(app).toMatch(/\.metric-chart-statistics\s*\{[^}]*overflow-x:\s*auto/);
  expect(app).toMatch(/\.log-output\s*\{[^}]*overflow:\s*auto/);
  expect(app).toMatch(
    /\.api-code-block pre,\s*\.collector-events pre\s*\{[^}]*white-space:\s*pre-wrap/,
  );
  expect(app).toMatch(/\.skip-link:focus\s*\{/);
  expect(layout).toMatch(/\.dashboard-summary\s*\{[^}]*grid-template-columns:/);
  expect(incidents).toMatch(/\.incident-workspace\s*\{[^}]*grid-template-columns:/);
  expect(incidents).toMatch(/\.incident-log\s*\{[^}]*overflow:\s*auto/);
});

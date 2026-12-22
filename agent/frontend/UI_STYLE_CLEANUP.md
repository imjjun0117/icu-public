# UI stylesheet and legacy import reference map (2026-10-20)

Inventory made **before deletion** by inspecting production TS/TSX imports and matching CSS selectors to production class names. Heuristic string matches were checked against the actual elements; generic words such as `active`, `open`, or `chart` are false positives in generated models and unrelated strings. Full pre-change rule-by-rule inventory was recorded locally at `/tmp/monitor-css-reference-map.txt` (app.css: 595 rules; monitoring-theme.css: 254; pro-layout.css: 15; incidents.css: 62; tailadmin.css: Tailwind import only).

| Legacy source / selectors | Production reference | Decision |
| --- | --- | --- |
| `tailadmin.css`, `monitoring-theme.css`; `.app-shell`, `.side-rail`, `.topbar`, `.ta-*`, `.ant-card` and form/table/header color overrides, `--hm-*` palette | CSS imported in entry/App but previous custom shell was replaced by ProLayout and AntD components | Remove imported sheets and repaint rules; allow AntD ConfigProvider to own native dark/light tokens. |
| `components/ui/*`, `components/shadcn/*`, `lib/utils.ts` | No imports from production TS/TSX outside these directories; shadcn and Radix only referenced within them. `PermissionContext.test.tsx` and `components/ui/table.test.tsx` referenced retired controls. | Remove files after adding a real AntD permission-gate test in `CheckSettingsButton.test.tsx`; existing App, settings, table and chart/log tests cover live components. Retired exactly **2** dead-component tests. |
| `.chart`, `.metric-chart-statistics`, `.metric-chart-swatch`, `.xlog-scatter`, `.instance-chart-grid`, `.resource-usage-meter` | `MetricChart`, `XlogChart`, dashboard chart cards/resource meter | Retain only chart canvas dimensions, responsive chart grid, statistics overflow and actual series/meter legend; no shell/card repaint. |
| `.log-output`, `.api-code-block pre`, `.incident-log`, `.collector-events pre` | `LogPanel`, `CollectorEvents`, API evidence and incident detail | Retain scroll, white-space/monospace and actual code/log contrast; raw operational content needs readable long lines. |
| `.skip-link:focus`, `.incident-*-summary:focus-visible`, content width/overflow rules | `App`, incident details, dashboard/table containers | Retain keyboard escape/focus and responsive/min-width layout glue; no form/button visual restyling. |
| `@fontsource-variable/*`, Radix, shadcn, Tailwind plugin/utility dependencies | Only dead UI components, old stylesheet/font-sync script or old chart font-family | Remove dependencies, local font files and obsolete sync script. Keep the TailAdmin MIT notice conservatively because chart presentation has historical lineage; remove shadcn-specific notice/license once its only source files are gone. |

The application retains `src/theme.ts`, `src/components/charts/MetricChart.tsx` and AntD ConfigProvider's dark/light algorithms. `public/assets/login.css` and `src/login/` belong to the independent native Spring login entry and are intentionally untouched. This inventory is source-level evidence, **not** a rendered-browser comparison.

## 기능 정보 / Feature context

Legacy styling cleanup of the monitoring frontend on the existing AntD/ProLayout migration; no login or operational API change is required.

## 발생한 문제 / Observed problem

Old TailAdmin and shadcn CSS, palette variables, fonts, packages and copied controls remained imported or installed after production rendering had moved to AntD. The original CSS selector inventory contained 595 `app.css` rules and 254 `monitoring-theme.css` rules; many repainted official controls, while actual ECharts dimensions and log/code overflow still had live references.

## 해결 방법 / Resolution

Removed dead imports, sources, licenses, font sync and direct dependencies; kept only documented chart/log/focus/responsive layout glue, retained TailAdmin's MIT attribution conservatively, and replaced dead-control tests with the real AntD permission-gate regression. The revised `app-shell.contract.test.ts` now guards against repainting the document canvas, not the obsolete `--hm-canvas` shell.

## 해결 결과 / Verified result

- `npm run test:run -- --reporter=dot`: **43 files / 206 tests passed**.
- `npm run lint`, `npm run format:check`, `npm run build`, `npm run license:check`, `npm audit --audit-level=high`, `git diff --check`: **passed**; license check: **333 packages**, audit: **0 vulnerabilities**. Vite warned about chunks above 500 kB.
- Build output contained the third-party notice but **no font directory or shadcn license asset**.
- **Browser acceptance remains unverified**: no authenticated desktop/mobile screenshot or comparison of live dark/light, chart/log and responsive states was run. jsdom emitted CSS-parser/pseudo-element warnings, which do not establish a real-browser defect or its absence.

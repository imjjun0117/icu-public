// API 응답을 고정해 화면 너비·데이터 개수에 따른 배치 회귀만 검사
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: [
    'settings-fidelity.spec.ts',
    'dashboard-layout.spec.ts',
    'glass-auth.spec.ts',
    'mobile-input.spec.ts',
    'incidents-layout.spec.ts',
    'rules-layout.spec.ts',
    'lnb-shared.spec.ts',
    'notices-layout.spec.ts',
    'common-controls.spec.ts',
    'xlog-layout.spec.ts',
    'logs-layout.spec.ts',
    'resource-api-layout.spec.ts',
    'certificates-layout.spec.ts',
    'smtp-settings.spec.ts',
  ],
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5173' },
  webServer: {
    command: 'npm run dev -- --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
  },
});

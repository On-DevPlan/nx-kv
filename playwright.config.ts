// Playwright e2e（opt-in 车道：pnpm test:e2e）。前置：pnpm build（面板产物在
// src/web/public）+ npx playwright install chromium。刻意不进 pnpm test——
// CI 不装浏览器，塞进默认链路只会红。隔离：NX_KV_HOME 指进系统临时目录、
// 端口 7991 避开真实 serve，绝不碰用户队列。
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.NX_KV_E2E_PORT) || 7991;
// 临时 home 在配置加载时建、跑完不删（playwright 没有 afterAll 钩子；
// 留在 %TEMP% 里，与探针的临时目录同一归宿）
const E2E_HOME = mkdtempSync(join(tmpdir(), 'nx-kv-e2e-'));

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  // 一条 spec 一次失败就够定位；重试只会掩盖问题
  retries: 0,
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node --import tsx src/runtime/cli.ts serve --no-open --port ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { ...process.env, NX_KV_HOME: E2E_HOME, NX_KV_DOCS_DIR: join(E2E_HOME, 'docs') },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

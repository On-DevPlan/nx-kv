// 面板 e2e 冒烟（Playwright 车道）：serve 起在隔离 home 上，验证面板真的能开、
// 应用骨架真的渲染、/api 真的通。断言刻意少——这条的价值是「车道活着」，
// 功能回归走面板探针（nx-kv-panel-probe），不在这里堆。
import { expect, test } from '@playwright/test';

test('面板首屏可开：标题、挂载点与 /api/health 探活', async ({ page }) => {
  await page.goto('/?cb=1');
  await expect(page).toHaveTitle(/nx-kv/);
  // React 真的挂载了（不是白屏）
  await expect(page.locator('#root > *').first()).toBeVisible();
  const health = await page.request.get('/api/health');
  expect(health.ok()).toBeTruthy();
});

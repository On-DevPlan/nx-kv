// Vitest 配置——只管「覆盖率测试车道」（shared 纯函数 / jsdom 组件测 / tests/integration）。
// 与 vite.config.ts（面板构建）完全独立：不共用 root、插件与代理。
//
// include 必须显式圈定：vitest 默认模式会扫到 tests/unit/*.test.mjs（node:test 车道），
// 同一批文件被两个 runner 各跑一遍只会互相报错。jsdom 环境按文件用
// `@vitest-environment jsdom` 注释指定，全局保持 node。
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // vitest 5 的 test 配置块里没有 esbuild 键——它属 vite 根配置；jsx automatic
  // 显式钉住（不赌 esbuild 对 .tsx 的默认行为）
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    // globals 开启不为省 import（测试仍显式 import），是为了让 RTL 挂上
    // 全局 afterEach 做自动 cleanup——不开的话用例间 DOM 会互相串
    globals: true,
    include: [
      'src/**/*.test.{ts,tsx}',
      'src/**/__tests__/**/*.test.{ts,tsx}',
      'tests/integration/*.int.test.{ts,tsx}',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage',
      // 覆盖率口径只圈 vitest 车道能跑到的代码：shared 纯函数 + 前端组件。
      // modules/core 由 node:test 车道覆盖（不进 vitest，计进来只会全 0 误导人）。
      include: ['src/shared/**', 'src/web/frontend/components/**'],
    },
  },
});

// Vite 配置：前端源码在 src/web/frontend/，构建产物输出到 src/web/public/。
// server.ts 只服务该目录（静态 + /api），对构建工具零感知——发布产物与开发模式共用同一入口。
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 前端源码根下的文件会被暴露成 URL：src/web/frontend/api/client.js → /api/client.js。
// 而 /api 又是后端接口前缀，于是**前端自己的模块请求会被代理吞掉**——
// 浏览器拿到一坨 JSON、import 失败，dev 模式下面板直接起不来。
//
// 这是 Vite root 与服务端前缀的天然冲突：靠「目录别叫 api」这种约定防不住，
// 新增一个同名目录就会重现。所以按「是不是前端资源」来决定走不走代理。
const FRONTEND_ASSET = /\.(jsx?|mjs|cjs|tsx?|css|map|svg|png|jpe?g|webp|ico|woff2?)$/i;

// 返回真值表示「这个请求该由 Vite 自己服务」，返回 undefined 表示「交给代理」。
// 导出是为了单测能直接钉住它——这条规则一旦被改坏，dev 模式会整页白屏。
export function shouldServeLocally(url: string | undefined): string | undefined {
  const path = String(url || '').split('?')[0]!;
  return FRONTEND_ASSET.test(path) ? path : undefined;
}

// 后端端口：默认 7877（core/paths.ts 的 DEFAULT_PORT 同源），
// dev 脚本会在端口被占时改用别的端口——代理目标必须跟着后端**实际监听**的端口走。
// 写死 7877 的话，dev 前端会去连占用那个端口的别的服务：页面能开、数据全错。
const BACKEND_PORT = Number(process.env.NX_KV_PORT) || 7877;

export default defineConfig({
  root: 'src/web/frontend',
  plugins: [react()],
  build: {
    outDir: '../public',
    emptyOutDir: true,
    // crepe-editor（@milkdown/crepe 整包）是唯一 >500kB 的块：只在打开文档编辑器时由
    // pm-editor-host 懒加载（gzip ~341kB），拆 vendor 分组反而会把更多模块并进来（实测 1.48MB）。
    // 阈值调到 1200kB，其余块超 500kB 仍会告警。
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      // rolldown 的插件耗时提示（PLUGIN_TIMINGS）只说「有 hook 占比高」、给不出可行动项；
      // 本仓库构建 1s 级，关掉这条构建性能诊断。
      checks: { pluginTimings: false },
    },
  },
  server: {
    port: Number(process.env.NX_KV_VITE_PORT) || 5181,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
        bypass: (req) => shouldServeLocally(req.url),
      },
      // 插件包产物（client.js / style.css / assets）由后端从插件 dist 目录发。
      '/plugins': {
        target: `http://127.0.0.1:${BACKEND_PORT}`,
      },
    },
  },
});

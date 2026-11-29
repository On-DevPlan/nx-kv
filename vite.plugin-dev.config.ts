// plugin dev 壳的独立构建：产物给 `nx-kv plugin dev` 静态服务。
// 与主面板构建分开，避免插件开发者为了一个调试页去改主前端。
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/web/plugin-dev',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../public/plugin-dev',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
});

// 插件独立开发宿主（`nx-kv plugin dev <dir>` 的 HTTP 半侧）。
//
// 目标：插件开发者只装 npm 上的 nx-kv，就能在**不启动完整任务面板**的情况下
// 调试自己的插件页。它复刻的是插件契约的最小面：
//   · 加载插件 server 半侧（单文件 ESM，动态 import，可热重载）；
//   · 每个插件一个隔离的 dev SQLite（默认系统临时目录，不碰 ~/.nx-kv）；
//   · /api/plugins/rpc 直接调用插件的 rpc；
//   · /api/plugins/context 给最小上下文；
//   · /plugins/<id>/client.js|style.css|assets/* 从插件 dist 原样发；
//   · 静态壳（assets/plugin-dev）注入 React 全局并渲染插件页。
//
// 刻意不实现 pretask / 任务创建 / tree / file：这些是完整宿主的链路，
// dev host 只负责「插件页 + rpc」，不做第二套项目/任务实现。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NxkvPlugin, PluginContext } from '@nx-kv/plugin-sdk';
import { badInput } from '../../../core/errors.js';
import { openBrowser } from '../../../core/open.js';
import { ensureBuilt, loadPluginServer, readDevManifest, type DevManifest } from './manifest.js';
import { contextOf, migrateOf, openDevStorage } from './storage.js';

const SHELL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../web/public/plugin-dev');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

export interface PluginDevOptions {
  dir: string;
  host?: string;
  port?: number;
  /** dev SQLite 目录；缺省 `<tmp>/nx-kv-plugin-dev/<pluginId>`。 */
  home?: string;
  /** 缺 dist 时是否自动 install + build（默认 true）。 */
  build?: boolean;
  /** 启动后打开浏览器（默认 true）。 */
  open?: boolean;
}

export interface PluginDevHandle {
  pluginId: string;
  url: string;
  home: string;
  close(): Promise<void>;
}

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendText(res: ServerResponse, status: number, text: string, type = 'text/plain; charset=utf-8'): void {
  const body = Buffer.from(text);
  res.writeHead(status, {
    'content-type': type,
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendFile(res: ServerResponse, file: string): void {
  const body = readFileSync(file);
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage, limit = 1024 * 1024): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw badInput('请求体过大');
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw badInput('请求体不是合法 JSON');
  }
}

function summaryOf(plugin: NxkvPlugin, manifest: DevManifest): Record<string, unknown> {
  return {
    id: plugin.id,
    name: plugin.name,
    description: String(plugin.description || ''),
    version: plugin.version,
    api: plugin.api,
    // 图标 = 插件包内 SVG（nxkv.icon 相对路径），与主宿主同一口径；没有就不给（前端落通用图标）
    icon: manifest.pkg?.nxkv?.icon
      ? `/plugins/${encodeURIComponent(plugin.id)}/${String(manifest.pkg.nxkv.icon).replace(/^\/+/, '')}`
      : '',
    order: Number(plugin.order) || 100,
    enabled: true,
    entryCount: 0,
    clientUrl: manifest.client ? `/plugins/${encodeURIComponent(plugin.id)}/client.js` : '',
    styleUrl: manifest.style ? `/plugins/${encodeURIComponent(plugin.id)}/style.css` : '',
    error: '',
  };
}

/** 启动插件独立开发宿主；close() 会关闭 HTTP / watcher / dev SQLite。 */
export async function startPluginDev(options: PluginDevOptions): Promise<PluginDevHandle> {
  const manifest = readDevManifest(options.dir);
  ensureBuilt(manifest, options.build !== false);
  let plugin = await loadPluginServer(manifest);

  const home = resolve(options.home || join(tmpdir(), 'nx-kv-plugin-dev', plugin.id));
  const { db, storage } = openDevStorage(join(home, 'dev.db'));
  let storageVersion = 0;
  try {
    storageVersion = migrateOf(plugin, storage, storageVersion);
  } catch (e) {
    db.close();
    throw new Error(`插件 migrateStorage 失败：${msgOf(e)}`);
  }
  let ctx: PluginContext = contextOf(plugin, storage, storageVersion);

  const host = String(options.host || '127.0.0.1');
  const port = Number.isInteger(options.port) && Number(options.port) >= 0 ? Number(options.port) : 7978;
  const sseClients = new Set<ServerResponse>();
  const watchers: FSWatcher[] = [];
  let reloadTimer: NodeJS.Timeout | null = null;
  let closing = false;

  function broadcast(): void {
    for (const client of sseClients) {
      try {
        client.write('data: {"type":"reload"}\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }

  async function reloadServer(): Promise<void> {
    const next = await loadPluginServer(manifest);
    storageVersion = migrateOf(next, storage, storageVersion);
    plugin = next;
    ctx = contextOf(plugin, storage, storageVersion);
    console.log(`[plugin:${plugin.id}] server 已重载`);
  }

  function schedule(kind: 'server' | 'client'): void {
    if (closing) return;
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      const run =
        kind === 'server'
          ? reloadServer().catch((e) => console.error(`[plugin:${plugin.id}] server 重载失败：${msgOf(e)}`))
          : Promise.resolve();
      void run.then(() => broadcast());
    }, 250);
  }

  function watchDir(dir: string, kind: 'server' | 'client'): void {
    if (!existsSync(dir)) return;
    try {
      const watcher = watch(dir, { persistent: false }, () => schedule(kind));
      watcher.on('error', () => {
        /* 目录被删 / 编辑器原子写时忽略 */
      });
      watchers.push(watcher);
    } catch {
      /* 平台不支持时退回手动刷新 */
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let pathname = '';
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      sendText(res, 400, '非法 URL');
      return;
    }

    // 开发壳
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const indexFile = join(SHELL_DIR, 'index.html');
      if (!existsSync(indexFile)) {
        sendText(
          res,
          500,
          'plugin dev 壳未构建。请在 nx-kv 仓库运行 `pnpm build:plugin-dev`（或 `pnpm build`）后重试。',
        );
        return;
      }
      const config = {
        pluginId: plugin.id,
        pluginName: plugin.name,
        clientUrl: manifest.client ? `/plugins/${encodeURIComponent(plugin.id)}/client.js` : '',
        styleUrl: manifest.style ? `/plugins/${encodeURIComponent(plugin.id)}/style.css` : '',
      };
      const html = readFileSync(indexFile, 'utf8').replace("'__NXKV_DEV_CONFIG__'", JSON.stringify(config));
      sendText(res, 200, html, 'text/html; charset=utf-8');
      return;
    }

    // 开发壳静态资源（Vite 产物 assets/...）
    if (req.method === 'GET' && pathname.startsWith('/assets/')) {
      const base = resolve(SHELL_DIR, 'assets');
      const file = resolve(base, pathname.slice('/assets/'.length));
      if (file !== base && !file.startsWith(base + sep)) {
        sendText(res, 404, 'Not found');
        return;
      }
      if (!existsSync(file) || !statSync(file).isFile()) {
        sendText(res, 404, 'Not found');
        return;
      }
      sendFile(res, file);
      return;
    }
    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    // 插件清单
    if (req.method === 'GET' && pathname === '/api/plugins') {
      sendJson(res, 200, { ok: true, data: [summaryOf(plugin, manifest)] });
      return;
    }

    // dev 热重载事件
    if (req.method === 'GET' && pathname === '/api/plugins/dev-events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      res.write('retry: 1000\n\n');
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // 插件 RPC
    if (pathname === '/api/plugins/rpc') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '只支持 POST', code: 'METHOD' });
        return;
      }
      const body = await readJsonBody(req);
      const asked = String(body.pluginId || '');
      if (asked && asked !== plugin.id) {
        sendJson(res, 404, { ok: false, error: `plugin dev 只加载了 ${plugin.id}`, code: 'NOT_FOUND' });
        return;
      }
      const method = String(body.method || '');
      if (!/^[A-Za-z][\w]*$/.test(method)) {
        sendJson(res, 400, { ok: false, error: `非法 RPC 方法：${method}`, code: 'BAD_METHOD' });
        return;
      }
      const fn = plugin.rpc?.[method];
      if (typeof fn !== 'function') {
        sendJson(res, 404, { ok: false, error: `插件 ${plugin.id} 没有 RPC 方法 ${method}`, code: 'NOT_FOUND' });
        return;
      }
      try {
        const data = await fn(ctx, body.params);
        sendJson(res, 200, { ok: true, data: data ?? null });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: msgOf(e), code: 'INTERNAL' });
      }
      return;
    }

    // 最小上下文（tree / file / pretask 不在 dev host 内）
    if (req.method === 'GET' && pathname === '/api/plugins/context') {
      sendJson(res, 200, {
        ok: true,
        data: {
          topic: {
            key: 'dev',
            name: plugin.name,
            kind: 'unknown',
            cwd: process.cwd(),
            repoKey: '',
            groupKey: '',
          },
          repo: null,
          group: null,
          repos: [],
        },
      });
      return;
    }

    if (pathname.startsWith('/api/plugins/')) {
      sendJson(res, 501, {
        ok: false,
        error: `plugin dev 只实现 /api/plugins/rpc 与 /api/plugins/context；${pathname} 请用完整宿主 nx-kv serve 联调`,
        code: 'NOT_IMPLEMENTED',
      });
      return;
    }

    // 插件 client / style / assets
    if (req.method === 'GET' && pathname.startsWith('/plugins/')) {
      const rest = pathname.slice('/plugins/'.length);
      const slash = rest.indexOf('/');
      const id = slash >= 0 ? rest.slice(0, slash) : rest;
      const asset = slash >= 0 ? rest.slice(slash + 1) : '';
      if (id !== plugin.id) {
        sendText(res, 404, 'Not found');
        return;
      }
      let file = '';
      if (asset === 'client.js') file = manifest.client;
      else if (asset === 'style.css') file = manifest.style;
      else if (asset.startsWith('assets/') && manifest.client) {
        const base = resolve(dirname(manifest.client), 'assets');
        file = resolve(dirname(manifest.client), asset);
        if (file !== base && !file.startsWith(base + sep)) {
          sendText(res, 404, 'Not found');
          return;
        }
      }
      if (!file || !existsSync(file) || !statSync(file).isFile()) {
        sendText(res, 404, 'Not found');
        return;
      }
      sendFile(res, file);
      return;
    }

    sendText(res, 404, 'Not found');
  }

  const server = createServer((req, res) => {
    void route(req, res).catch((e) => {
      try {
        sendJson(res, 500, { ok: false, error: msgOf(e), code: 'INTERNAL' });
      } catch {
        /* 响应已发出时忽略 */
      }
    });
  });

  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolvePromise());
  });

  watchDir(join(manifest.dir, 'dist', 'server'), 'server');
  watchDir(join(manifest.dir, 'dist', 'client'), 'client');

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${host}:${actualPort}/`;

  console.log('');
  console.log(`nx-kv plugin dev：${plugin.name}（${plugin.id}@${plugin.version}）`);
  console.log(`  目录：${manifest.dir}`);
  console.log(`  存储：${join(home, 'dev.db')}`);
  console.log(`  地址：${url}`);
  console.log(`  RPC：${Object.keys(plugin.rpc || {}).join(', ') || '（无）'}`);
  console.log('  改动 dist/client 或 dist/server 后自动刷新 / 重载；Ctrl+C 退出。');
  console.log('');
  if (options.open !== false) openBrowser(url);

  return {
    pluginId: plugin.id,
    url,
    home,
    async close() {
      if (closing) return;
      closing = true;
      if (reloadTimer) clearTimeout(reloadTimer);
      for (const watcher of watchers) {
        try {
          watcher.close();
        } catch {
          /* ignore */
        }
      }
      for (const client of sseClients) {
        try {
          client.end();
        } catch {
          /* ignore */
        }
      }
      sseClients.clear();
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
      try {
        db.close();
      } catch {
        /* ignore */
      }
    },
  };
}

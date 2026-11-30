// 插件独立开发壳（nx-kv plugin dev 专用）。
//
// 它不是宿主 App，只复刻插件页所需的最小契约：
//   · 注入 NxkvReact / NxkvReactDOM / NxkvJsxRuntime / NxkvPluginHost；
//   · 加载 /plugins/<id>/client.js 与 style.css；
//   · 用 Mock PluginClientApi 渲染插件注册的页面组件；
//   · rpc / host.get 走 dev server，其余宿主能力给出明确提示。
import {
  StrictMode,
  Component,
  createElement,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import type { PluginClientApi, PluginUiDefinition } from '@nx-kv/plugin-sdk/client';
import './style.css';

interface DevConfig {
  pluginId: string;
  pluginName?: string;
  clientUrl?: string;
  styleUrl?: string;
}

const cfg: DevConfig = (() => {
  const raw = (window as any).__NXKV_DEV__;
  return raw && typeof raw === 'object' ? (raw as DevConfig) : { pluginId: '' };
})();

// ── 插件注册表（与宿主 plugin-host/registry 同口径，只保留本页需要的最小部分）──
const registry = new Map<string, PluginUiDefinition>();
const listeners = new Set<() => void>();
let version = 0;

function emit(): void {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function installHostGlobals(): void {
  (window as any).NxkvReact = React;
  (window as any).NxkvReactDOM = ReactDOM;
  (window as any).NxkvJsxRuntime = jsxRuntime;
  (window as any).NxkvPluginHost = {
    api: '^1',
    registerPlugin: (id: string, def: PluginUiDefinition) => {
      if (!def || typeof def !== 'object' || !def.components) {
        console.warn(`[plugin-dev] ${id} 注册内容非法`);
        return;
      }
      registry.set(id, def);
      emit();
    },
  };
}

installHostGlobals();

function usePluginDef(pluginId: string): PluginUiDefinition | undefined {
  useSyncExternalStore(subscribe, () => version, () => 0);
  return registry.get(pluginId);
}

// ── dev RPC ────────────────────────────────────────────────────────────────
async function unwrap<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}) as any);
  if (!res.ok || body?.ok === false) {
    throw new Error(String(body?.error || `请求失败（HTTP ${res.status}）`));
  }
  return body?.data as T;
}

function rpcOf(pluginId: string) {
  return async <T,>(method: string, params?: unknown): Promise<T> => {
    const res = await fetch('/api/plugins/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pluginId, method, params }),
    });
    return unwrap<T>(res);
  };
}

function hostGetOf(): PluginClientApi['host']['get'] {
  return async (path, params) => {
    if (!path.startsWith('/api/')) throw new Error('host.get 只允许 /api/ 路径');
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params || {})) {
      if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
    }
    const url = `${path}${q.size ? `${path.includes('?') ? '&' : '?'}${q.toString()}` : ''}`;
    return unwrap(await fetch(url));
  };
}

// toast 由 App 挂载后接管，API 可在组件内部安全调用。
let pushToast: ((msg: string) => void) | null = null;

function toast(msg: string): void {
  pushToast?.(msg);
}

function buildApi(pluginId: string): PluginClientApi {
  return {
    pluginId,
    ctx: {},
    rpc: rpcOf(pluginId),
    host: { get: hostGetOf() },
    submitFeedback: async () => {
      throw new Error('plugin dev 不提交反馈；完整链路请用 nx-kv serve');
    },
    openTask: () => {
      /* plugin dev 没有任务页，导航忽略 */
    },
    draft: async () => {
      throw new Error('plugin dev 不提供 pretask.draft；完整新建任务链路请用 nx-kv serve');
    },
    createDraft: async () => {
      throw new Error('plugin dev 不创建任务；完整新建任务链路请用 nx-kv serve');
    },
    navigate: (hash) => {
      window.location.hash = hash;
    },
    closePage: () => {
      window.history.back();
    },
    toast,
    renderIcon: () => null,
  };
}

// ── 错误边界：插件组件抛错时只坏这一块 ─────────────────────────────────────
class PluginBoundary extends Component<{ children: ReactNode }, { error: string }> {
  override state = { error: '' };

  static getDerivedStateFromError(error: unknown) {
    return { error: String((error as Error)?.message || error) };
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="dev-error">
          <strong>插件页面出错</strong>
          <pre>{this.state.error}</pre>
          <button type="button" onClick={() => this.setState({ error: '' })}>
            重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function pageOf(def: PluginUiDefinition): string {
  const asked = new URLSearchParams(window.location.search).get('page');
  if (asked && def.pages?.[asked]) return asked;
  const firstSidebar = def.sidebar?.find((item) => item.page && def.pages?.[item.page]);
  if (firstSidebar) return firstSidebar.page;
  return Object.keys(def.pages || {})[0] || Object.keys(def.components || {})[0] || '';
}

function App() {
  const pluginId = cfg.pluginId;
  const def = usePluginDef(pluginId);
  const [loadError, setLoadError] = useState('');
  const [toastLine, setToastLine] = useState('');
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    pushToast = (msg) => {
      setToastLine(msg);
      window.setTimeout(() => setToastLine((cur) => (cur === msg ? '' : cur)), 2600);
    };
    return () => {
      pushToast = null;
    };
  }, []);

  useEffect(() => {
    if (!pluginId || !cfg.clientUrl) return undefined;
    if (cfg.styleUrl) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = cfg.styleUrl;
      link.dataset.nxkvDevStyle = '1';
      document.head.appendChild(link);
    }
    const script = document.createElement('script');
    script.src = cfg.clientUrl;
    script.async = true;
    script.onerror = () => setLoadError(`client.js 加载失败：${cfg.clientUrl}`);
    document.head.appendChild(script);

    // 服务端 / 客户端产物变化时 dev server 推送 reload。
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/plugins/dev-events');
      es.onmessage = () => window.location.reload();
    } catch {
      /* SSE 不可用时退回手动刷新 */
    }
    return () => {
      es?.close();
      script.remove();
    };
  }, [pluginId]);

  const pageId = def ? pageOf(def) : '';
  const fullscreenCapable = !!(def && pageId && def.pages?.[pageId]?.fullscreen);
  const Component = def && pageId ? def.components?.[pageId] : undefined;
  const api = useMemo(() => buildApi(pluginId), [pluginId]);

  useEffect(() => {
    if (!fullscreenCapable || !fullscreen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreenCapable, fullscreen]);

  if (!pluginId) {
    return <div className="dev-empty">缺少插件配置：请通过 `nx-kv plugin dev &lt;目录&gt;` 启动。</div>;
  }

  return (
    <div className="dev-shell">
      <header className="dev-head">
        <span className="dev-brand">nx-kv plugin dev</span>
        <span className="dev-plugin">{cfg.pluginName || pluginId}</span>
        <span className="dev-path">/{pluginId}{pageId ? `/${pageId}` : ''}</span>
        <span className="dev-spacer" />
        {fullscreenCapable ? (
          <button type="button" className="dev-btn" onClick={() => setFullscreen((v) => !v)}>
            {fullscreen ? '退出全屏' : '全屏'}
          </button>
        ) : null}
        <button type="button" className="dev-btn" onClick={() => window.location.reload()}>
          刷新
        </button>
      </header>

      <div className={`dev-content${fullscreen ? ' is-fullscreen' : ''}`}>
        {loadError ? <div className="dev-error">{loadError}</div> : null}
        {!def && !loadError ? <div className="dev-empty">等待插件 client 注册…</div> : null}
        {def && !Component ? (
          <div className="dev-error">
            插件没有可渲染的页面组件（pageId={pageId || '空'}）。可用：
            {Object.keys(def.components || {}).join(', ') || '无'}
          </div>
        ) : null}
        {Component ? (
          <PluginBoundary>
            <Component api={api} />
          </PluginBoundary>
        ) : null}
      </div>

      {toastLine ? <div className="dev-toast">{toastLine}</div> : null}
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      {createElement(App)}
    </StrictMode>,
  );
}

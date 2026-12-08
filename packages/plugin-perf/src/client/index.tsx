// CLI 性能插件 client：bench 页面 + sfoot/rail 侧栏条目（宿主通用管线）。
// 「只在开发期可见」在这里收口：bundle 载入后先探 status rpc，serve 不在仓库根
// （available=false，或探测失败）就不注册任何 UI——侧栏条目、rail 图标、页面都不出现。
import type { PluginUiDefinition } from '@nx-kv/plugin-sdk/client';
import BenchPage from './BenchPage.js';
import './style.css';

const definition: PluginUiDefinition = {
  api: '^1',
  icon: 'clock',
  components: { bench: BenchPage },
  pages: { bench: { title: 'CLI 性能' } },
  sidebar: [{ id: 'bench', label: 'CLI 性能', icon: 'clock', order: 90, page: 'bench' }],
};

/** 调插件自有 rpc（裸 fetch：bundle 里拿不到宿主 api 客户端，信封按 { ok, data } 解）。 */
async function probeAvailable(): Promise<boolean> {
  try {
    const res = await fetch('/api/plugins/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pluginId: 'perf', method: 'status' }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: { available?: boolean } } | null;
    return json?.ok === true && json.data?.available === true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (!window.NxkvPluginHost) {
    console.warn('[perf] NxkvPluginHost 未注入，插件 UI 未注册');
    return;
  }
  if (!(await probeAvailable())) return;
  window.NxkvPluginHost.registerPlugin('perf', definition);
}

void main();

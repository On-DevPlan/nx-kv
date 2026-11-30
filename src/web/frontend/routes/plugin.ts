// 通用插件页面：#/plugin/<pluginId>/<pageId>[/<sessionId>]
// 页面组件由插件 client bundle 注册；宿主只负责路由与挂载。
// 落点：pages[pageId].area === 'right' → 右侧栏页签（槽位 rail.panel，与并发进程并存）；
// 缺省 → 主内容区（plugin.page）。注册表还没装上时按主区处理（bundle 载入后重开即落右栏）。
import type { AppRoute, SpecCtx } from '../types.js';
import { pluginUiOf } from '../plugin-host/registry.js';
import { definePage } from './types.js';

export const pluginPage = definePage({
  view: 'plugin',
  panelOf: (route: AppRoute, _ctx: SpecCtx) => {
    const pluginId = String(route.pluginId || '');
    const pageId = String(route.pageId || '');
    if (!pluginId || !pageId) return null;
    const toRight = pluginUiOf(pluginId)?.pages?.[pageId]?.area === 'right';
    return {
      panel: {
        component: 'plugin-page',
        config: {
          pluginId,
          pageId,
          sessionId: String(route.sessionId || ''),
        },
        ...(toRight ? { area: 'rightSidebar' } : {}),
      },
      name: '插件页面',
    };
  },
  reverse: [
    {
      component: 'plugin-page',
      order: 0,
      format: (cfg) => {
        const pluginId = String(cfg.pluginId || '');
        const pageId = String(cfg.pageId || '');
        if (!pluginId || !pageId) return undefined;
        const base = `#/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(pageId)}`;
        return cfg.sessionId ? `${base}/${encodeURIComponent(String(cfg.sessionId))}` : base;
      },
    },
  ],
});

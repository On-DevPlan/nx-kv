// 单个仓库的属性页（`#/repo/<repoKey>`）：仓库管理页之下再深一层。
//
// 地址只带仓库 key（仓库身份），属性 / 绑定关系由面板自己按 key 从 /api 取；
// 反向上把 config.repoKey 逐字写回地址，刷新 / 复制地址仍落同一页。
import type { AppRoute, SpecCtx } from '../types.js';
import { definePage } from './types.js';

export const repoPage = definePage({
  view: 'repo',
  panelOf: (route: AppRoute, ctx: SpecCtx) => ({
    panel: { component: 'repo', config: { repoKey: route.key } },
    name: ctx.repoName || '仓库详情',
  }),
  reverse: [
    {
      component: 'repo',
      order: 0,
      format: (cfg) => `#/repo/${encodeURIComponent(cfg.repoKey || '')}`,
    },
  ],
});

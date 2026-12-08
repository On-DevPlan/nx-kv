// sfoot 条目清单的装配（#314）：插件注册表 + prefs.footOrder 合成一份有序清单。
// 选项卡条与 sfoot 共用这一份，避免两处各算一遍导致顺序不一致。
import { useMemo } from 'react';
import { usePluginSidebar } from '../../plugin-host/registry.js';
import { buildFootItems, orderFoot } from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { Prefs } from '../../types.js';

export function useFootItems(prefs?: Partial<Prefs>): FootItem[] {
  const plugins = usePluginSidebar();
  return useMemo(
    () => orderFoot(buildFootItems(plugins), prefs?.footOrder),
    [plugins, prefs?.footOrder],
  );
}

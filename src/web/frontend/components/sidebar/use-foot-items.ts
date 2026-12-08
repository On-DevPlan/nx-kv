// sfoot 条目清单的装配（#314）：插件注册表 + prefs.footOrder 合成一份有序清单。
// 选项卡条与 sfoot 共用这一份，避免两处各算一遍导致顺序不一致。
// perfBench：bootstrap 出参的「CLI 性能面板可用」开关（#341 开发模式）——false 时条目不进清单。
import { useMemo } from 'react';
import { usePluginSidebar } from '../../plugin-host/registry.js';
import { buildFootItems, orderFoot, FOOT_PERF } from './foot-model.js';
import type { FootItem } from './foot-model.js';
import type { Prefs } from '../../types.js';

export function useFootItems(prefs?: Partial<Prefs>, perfBench?: boolean): FootItem[] {
  const plugins = usePluginSidebar();
  return useMemo(
    () => orderFoot(buildFootItems(plugins), prefs?.footOrder)
      .filter((it) => it.id !== FOOT_PERF || perfBench === true),
    [plugins, prefs?.footOrder, perfBench],
  );
}

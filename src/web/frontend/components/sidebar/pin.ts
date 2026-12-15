// 侧栏行的「置顶」补丁：聚焦命名空间时显示序由 ns.items 决定（model 聚焦分支不读 order），
// 其它视图（运行中 / 全部 topic / 平铺）走 prefs.order。两处都写，切换视图也保持置顶。
import type { Prefs, SidebarNs } from '../../types.js';

export function pinPatch(
  prefs: Partial<Prefs>,
  row: { type?: string; key?: string; id?: string }
): Partial<Prefs> {
  const key = row.type === 'board' ? 'board:' + String(row.id ?? '') : String(row.key ?? '');
  if (!key || key === 'board:') return {};
  const order = [key, ...(prefs.order || []).filter((k) => k !== key)];
  const nsList: SidebarNs[] = Array.isArray(prefs.namespaces) ? prefs.namespaces : [];
  const focus = String(prefs.focusNs || '');
  // 聚焦空 = 默认第一个分区（与 model.ts 的 effective 同口径）；内置视图不匹配任何分区
  const focused = nsList.find((n) => n.id === focus) || (focus ? undefined : nsList[0]);
  if (!focused || !focused.items.includes(key)) return { order };
  const namespaces = nsList.map((n) =>
    n.id === focused.id ? { ...n, items: [key, ...n.items.filter((k) => k !== key)] } : n
  );
  return { order, namespaces };
}

// 侧栏行的「置顶」补丁：聚焦命名空间时显示序由 ns.items 决定（model 聚焦分支不读 order），
// 其它视图（运行中 / 全部 topic / 平铺）走 prefs.order。两处都写，切换视图也保持置顶。
// #272：置顶要能取消——置顶时记下原位（pinPrev），取消时把 order 与分区 items 还原。
import type { Prefs, SidebarNs } from '../../types.js';

type PinRow = { type?: string; key?: string; id?: string };

export interface PinMemo {
  orderIdx: number;
  nsId?: string;
  nsIdx?: number;
}

function rowKey(row: PinRow): string {
  const key = row.type === 'board' ? 'board:' + String(row.id ?? '') : String(row.key ?? '');
  return key === 'board:' ? '' : key;
}

// 聚焦空 = 默认第一个分区（与 model.ts 的 effective 同口径）；内置视图不匹配任何分区
function focusedNs(prefs: Partial<Prefs>): SidebarNs | undefined {
  const list: SidebarNs[] = Array.isArray(prefs.namespaces) ? prefs.namespaces : [];
  const focus = String(prefs.focusNs || '');
  return list.find((n) => n.id === focus) || (focus ? undefined : list[0]);
}

export function isPinned(prefs: Partial<Prefs>, row: PinRow): boolean {
  const key = rowKey(row);
  if (!key) return false;
  if ((prefs.order || [])[0] !== key) return false;
  const focused = focusedNs(prefs);
  if (focused && focused.items.includes(key)) return focused.items[0] === key;
  return true;
}

export function pinPatch(prefs: Partial<Prefs>, row: PinRow): Partial<Prefs> {
  const key = rowKey(row);
  if (!key) return {};
  const order = [key, ...(prefs.order || []).filter((k) => k !== key)];
  const nsList: SidebarNs[] = Array.isArray(prefs.namespaces) ? prefs.namespaces : [];
  const focused = focusedNs(prefs);
  const memo: PinMemo = { orderIdx: (prefs.order || []).indexOf(key) };
  const pinPrev = { ...(prefs.pinPrev || {}) };
  if (!focused || !focused.items.includes(key)) {
    pinPrev[key] = memo;
    return { order, pinPrev };
  }
  memo.nsId = focused.id;
  memo.nsIdx = focused.items.indexOf(key);
  pinPrev[key] = memo;
  const namespaces = nsList.map((n) =>
    n.id === focused.id ? { ...n, items: [key, ...n.items.filter((k) => k !== key)] } : n
  );
  return { order, namespaces, pinPrev };
}

export function unpinPatch(prefs: Partial<Prefs>, row: PinRow): Partial<Prefs> {
  const key = rowKey(row);
  if (!key) return {};
  const pinPrev = { ...(prefs.pinPrev || {}) };
  const memo = pinPrev[key];
  delete pinPrev[key];

  const order = (prefs.order || []).filter((k) => k !== key);
  if (memo && memo.orderIdx >= 0) {
    order.splice(Math.min(memo.orderIdx, order.length), 0, key);
  }

  const nsList: SidebarNs[] = Array.isArray(prefs.namespaces) ? prefs.namespaces : [];
  const focused = focusedNs(prefs);
  const patch: Partial<Prefs> = { order, pinPrev };
  if (!focused || !focused.items.includes(key)) return patch;

  // 优先还原到置顶时记下的分区与原位；没有记档（旧存盘数据）就退到末尾，不能让条目卡在首位
  const targetId = memo?.nsId && nsList.some((n) => n.id === memo.nsId && n.items.includes(key)) ? memo.nsId : focused.id;
  patch.namespaces = nsList.map((n) => {
    if (n.id !== targetId) return n;
    const items = n.items.filter((k) => k !== key);
    if (memo && memo.nsIdx != null && memo.nsIdx >= 0) items.splice(Math.min(memo.nsIdx, items.length), 0, key);
    else items.push(key);
    return { ...n, items };
  });
  return patch;
}

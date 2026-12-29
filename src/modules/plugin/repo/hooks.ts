// 插件 hook UI 点位的显隐配置：settings 表 `plugin.hiddenHooks`（{ [pluginId]: string[] }）。
//
// 只存「被隐藏的 key」；缺省 = 全部显示。点位 key 形如 sidebar:manage / dock:requirements /
// toolbar:claim / pretask:ref，由宿主在读取注册表 / 声明时拼出来。
import { readSettingRaw, writeSettingRaw } from '../../../core/db/settings.js';
import { badInput } from '../../../core/errors.js';
import { db, txw } from './db.js';
import type { DbApi } from '../../../core/db/driver.js';

const KEY = 'plugin.hiddenHooks';
const HOOK_RE = /^(?:sidebar|dock|toolbar|pretask):[A-Za-z0-9][\w-]{0,99}$/;
export const HOOK_LOCAL_ID_RE = /^[A-Za-z0-9][\w-]{0,99}$/;
const MAX_HIDDEN_PER_PLUGIN = 200;

/** 归一化：非对象 / 非法 key 直接丢弃，脏数据不炸读取。 */
function normalize(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [pluginId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!pluginId || !Array.isArray(value)) continue;
    const seen = new Set<string>();
    for (const item of value) {
      const key = String(item ?? '').trim();
      if (!HOOK_RE.test(key) || seen.has(key)) continue;
      seen.add(key);
      if (seen.size >= MAX_HIDDEN_PER_PLUGIN) break;
    }
    if (seen.size) out[pluginId] = [...seen].sort();
  }
  return out;
}

export function allHiddenHooks(conn: DbApi = db()): Record<string, string[]> {
  return normalize(readSettingRaw(conn, KEY));
}

export function hiddenHooksOf(pluginId: string, conn: DbApi = db()): string[] {
  return allHiddenHooks(conn)[pluginId] || [];
}

/** 设置一个 hook 点位的显隐；返回该插件最新的隐藏列表。 */
export function setHiddenHook(pluginId: string, hook: string, visible: boolean): string[] {
  const id = String(pluginId || '').trim();
  const key = String(hook || '').trim();
  if (!id) throw badInput('需要插件 id');
  if (!HOOK_RE.test(key)) throw badInput(`非法 hook 点位：${hook}`);
  return txw((conn) => {
    const map = allHiddenHooks(conn);
    const set = new Set(map[id] || []);
    if (visible) set.delete(key);
    else set.add(key);
    if (set.size) map[id] = [...set].sort();
    else delete map[id];
    writeSettingRaw(conn, KEY, map);
    return map[id] || [];
  });
}

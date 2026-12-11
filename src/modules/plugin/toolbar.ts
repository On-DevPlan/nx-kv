// 插件工具区动作（第三生命周期点 toolbar）的宿主聚合。
//
// 插件只声明纯数据（id / label / description / icon / scopes / rpc）；
// 宿主负责：
//   ① 只聚合已启用且激活成功的插件（与 entries / gettask / candidates 同口径）；
//   ② 校验声明（非法 → 跳过该插件的条目并记 warning，不让整次请求失败）；
//   ③ 拼宿主唯一键 `<pluginId>:<localId>` 并排序。
//
// 宿主不认识具体插件：动作项自带 pluginId 与 rpc，前端点它时回宿主调插件的 rpc。
import type { PluginToolbarAction, PretaskContext } from '@nx-kv/plugin-sdk';
import { enabledPlugins } from './host.js';

/** 宿主聚合后的一项（前端直接消费）。 */
export interface HostToolbarAction {
  /** 宿主唯一键：`<pluginId>:<localId>`。 */
  id: string;
  pluginId: string;
  pluginName: string;
  label: string;
  description: string;
  icon: string;
  /** 出现的工具区：topic = dir/group 主题页，task = 任务编辑页。 */
  scopes: Array<'topic' | 'task'>;
  /** 点击后宿主调用的插件 rpc 方法名。 */
  rpc: string;
}

const SCOPES = ['topic', 'task'] as const;

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

/** 一条声明是否合法；不合法返回原因（由调用方记 warning）。 */
function invalidReason(raw: PluginToolbarAction): string {
  if (!raw || typeof raw !== 'object') return '动作不是对象';
  const id = String(raw.id || '').trim();
  if (!id) return '动作缺少 id';
  if (id.includes(':')) return `动作 id 非法「${id}」（不能含冒号，宿主用 <pluginId>:<localId> 拼键）`;
  if (!String(raw.label || '').trim()) return `动作 ${id} 缺少 label`;
  if (!String(raw.rpc || '').trim()) return `动作 ${id} 缺少 rpc`;
  if (!Array.isArray(raw.scopes)) return `动作 ${id} 的 scopes 不是数组`;
  const scopes = raw.scopes.filter((s): s is 'topic' | 'task' => SCOPES.includes(s as 'topic' | 'task'));
  if (!scopes.length) return `动作 ${id} 没有合法 scope（允许 ${SCOPES.join(' / ')}）`;
  return '';
}

/**
 * 聚合全部已启用插件的 toolbar 声明。
 * 声明与具体页面无关（ctx 可以为空）——按页面过滤是前端的事。
 */
export async function listToolbarActions(
  ctx: PretaskContext = {},
): Promise<{ actions: HostToolbarAction[]; warnings: string[] }> {
  const { handles, warnings } = await enabledPlugins(ctx);
  const collected: (HostToolbarAction & { pluginOrder: number })[] = [];

  for (const { plugin, ctx: pluginCtx } of handles) {
    if (typeof plugin.toolbar !== 'function') continue;
    let list: PluginToolbarAction[] = [];
    try {
      list = await plugin.toolbar(pluginCtx);
    } catch (e) {
      warnings.push(`${plugin.id}: toolbar 声明失败——${msgOf(e)}`);
      continue;
    }
    const rows: HostToolbarAction[] = [];
    let bad = '';
    for (const raw of Array.isArray(list) ? list : []) {
      const reason = invalidReason(raw);
      if (reason) {
        bad = reason;
        break;
      }
      const localId = String(raw.id).trim();
      rows.push({
        id: `${plugin.id}:${localId}`,
        pluginId: plugin.id,
        pluginName: plugin.name,
        label: String(raw.label).trim(),
        description: String(raw.description || ''),
        icon: String(raw.icon || ''),
        scopes: raw.scopes.filter((s): s is 'topic' | 'task' => SCOPES.includes(s as 'topic' | 'task')),
        rpc: String(raw.rpc).trim(),
      });
    }
    // 一条不合法 → 整份声明作废（该插件的条目全跳过），只记一条 warning。
    if (bad) {
      warnings.push(`${plugin.id}: toolbar 声明非法——${bad}`);
      continue;
    }
    for (const row of rows) {
      collected.push({ ...row, pluginOrder: Number(plugin.order) || 100 });
    }
  }

  collected.sort(
    (a, b) =>
      a.pluginOrder - b.pluginOrder ||
      a.pluginId.localeCompare(b.pluginId) ||
      a.id.localeCompare(b.id),
  );
  const actions = collected.map(({ pluginOrder: _p, ...rest }) => rest);
  return { actions, warnings };
}

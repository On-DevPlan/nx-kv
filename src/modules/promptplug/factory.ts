// promptplug 插件工厂：按**时机链**构造插件 + 字段目录 + 白名单数据源（#152）。
//
// 单独成文件：actions/ 下的 action 经 _manifest.generated.ts 被 index.ts 装配，action
// 反向 import index.js 会形成 TDZ 回环——工厂是 actions 与 claim 共同的依赖终点。
//
// 依赖方向：claim 是唯一消费方——领域取数（readGroupContext / attachTemplateCtx /
// pendingQueueInfo / getloop 指令渲染）由宿主完成，以 `Supply` 交给插件；promptplug 不
// import 其他模块。
import type { AnyPromptPlugin } from '../../shared/prompt-plugin.js';
import type { PluginGroup, Supply } from './base.js';
import { ContextPlugin } from './plugins/context.js';
import { AttachmentPlugin } from './plugins/attachment.js';
import { ExtPlugin } from './plugins/ext.js';
import { GetloopPlugin } from './plugins/getloop.js';
import { AckPlugin } from './plugins/ack.js';
import { RoundReopenPlugin } from './plugins/round-reopen.js';
import { RoundCommentPlugin } from './plugins/round-comment.js';
import { RoundForkPlugin } from './plugins/round-fork.js';
import { LEGACY_ROUNDS_BUILTIN, LEGACY_ROUNDS_SEGMENT } from './plugins/rounds.js';
import { DoneguardPlugin } from './plugins/doneguard.js';
import { TimecheckPlugin } from './plugins/goalhint.js';
import { TimegoalPlugin } from './plugins/timecheck.js';
import { varScopeOf as varScopeOfFields } from '../../shared/prompt-plugin.js';
import { allPluginIds, groupPluginIds, pluginMeta } from './registry.js';
import { activeTemplateTextOf } from './template-store.js';
import { undeclaredTemplateVars } from '../../shared/prompt-plugin.js';

/** 交付插件构造所需的宿主取数（值或惰性函数；异步留给 HTTP 类取数）。 */
export interface DeliveryPluginDeps {
  groupCtx: Supply<unknown>;
  attach: Supply<unknown>;
  queueInfo: Supply<{ topic: string; count: number; list: { id: number; title: string }[] } | null>;
  enabled: Supply<boolean>;
  waitMinutes: Supply<number>;
}

/** 空 deps（只出声明面 / 预览占位时用）。 */
export const EMPTY_DEPS: DeliveryPluginDeps = {
  groupCtx: null,
  attach: null,
  queueInfo: null,
  enabled: false,
  waitMinutes: 0,
};

/** 正文覆盖（模板预览 / 测试）：id → 模板正文；不给就用类里的内置模板。 */
export type TemplateOverrides = Record<string, string | undefined>;

/**
 * 段改名后的旧段兼容：新段没有自定义时，沿用旧段那一份。
 * 旧段 `rounds` → 新段 `round.reopen`（轮次上下文按派生 kind 拆分后的同名继任者）。
 */
const LEGACY_SEGMENT: Record<string, string> = { 'round.reopen': LEGACY_ROUNDS_SEGMENT };

/** 按时机链构造插件（链内已按 order 升序）。 */
export function buildPlugins(
  group: PluginGroup,
  deps: Partial<DeliveryPluginDeps> = {},
  overrides: TemplateOverrides = {},
): AnyPromptPlugin[] {
  const d = { ...EMPTY_DEPS, ...deps };
  // 显式 overrides（预览/测试）> 用户启用模板（template-store）> 类内出厂（''）
  const text = (id: string): string => {
    // 显式 overrides（预览/测试）是开发者手写的，保持严格校验——#153 的
    // 「跨段引用启动期报错」契约不变。
    if (overrides[id] != null) return String(overrides[id]);
    let raw = activeTemplateTextOf(id);
    if (!raw) {
      // 旧段回落：新段没有自定义时用旧段的（比对基准 = 旧内置正文，
      // 用户只是复制内置没改过 → 仍跟随新内置）。
      const legacy = LEGACY_SEGMENT[id];
      if (legacy) raw = activeTemplateTextOf(legacy, LEGACY_ROUNDS_BUILTIN);
    }
    if (!raw) return '';
    // #183 兜底：**用户层数据**（尤其历史模板）若仍引用本段没有的变量，装配前回退出厂内置模板
    // ——绝不让一条旧模板把整条提示词链抛成「读取失败」（设置页仍能看到用户模板原文）。
    const scope = varScopeOf(id);
    return undeclaredTemplateVars(raw, scope.allowedSegments, scope.fieldKeys).length ? '' : raw;
  };
  switch (group) {
    case 'get':
      return [
        new ContextPlugin(text('context'), { groupCtx: d.groupCtx }),
        new AttachmentPlugin(text('attachment'), { attach: d.attach }),
        // 轮次上下文按派生 kind 分三段：反馈轮 / 评论旁支 / 分支副本
        new RoundReopenPlugin(text('round.reopen')),
        new RoundCommentPlugin(text('round.comment')),
        new RoundForkPlugin(text('round.fork')),
        new ExtPlugin(text('ext'), { queueInfo: d.queueInfo }),
        new AckPlugin(text('ack')),
        new TimegoalPlugin(text('timegoal')),
        new GetloopPlugin(text('getloop'), { enabled: d.enabled, waitMinutes: d.waitMinutes }),
      ];
    case 'check':
      // #161 三段化：check 链只有这一个段（进度 + 每轮检查提醒）
      return [new TimecheckPlugin(text('timecheck'))];
    case 'done':
      return [new DoneguardPlugin(text('doneguard'))];
    default:
      throw new Error(`未知提示词时机：${String(group)}`);
  }
}

/** 全部时机的插件（注册表 / 设置页用；不取数）。 */
export function buildAllPlugins(overrides: TemplateOverrides = {}): AnyPromptPlugin[] {
  return [
    ...buildPlugins('get', {}, overrides),
    ...buildPlugins('check', {}, overrides),
    ...buildPlugins('done', {}, overrides),
  ];
}

export { deliveryCtxOf } from './plugins/context.js';

// ── 校验用的数据源 ─────────────────────────────────────────────────────

/** seed 段（宿主在 run 时传入的那份数据；每段都有一份，只读）。唯一真相在 shared。 */
export { SEED_SEGMENTS } from '../../shared/prompt-plugin.js';

/** 全部交付插件 id（按时机链 + 链内 order 的稳定序）。 */
export const PLUGIN_IDS: readonly string[] = Object.freeze(allPluginIds());

/** 某时机的链 id（按 order）。 */
export { groupPluginIds };

const fieldCache = new Map<string, { fields: string[]; top: string[] }>();

/** 某插件的字段目录：fields 全键 + 顶层段（从 dataSchema 派生，缓存）。 */
export function fieldCatalogOf(id: string): { fields: string[]; top: string[] } {
  const hit = fieldCache.get(id);
  if (hit) return hit;
  const p = pluginMeta(id);
  if (!p) throw new Error(`未知提示词插件：${id}`);
  const fields = p.schema.fields.map((f) => f.key);
  const top = [...new Set(fields.map((k) => k.split('.')[0]!.replace(/\[\]$/, '')))];
  const out = { fields, top };
  fieldCache.set(id, out);
  return out;
}

/**
 * 某一段可见的变量域（**不再有全局段集**）：seed ∪ 本段 dataSchema 顶层。
 * #153 起每段只看自己的数据（全局段集等于放行跨段耦合），白名单与运行期同域。
 */
export function varScopeOf(id: string): { allowedSegments: string[]; fieldKeys: string[] } {
  const p = pluginMeta(id);
  if (!p) throw new Error(`未知提示词插件：${id}`);
  return varScopeOfFields(id, p.schema.fields);
}

/** shared 的实现（assertPluginList 直接吃 fields，省一次查表）。 */
export { varScopeOf as varScopeOfFields };

/** 用户启用的模板正文（外部段 / 交付适配器用；'' = 跟随内置）。 */
export { activeTemplateTextOf };

/** 某插件当前生效的模板正文（#152：就是类里 templates[0]）。 */
export function activeTemplateOf(id: string): string {
  const p = pluginMeta(id);
  if (!p) throw new Error(`未知提示词插件：${id}`);
  return p.get();
}

/** 区块显示名（错误消息 / 设置页 tab 用）——从插件 label 派生，不写第二份。 */
export function blockLabelOf(id: string): string {
  const p = pluginMeta(id);
  if (!p) throw new Error(`未知提示词插件：${id}`);
  return p.label;
}

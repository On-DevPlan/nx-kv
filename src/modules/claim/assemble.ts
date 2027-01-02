// claim/assemble.ts —— 交付组装（assembleDelivery）：seed 构造 + 三链合并 + compose。
//
// 「一条交付提示词怎么拼出来」的**唯一实现**。宿主（claim/host.ts）完成领域取数
// （附件标注 / 时间目标起表 / 组上下文 / 队列余量）后，把数据装进 DeliveryHostData
// 交到这里；本文件不做任何 IO，也不 import 其他业务模块。
//
// 组装配方（平面扩展的键保护 / 三链合并 / coversBody 判定）属提示词域，
// 故归 promptplug 而非队列域；getloop 文案唯一真相是插件内置模板，
// 本文件只给 enabled 开关与分钟数。
import { reorderRoundsForDelivery } from '../../shared/links/text.js';
import { undeclaredTemplateVars, varScopeOf, type AnyPromptPlugin } from '../../shared/prompt-plugin.js';
import { compose, type RenderTraceEntry, type RenderWarning, type SegmentMeta } from '../promptplug/compose.js';
import { activeTemplateTextOf, buildPlugins } from '../promptplug/factory.js';
import type { GetTaskBlock } from '../plugin/gettask.js';

/** compose 的分段元信息（面板「这段是哪来的」的展示标签），交付组装的固定清单。 */
// 顺序按三链合并后的全局 order（context 10 → round 15 → attachment 20 →
// timecheck-oncheck 30 → timecheck-ondone 50 → ext 60 → timecheck-onget 65 → ack 70 → getloop 80）。
export const DELIVERY_SEGMENTS: SegmentMeta[] = [
  { id: 'context', label: '组 / 项目上下文（模板）', traceId: 'delivery' },
  { id: 'round' },
  { id: 'attachment', label: '附件段（清单 / 本地路径）', traceId: 'attach' },
  { id: 'timecheck-oncheck', label: '时间目标检查', traceId: 'timecheck-oncheck' },
  { id: 'timecheck-ondone', label: '完成门禁提示（timegoal）', traceId: 'timecheck-ondone' },
  { id: 'ext', label: '待领取队列（ext）', traceId: 'ext' },
  { id: 'timecheck-onget', label: '时间目标启动（介绍 / 每轮怎么做）', traceId: 'timecheck-onget' },
  { id: 'ack', label: 'ack 完成总结提示词', traceId: 'ack' },
  { id: 'getloop', label: '持续 get 指令（项目级）', traceId: 'getloop' },
];

// 平面扩展的**内建键保护名单**：外部参数（--param k=v）顶层直达 {{k}}，
// 但不许覆盖 seed 的内建键（ctx 形状是插件 dataSchema 白名单的前提）。
const SEED_PROTECTED_KEYS = ['task', 'rounds', 'goal', 'cwd', 'source', 'summary', 'name', 'repo', 'group', 'refRepos', 'groups', 'rt'];

/** 外部参数 → 平面扩展表（{{k}} 顶层直达；内建键被保护不被覆盖；{{params.k}} 永远可用）。 */
export function flatParamsOf(params?: Record<string, string>): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params || {})) {
    if (SEED_PROTECTED_KEYS.includes(k)) continue;
    flat[k] = v;
  }
  return flat;
}

/** 宿主取好的领域数据（取数细节见 claim/host.ts——本文件不做任何 IO）。 */
export interface DeliveryHostData {
  /** 标注后的任务行（id / text）；无任务 → null（指令段也照常渲染） */
  task: any | null;
  /** 附件段 ctx（attachTemplateCtx 产物）；无附件 → null */
  attachCtx: any | null;
  /** 轮次上下文（chainBrief 产物）：第 1 轮或读不到 → null；kind 决定模板走哪条分支。 */
  roundCtx?: {
    round: number;
    kind?: string;
    parent: { id: number; round: number; title: string; summary: string; text: string } | null;
    /** 以 root 为根、含所有旁支的整棵谱系树；current 标本轮 */
    root: {
      id: number;
      round: number;
      title: string;
      kind?: string;
      current?: boolean;
      children?: unknown[];
    } | null;
    /** root 谱系树的缩进文本；老宿主可缺省，模板退回 root→parent→本轮 线性链 */
    rootText?: string;
    /** root → parent 正序的整链原文（不含本轮）；turnNo = 该轮轮次（避开内置 helper round 撞名）；老宿主可缺省 */
    chain?: { id: number; turnNo: number; text: string; summary?: string }[];
  } | null;
  /** 最终 goal ctx（enrichGoalTiming + 任务级/目录级合并后）；无目标 → null */
  goalCtx: any | null;
  /** 组上下文（readGroupContext 产物）；非组任务 → null */
  groupCtx: any | null;
  /** 队列余量（pendingQueueInfo 产物，count>0 才给）；null → ext 段不出 */
  queueInfo: { topic: string; count: number; list: { id: number; title: string }[] } | null;
  /** 项目级「持续 get」开关（宿主从 waitgoal 配置读出）；false = 段不出 */
  getLoopEnabled?: boolean;
  /** 项目级阻塞窗口（分钟）：进 getloop 模板 ctx */
  getLoopWaitMinutes?: number;
  /** 外部参数（--param k=v 解析产物）：{{params.k}} + 平面扩展 {{k}} */
  params?: Record<string, string>;
  /** 运行时变量对象（prompt-plug-hook 插件给；模板用 {{rt.xxx}} 取；缺省 {}） */
  rt?: Record<string, unknown>;
  /** seed 原样透传的上下文键（保持 unknown：宿主传什么 seed 就是什么） */
  source?: unknown;
  summary?: unknown;
  cwd?: unknown;
  name?: unknown;
  /** 宿主侧告警（如 ext 读取失败），并入 renderWarnings（排在本文件告警之后） */
  hostWarnings?: RenderWarning[];
  /** 逐段来源追踪（面板预览用；真实领取不传） */
  trace?: RenderTraceEntry[];
  /**
   * gettask 插件区块（插件宿主按任务取好数据；本文件只负责套模板与拼链）。
   * 空/缺省 = 没有插件区块。单项失败降级为 warning，不阻断整次交付。
   */
  gettaskBlocks?: readonly GetTaskBlock[];
}

/**
 * 把一个 gettask 区块适配成 compose 认的插件段：group 固定 get，排在全部内置 get 段之后。
 * 用户模板（设置页覆盖）优先；引用了未声明变量时回退出厂模板（与 factory 同口径）。
 */
function gettaskPluginOf(
  block: GetTaskBlock,
  index: number,
  warnings: RenderWarning[],
): AnyPromptPlugin | null {
  const builtin = String(block.template || '');
  let template = activeTemplateTextOf(block.segment, builtin);
  const scope = varScopeOf(block.segment, block.fields);
  if (template && undeclaredTemplateVars(template, scope.allowedSegments, scope.fieldKeys).length) {
    warnings.push({
      block: block.segment,
      label: block.label,
      message: '用户模板引用了本段没有的变量，已回退插件内置模板',
    });
    template = '';
  }
  const text = template || builtin;
  if (!text.trim()) {
    warnings.push({ block: block.segment, label: block.label, message: '插件模板为空，已跳过该区块' });
    return null;
  }
  return {
    id: block.segment,
    order: 200 + index,
    group: 'get',
    tag: block.tag,
    label: block.label,
    templates: [{ id: 'builtin', name: '插件内置', text: builtin }],
    schema: { fields: block.fields, blank: null },
    get(as?: 'data'): any {
      return as === 'data' ? Promise.resolve(block.data) : text;
    },
  };
}

export interface AssembledDelivery {
  /** 拼好的完整指令；空串 = 没有任何段输出（宿主按「只回任务」降级） */
  instruction: string;
  /** 渲染结果含任务正文 → 指令自包含（服务端判定，CLI 不做子串猜测） */
  coversBody: boolean;
  /** 渲染告警（段渲染失败但交付继续的口径），已并宿主告警 */
  renderWarnings: RenderWarning[];
}

/**
 * 组装一次交付提示词。**单一路径**：所有段落（上下文 / 附件 / 时间目标 / ack /
 * 持续 get / done 门禁）合并成一条 instruction；task.text 始终是库存原文，
 * 绝不把系统提示词拼进正文。
 *
 * 交付一次给全三条链（get → check → done，合并后按各段 order 全局排序）：
 * check（时间目标）与 done（完成门禁）没有独立的注入点——它们本来就是
 * 「领取时告诉 agent 每轮怎么检查、什么时候才能收口」，等 agent 真去 done 再给
 * 已经晚了；三者链内都是条件渲染，无数据即不出段。
 */
export async function assembleDelivery(host: DeliveryHostData): Promise<AssembledDelivery> {
  const {
    task,
    attachCtx: attach,
    goalCtx: goal,
    groupCtx,
    queueInfo,
    getLoopEnabled = false,
    getLoopWaitMinutes = 0,
    params,
    rt,
    trace,
  } = host;
  const renderWarnings: RenderWarning[] = [];

  const flat = flatParamsOf(params);
  const seedTaskText = task ? reorderRoundsForDelivery(String(task.text || '')) : '';
  const seedCtx: Record<string, any> = {
    task: task
      ? {
          id: task.id,
          text: seedTaskText,
          // 轮次交给 rounds 段：第 1 轮（原始任务）不出段，反馈派生的轮次说明历史去哪查
          ...(Number(task.round) > 0 ? { round: Number(task.round) } : {}),
        }
      : null,
    // 轮次上下文（一跳展开）：round 段渲染它；null = 只有命令指引（老行为）
    rounds: host.roundCtx || null,
    goal: goal ?? null,
    source: host.source || '',
    summary: host.summary || '',
    cwd: host.cwd || '',
    name: host.name || '',
    params: { ...(params || {}) },
    rt: rt && typeof rt === 'object' ? rt : {},
    ...flat,
  };

  // gettask 插件区块排在 get 链末尾（order 200+）：内置段先讲规则，插件补充业务数据。
  const gettaskPlugins = (host.gettaskBlocks || [])
    .map((b, i) => gettaskPluginOf(b, i, renderWarnings))
    .filter((p): p is AnyPromptPlugin => !!p);
  const plugins = [
    ...buildPlugins('get', {
      groupCtx: () => groupCtx,
      attach: () => attach,
      queueInfo: () => queueInfo,
      enabled: () => !!getLoopEnabled,
      waitMinutes: () => Number(getLoopWaitMinutes) || 0,
    }),
    ...buildPlugins('check'),
    ...buildPlugins('done'),
    ...gettaskPlugins,
  ];
  const full = await compose({
    plugins,
    groups: ['get', 'check', 'done'],
    seed: seedCtx,
    trace,
    segments: DELIVERY_SEGMENTS,
  });
  // coversBody = 渲染结果真的含任务正文（instruction 自包含），不是「模板里写了 {{task.text}}」：
  // 条件段（timecheck-oncheck 只在有 goal 时出）里引用了正文，静态看模板会把没时间目标的
  // 普通任务也算成自包含，deliveryBodyText 就会把正文块替掉 → 正文从 get 输出里消失。
  return {
    instruction: full,
    coversBody: !!seedTaskText && full.includes(seedTaskText),
    renderWarnings: [...renderWarnings, ...(host.hostWarnings || [])],
  };
}

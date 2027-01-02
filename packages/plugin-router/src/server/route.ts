// 路由决策：节点来自插件库（repo 级可增删改），策略决定用谁选。
//
// 三种策略：
//   rule   —— 纯确定性规则（兜底，永远可用）：到点→收口；连续自测→外部节点；
//             过 30% 却无新提交→独立评审；其余按轮次轮转（见 ruleDecision 注释）。
//   jev    —— jevmodel.org 的 systemOne 协议（POST /v1/systemone，Bearer key）：
//             一个 choice 问题，criteria 就是候选节点，取 probabilities 最大的。
//   openai —— OpenAI 兼容 /chat/completions：把节点清单交给模型，要求只回一个节点 key。
//
// 模型适配器返回「决策 + 耗时 + 失败原因」：失败原因落决策流水（model_error），
// 否则线上只能看到 route 变了、不知道模型那一步怎么了。任何失败 → decision=null，
// 调用方回落 ruleDecision——check 不能因为模型不可用而坏。
import type { PromptHookEvent } from '@nx-kv/plugin-sdk';
import type { RouterNode } from './nodes.js';
import type { RouterSettings } from './storage.js';

export interface RouteDecision {
  /** 节点 key（写进 rt.route.id，也进决策流水） */
  route: string;
  reason: string;
  directive: string;
  forbid: string[];
  prompt: string;
  source: 'rule' | 'jev' | 'openai';
}

/** 自报 summary 里出现这些词 → 视为「自测 / 跑门禁」产出。 */
const SELF_TEST_RE = /(单测|测试|tsc|eslint|smoke|门禁|回归|自测|用例)/i;

function kindOf(node: RouterNode): Exclude<RouterNode['kind'], 'auto'> {
  if (node.kind !== 'auto') return node.kind;
  if (/consolidat|收口|wrap[-_]?up/i.test(node.key)) return 'consolidate';
  if (/review|research|walkthrough|probe/i.test(node.key)) return 'external';
  return 'internal';
}

function poolOf(nodes: RouterNode[], kind: Exclude<RouterNode['kind'], 'auto'>): RouterNode[] {
  return nodes.filter((n) => n.enabled && kindOf(n) === kind);
}

function pickDifferent(pool: RouterNode[], prev: string | null, count: number): RouterNode {
  const filtered = pool.filter((n) => n.key !== prev);
  const list = filtered.length ? filtered : pool;
  return list[Math.max(0, count - 1) % list.length]!;
}

function buildDecision(node: RouterNode, reason: string, source: RouteDecision['source']): RouteDecision {
  const lines = [`【本轮路由：${node.label}（${node.key}）】`, node.directive || node.description || node.label];
  if (node.prompt.trim()) lines.push(node.prompt.trim());
  const forbid = [...node.forbid];
  if (kindOf(node) === 'external' && !forbid.some((f) => f.includes('自测'))) {
    forbid.push('不要用"自测全绿"作为本轮唯一产出');
  }
  if (forbid.length) {
    lines.push('本轮禁止：');
    for (const f of forbid) lines.push(`- ${f}`);
  }
  return { route: node.key, reason, directive: node.directive, forbid, prompt: lines.join('\n'), source };
}

/**
 * 确定性规则（无模型也能工作）。判定顺序（第一条命中即返回）：
 *   ① 已到点 → 收口节点（kind=consolidate 的第一个）；
 *   ② 最近两轮 summary 都在说测试/门禁 → 换一个外部节点（避开上一轮）；
 *   ③ 上一轮给的是外部节点、但本轮 summary 仍是自测口径 → 再换一个外部节点；
 *   ④ 已过 30% 且工作区无新提交/变更 → 优先 review 类外部节点；
 *   ⑤ 其余 → 在非收口节点里按 check 次数轮转（先剔除上一轮选过的）。
 *
 * 注意：轮转**不是**「按顺序依次返回节点」——是 (check 次数 - 1) 对候选池取模，
 * 且候选池先剔掉上一轮那个，所以只保证「连续两轮不撞同一个」，顺序由池子长度决定。
 */
export function ruleDecision(event: PromptHookEvent, nodes: RouterNode[], prevRoute: string | null): RouteDecision | null {
  const enabled = nodes.filter((n) => n.enabled);
  // 全禁用 = 用户显式关闭路由：不编造一个节点，返回 null 由调用方不注入 rt。
  if (!enabled.length) return null;
  const goal = event.goal || ({} as NonNullable<PromptHookEvent['goal']>);
  const check = event.check || null;
  const history = Array.isArray(check?.history) ? check.history : [];
  const count = Number(check?.count) || history.length + 1;

  const consolidate = poolOf(enabled, 'consolidate');
  if (goal.reached && consolidate.length) {
    return buildDecision(consolidate[0]!, '已到点：收口与最终评审', 'rule');
  }

  const lastTwo = history.slice(-2).map((h) => String(h.summary || ''));
  const summarySelfTest = lastTwo.length === 2 && lastTwo.every((s) => SELF_TEST_RE.test(s));
  const currentSelfTest = SELF_TEST_RE.test(String(check?.summary || ''));
  const external = poolOf(enabled, 'external');
  if (summarySelfTest && external.length) {
    return buildDecision(pickDifferent(external, prevRoute, count), '最近两轮都在自测/跑门禁，没有外部证据——强制切外部节点', 'rule');
  }
  const prevIsExternal = !!prevRoute && external.some((n) => n.key === prevRoute);
  if (currentSelfTest && prevIsExternal && external.length) {
    return buildDecision(pickDifferent(external, prevRoute, count), '上一轮给的是外部节点，但本轮总结仍是自测口径——换一个外部节点继续', 'rule');
  }

  const percent = goal.durationSec > 0 ? (goal.elapsedSec / goal.durationSec) * 100 : 0;
  if (percent >= 30 && external.length) {
    const commits = event.evidence?.commits?.length || 0;
    const changed = event.evidence?.changedFiles?.length || 0;
    if (commits === 0 && changed === 0) {
      const review = external.find((n) => /review/i.test(n.key)) || external[0]!;
      return buildDecision(review, '已过 30% 但工作区没有新提交/变更——让外部节点找问题', 'rule');
    }
  }

  const rotatePool = enabled.filter((n) => kindOf(n) !== 'consolidate');
  const pool = rotatePool.length ? rotatePool : enabled;
  return buildDecision(pickDifferent(pool, prevRoute, count), '按轮次轮转不同节点，避免重复同一张菜单', 'rule');
}

// ─── 模型适配器（Jev systemOne / OpenAI 兼容）────────────────────────────────

/** 上一轮决策之后「实际发生了什么」（下一轮开始时由宿主回写，进模型输入与决策流水）。 */
export interface PrevOutcome {
  /** 证据有没有动（HEAD 变了 / 变更文件数变了） */
  progressed: boolean;
  /** 下一轮自报 summary（截断） */
  nextSummary?: string;
  /** 决策之后新增的提交数 */
  newCommits?: number;
}

interface ModelOutcome {
  decision: RouteDecision | null;
  error: string;
}

interface JevAnswer {
  probabilities?: Record<string, unknown>;
}

function normalizeBaseUrl(raw: string, strategy: 'jev' | 'openai'): string {
  const base = String(raw || '').trim().replace(/\/+$/, '');
  if (base) return base;
  return strategy === 'jev' ? 'https://jevmodel.org' : 'https://api.openai.com/v1';
}

function criteriaOf(nodes: RouterNode[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of nodes) {
    const desc = n.description || n.label;
    out[n.key] = `${n.label} —— ${desc}`.slice(0, 300);
  }
  return out;
}

/** 给模型看的输入摘要：进度 / 本轮自报产出 / 上一轮结果 / 工作区证据。 */
export function instructionsOf(event: PromptHookEvent, prevOutcome?: PrevOutcome | null): string {
  const goal = event.goal || ({} as NonNullable<PromptHookEvent['goal']>);
  const percent = goal.durationSec > 0 ? Math.round((goal.elapsedSec / goal.durationSec) * 100) : 0;
  const last = (event.check?.history || []).slice(-2).map((h) => h.summary).filter(Boolean);
  const outcomeLine = prevOutcome
    ? prevOutcome.progressed
      ? '上一轮之后有可验证的新产出（证据有变化）。'
      : '上一轮之后没有可验证的新产出（证据没变化）。'
    : '';
  return [
    '你在给一个正在带时间目标推进的开发任务选「本轮该做什么」。',
    `进度：已过 ${percent}%，剩余 ${goal.remainingSec ?? 0} 秒${goal.reached ? '（已到点，应选收口）' : ''}。`,
    `本轮自报产出：${String(event.check?.summary || '（无）').slice(0, 400)}`,
    last.length ? `前几轮产出：${last.map((s) => String(s).slice(0, 160)).join(' / ')}` : '',
    outcomeLine,
    '已知的工作区证据（宿主采集）：',
    `- HEAD：${event.evidence?.head || '（无提交）'}`,
    `- 期间提交数：${event.evidence?.commits?.length || 0}，变更文件数：${event.evidence?.changedFiles?.length || 0}`,
    '选择最能把任务往前推的一个候选；如果最近都在自测，优先选外部证据类；不要选和上一轮相同的。',
  ]
    .filter(Boolean)
    .join('\n');
}

async function jevOutcome(
  settings: RouterSettings,
  event: PromptHookEvent,
  nodes: RouterNode[],
  prev: string | null,
  prevOutcome: PrevOutcome | null,
): Promise<ModelOutcome> {
  if (!settings.apiKey) return { decision: null, error: 'missing apiKey（jev 策略需要 key）' };
  const base = normalizeBaseUrl(settings.baseUrl, 'jev');
  const model = settings.model || 'jev-small';
  const body = {
    state: instructionsOf(event, prevOutcome),
    model,
    questions: {
      route: {
        type: 'choice',
        instructions: `上一轮选的是 ${prev || '（无）'}。这一轮选哪个？`,
        criteria: criteriaOf(nodes),
      },
    },
  };
  const res = await fetch(`${base}/v1/systemone`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(settings.timeoutMs),
  });
  if (!res.ok) return { decision: null, error: `http ${res.status}` };
  const raw = (await res.json()) as { answers?: Record<string, JevAnswer> };
  const answer = raw?.answers?.route;
  const probs = answer?.probabilities && typeof answer.probabilities === 'object' ? answer.probabilities : null;
  if (!probs) return { decision: null, error: '响应缺少 answers.route.probabilities' };
  let best = '';
  let bestScore = -1;
  for (const n of nodes) {
    const score = Number((probs as Record<string, unknown>)[n.key]);
    if (Number.isFinite(score) && score > bestScore) {
      best = n.key;
      bestScore = score;
    }
  }
  const hit = nodes.find((n) => n.key === best);
  if (!hit) return { decision: null, error: `模型选的 route 不在候选里：${best || '（空）'}` };
  return {
    decision: buildDecision(hit, `Jev ${model} 选中（概率 ${(bestScore * 100).toFixed(0)}%）`, 'jev'),
    error: '',
  };
}

function parseRouteFromText(text: string, nodes: RouterNode[]): RouterNode | null {
  const byKey = new Map(nodes.map((n) => [n.key.toLowerCase(), n]));
  try {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
      const key = String(obj.route ?? obj.node ?? obj.id ?? '').toLowerCase();
      if (byKey.has(key)) return byKey.get(key)!;
    }
  } catch {
    /* 非 JSON：落回关键词匹配 */
  }
  const lower = text.toLowerCase();
  for (const n of nodes) if (lower.includes(n.key.toLowerCase())) return n;
  return null;
}

async function openaiOutcome(
  settings: RouterSettings,
  event: PromptHookEvent,
  nodes: RouterNode[],
  prev: string | null,
  prevOutcome: PrevOutcome | null,
): Promise<ModelOutcome> {
  const base = normalizeBaseUrl(settings.baseUrl, 'openai');
  const model = settings.model || 'gpt-4o-mini';
  const list = nodes.map((n) => `- ${n.key}：${n.label} —— ${(n.description || '').slice(0, 160)}`).join('\n');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}) },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: '你是阅读/开发任务的推进策略路由器。只回一个 JSON：{"route":"<key>"}，不要解释。' },
        { role: 'user', content: `${instructionsOf(event, prevOutcome)}\n上一轮：${prev || '（无）'}\n候选节点：\n${list}` },
      ],
    }),
    signal: AbortSignal.timeout(settings.timeoutMs),
  });
  if (!res.ok) return { decision: null, error: `http ${res.status}` };
  const raw = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = String(raw?.choices?.[0]?.message?.content || '');
  const hit = parseRouteFromText(text, nodes);
  if (!hit) return { decision: null, error: `无法从模型输出解析 route：${text.slice(0, 120) || '（空）'}` };
  return { decision: buildDecision(hit, `模型 ${model} 选中`, 'openai'), error: '' };
}

export interface ModelDecisionResult {
  decision: RouteDecision | null;
  /** 模型调用耗时（规则策略 / 未走模型 = 0） */
  latencyMs: number;
  /** 失败原因（空 = 成功或没走模型）；落决策流水的 model_error */
  error: string;
}

/**
 * 按策略决策；返回耗时与失败原因（失败原因落决策流水）。
 * rule 策略 / 模型失败 → decision=null，由调用方回落 ruleDecision。
 */
export async function modelDecision(
  settings: RouterSettings,
  event: PromptHookEvent,
  nodes: RouterNode[],
  prev: string | null,
  prevOutcome: PrevOutcome | null = null,
): Promise<ModelDecisionResult> {
  if (settings.strategy === 'rule') return { decision: null, latencyMs: 0, error: '' };
  const t0 = Date.now();
  try {
    const out =
      settings.strategy === 'jev'
        ? await jevOutcome(settings, event, nodes, prev, prevOutcome)
        : await openaiOutcome(settings, event, nodes, prev, prevOutcome);
    return { decision: out.decision, latencyMs: Date.now() - t0, error: out.error };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    const error = /timeout|aborted/i.test(msg) ? `timeout/aborted：${msg.slice(0, 160)}` : msg.slice(0, 240);
    return { decision: null, latencyMs: Date.now() - t0, error };
  }
}

// 路由决策：节点来自插件库（repo 级可增删改），策略决定用谁选。
//
// 三种策略：
//   rule   —— 纯确定性规则（兜底，永远可用）：连续自测 → 外部节点；无提交 → 独立评审；其余轮转。
//   jev    —— jevmodel.org 的 systemOne 协议（POST /v1/systemone，Bearer key）：
//             一个 choice 问题，criteria 就是候选节点，取 probabilities 最大的。
//   openai —— OpenAI 兼容 /chat/completions：把节点清单交给模型，要求只回一个节点 key。
//
// 任何模型错误/超时都返回 null，由调用方回落到 ruleDecision——check 不能因为模型不可用而坏。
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
 * 确定性规则（无模型也能工作）：
 *   到点 → 收口节点；最近两轮都在自测 → 换一个外部节点；过 30% 却无新提交 → 外部节点；
 *   其余按轮次轮转不同节点（避免连续两轮同一张菜单）。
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

// ─── Jev 适配器（systemOne choice）─────────────────────────────────────────

interface JevAnswer {
  probabilities?: Record<string, unknown>;
  label?: unknown;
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

function instructionsOf(event: PromptHookEvent): string {
  const goal = event.goal || ({} as NonNullable<PromptHookEvent['goal']>);
  const percent = goal.durationSec > 0 ? Math.round((goal.elapsedSec / goal.durationSec) * 100) : 0;
  const last = (event.check?.history || []).slice(-2).map((h) => h.summary).filter(Boolean);
  return [
    '你在给一个正在带时间目标推进的开发任务选「本轮该做什么」。',
    `进度：已过 ${percent}%，剩余 ${goal.remainingSec ?? 0} 秒${goal.reached ? '（已到点，应选收口）' : ''}。`,
    `本轮自报产出：${String(event.check?.summary || '（无）').slice(0, 400)}`,
    last.length ? `前几轮产出：${last.map((s) => String(s).slice(0, 160)).join(' / ')}` : '',
    '已知的工作区证据（宿主采集）：',
    `- HEAD：${event.evidence?.head || '（无提交）'}`,
    `- 期间提交数：${event.evidence?.commits?.length || 0}，变更文件数：${event.evidence?.changedFiles?.length || 0}`,
    '选择最能把任务往前推的一个候选；如果最近都在自测，优先选外部证据类；不要选和上一轮相同的。',
  ]
    .filter(Boolean)
    .join('\n');
}

async function jevDecision(settings: RouterSettings, event: PromptHookEvent, nodes: RouterNode[], prev: string | null): Promise<RouteDecision | null> {
  const base = normalizeBaseUrl(settings.baseUrl, 'jev');
  const model = settings.model || 'jev-small';
  const body = {
    state: instructionsOf(event),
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
  if (!res.ok) return null;
  const raw = (await res.json()) as { answers?: Record<string, JevAnswer> };
  const answer = raw?.answers?.route;
  const probs = answer?.probabilities && typeof answer.probabilities === 'object' ? answer.probabilities : {};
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
  if (!hit) return null;
  return buildDecision(hit, `Jev ${model} 选中（概率 ${(bestScore * 100).toFixed(0)}%）`, 'jev');
}

// ─── OpenAI 兼容适配器（chat/completions）────────────────────────────────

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
  for (const n of nodes) if (lower.includes(`"${n.key.toLowerCase()}"`) || lower.includes(n.key.toLowerCase())) return n;
  return null;
}

async function openaiDecision(settings: RouterSettings, event: PromptHookEvent, nodes: RouterNode[], prev: string | null): Promise<RouteDecision | null> {
  const base = normalizeBaseUrl(settings.baseUrl, 'openai');
  const model = settings.model || 'gpt-4o-mini';
  const list = nodes
    .map((n) => `- ${n.key}：${n.label} —— ${(n.description || '').slice(0, 160)}`)
    .join('\n');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}) },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: '你是阅读/开发任务的推进策略路由器。只回一个 JSON：{"route":"<key>"}，不要解释。' },
        { role: 'user', content: `${instructionsOf(event)}\n上一轮：${prev || '（无）'}\n候选节点：\n${list}` },
      ],
    }),
    signal: AbortSignal.timeout(settings.timeoutMs),
  });
  if (!res.ok) return null;
  const raw = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = String(raw?.choices?.[0]?.message?.content || '');
  const hit = parseRouteFromText(text, nodes);
  if (!hit) return null;
  return buildDecision(hit, `模型 ${model} 选中`, 'openai');
}

/** 按策略决策；模型失败/未配置 → null（调用方回落 ruleDecision）。 */
export async function modelDecision(
  settings: RouterSettings,
  event: PromptHookEvent,
  nodes: RouterNode[],
  prev: string | null,
): Promise<RouteDecision | null> {
  try {
    if (settings.strategy === 'jev') {
      if (!settings.apiKey) return null;
      return await jevDecision(settings, event, nodes, prev);
    }
    if (settings.strategy === 'openai') return await openaiDecision(settings, event, nodes, prev);
    return null;
  } catch {
    return null;
  }
}

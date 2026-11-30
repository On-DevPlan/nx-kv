// 反馈正文信封（feedback envelope）——**唯一的写入口径**。
//
// 历史包袱：2026-11 之前反馈正文是「历史前置 + 本轮追加在末尾」，每轮把上一轮
// 整篇正文再拷一份（O(N²)），并且交付前还要 reorderRoundsForDelivery 倒序重排，
// 于是「人改的正文」和「agent 读的正文」是两个形态。重构后只保留一个形态：
//
//   # <本轮反馈首句>
//
//   > 锚定：
//   > <划选原文，可选>
//
//   <本轮反馈全文>
//
//   <nxkv.plugin.feedback task="12" round="2" kind="reopen"/>
//
// 三条不变量：
//   1. 本轮内容在**最前**（标题之后），历史不再拷进正文；
//   2. 历史只用**任务号引用**（自闭合标签），正文因此与轮数无关，不随轮次膨胀；
//   3. 存什么就交付什么——领取时由交付层把引用展开成带内容的
//      `<nxkv.plugin.feedback …>…</nxkv.plugin.feedback>` 块，正文本身不再重排。
//
// 纯函数、零依赖：服务端（localtask/reopen）、前端（面板）、迁移脚本共用这一份。

/** 引用块标签名（与 promptplug 的 `nxkv.plugin.<id>.<tag>` 同一套词表）。 */
export const FEEDBACK_REF_TAG = 'nxkv.plugin.feedback';

/** 派生标题的最大长度（与 titleFromMd 的 48 字对齐）。 */
const MAX_TITLE = 48;

/** 反馈的派生意图：返工（取代父任务）/ 旁支批注（父任务保持活着）。 */
export type FeedbackKind = 'reopen' | 'comment';

/** 一条历史引用（指向父任务）。 */
export interface FeedbackRef {
  /** 父任务地址：同队列裸数字（"12"），跨队列写绝对引用（"repo-key:12"）。 */
  task: string;
  /** 本轮轮次号 = 父任务 round + 1；0 表示未知（老数据）。 */
  round: number;
  kind: FeedbackKind;
}

/** 引用行解析结果（带在正文里的行号，便于 UI 定位）。 */
export interface FeedbackRefHit extends FeedbackRef {
  line: number;
}

const REF_LINE_RE = /^<\s*nxkv\.plugin\.feedback\b([^>]*)>$/;
const ATTR_RE = /([a-zA-Z][\w-]*)\s*=\s*"([^"]*)"/g;

/** 校验/归一父任务地址：只接受 `12` 或 `key:12`，其余一律空串。 */
export function normalizeTaskRef(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const m = s.match(/^([A-Za-z0-9_./-]+:)?(\d+)$/);
  if (!m) return '';
  return `${m[1] ?? ''}${m[2]}`;
}

/** 父任务地址的裸编号（"repo-key:12" → 12；解析失败 0）。 */
export function taskSeqOf(ref: string): number {
  const m = String(ref ?? '').trim().match(/(\d+)$/);
  return m ? Number(m[1]) : 0;
}

/** 父任务地址的队列 key（同队列裸数字 → 空串）。 */
export function taskKeyOf(ref: string): string {
  const s = String(ref ?? '').trim();
  const i = s.lastIndexOf(':');
  return i > 0 ? s.slice(0, i) : '';
}

/**
 * 生成引用行（自闭合标签）。
 * 无 task → 空串（首轮任务不写引用块）。
 */
export function feedbackRefLine(ref: Partial<FeedbackRef> | null | undefined): string {
  const task = normalizeTaskRef(ref?.task);
  if (!task) return '';
  const round = Number(ref?.round) || 0;
  const kind: FeedbackKind = ref?.kind === 'comment' ? 'comment' : 'reopen';
  const attrs = [`task="${task}"`];
  if (round > 0) attrs.push(`round="${round}"`);
  attrs.push(`kind="${kind}"`);
  return `<${FEEDBACK_REF_TAG} ${attrs.join(' ')}/>`;
}

/** 解析一行引用标签；不是引用行 / 缺 task 返回 null。 */
export function parseFeedbackRef(line: unknown): FeedbackRef | null {
  const s = String(line ?? '').trim();
  const m = s.match(REF_LINE_RE);
  if (!m) return null;
  const attrs: Record<string, string> = {};
  for (const hit of (m[1] ?? '').matchAll(ATTR_RE)) attrs[hit[1] ?? ''] = hit[2] ?? '';
  const task = normalizeTaskRef(attrs.task);
  if (!task) return null;
  return {
    task,
    round: Number(attrs.round) || 0,
    kind: attrs.kind === 'comment' ? 'comment' : 'reopen',
  };
}

/** 正文里所有引用行（正常只有一个；多个说明正文被手工拼过，保留全部供诊断）。 */
export function feedbackRefsIn(text: unknown): FeedbackRefHit[] {
  const out: FeedbackRefHit[] = [];
  const lines = String(text ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const ref = parseFeedbackRef(lines[i]);
    if (ref) out.push({ ...ref, line: i });
  }
  return out;
}

/** 最近的（最后一条）引用；没有返回 null。链式派生时以它为准。 */
export function lastFeedbackRef(text: unknown): FeedbackRef | null {
  const all = feedbackRefsIn(text);
  return all.length ? (all[all.length - 1] ?? null) : null;
}

/** 剥掉正文里的引用行（取"本轮内容"、做正文对比时用）。 */
export function stripFeedbackRefs(text: unknown): string {
  return String(text ?? '')
    .split('\n')
    .filter((l) => !parseFeedbackRef(l))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 划选原文 → 锚定引用块（`> 锚定：` 后逐行 `>`）。空白返回空串。 */
export function quoteBlock(quote: unknown): string {
  const q = String(quote ?? '').trim();
  if (!q) return '';
  return `> 锚定：\n> ${q.replace(/\n/g, '\n> ')}`;
}

/** 取一段文本的"可作标题"首行：优先一级标题，其次首个非空行；剥记号后截断到 48 字。 */
export function firstLineOf(text: unknown): string {
  const lines = String(text ?? '').split('\n');
  const cut = (s: string): string => (s.length > MAX_TITLE ? `${s.slice(0, MAX_TITLE)}…` : s);
  // 一级标题最可靠：任务正文的标题行就是它（避免把 frontmatter 的 `---` 当标题）
  for (const raw of lines) {
    const m = raw.match(/^\s{0,3}#\s+(.+?)\s*#*\s*$/);
    if (m && m[1]) return cut(m[1].trim());
  }
  for (const raw of lines) {
    const line = raw
      .replace(/^\s*#{1,6}\s*/, '')
      .replace(/^\s*>\s*/, '')
      .replace(/\*\*/g, '')
      .trim();
    if (!line || /^([-*_]\s*){3,}$/.test(line)) continue;
    return cut(line);
  }
  return '';
}

/**
 * 本轮反馈的标题：
 *   1. 显式 title 优先；
 *   2. 反馈首行（用户写在最前面的那句就是本轮要什么）；
 *   3. 兜底父任务标题 / "任务"。
 */
export function feedbackTitleOf(feedback: unknown, explicit?: unknown, fallback?: unknown): string {
  const t = String(explicit ?? '').trim();
  if (t) return t;
  const first = firstLineOf(feedback);
  if (first) return first;
  const f = String(fallback ?? '').trim();
  return f || '任务';
}

/** composeFeedbackText 的入参。 */
export interface ComposeFeedbackArgs {
  /** 本轮反馈正文（可空：只重开不改正文）。 */
  feedback?: string;
  /** 划选锚定的原文（可选）。 */
  quote?: string;
  /** 父任务地址（首轮任务不传）。 */
  parentTask?: string | number | null;
  /** 本轮轮次号（缺省 0，不写 round 属性）。 */
  round?: number;
  kind?: FeedbackKind;
  /** 显式标题（缺省从反馈首句派生）。 */
  title?: string;
  /** 派生标题的兜底（一般是父任务标题）。 */
  fallbackTitle?: string;
}

/**
 * 拼装一条反馈任务的正文（新口径）。
 *
 * 顺序固定为：标题 → 锚定引用 → 本轮反馈 → 父任务引用行。
 * 正文里**不含任何历史内容**，历史只由引用行指向父任务，交付层按需展开。
 *
 * @returns 非空正文；连反馈带父任务都没有时返回空串（调用方据此拒绝提交）。
 */
export function composeFeedbackText({
  feedback,
  quote,
  parentTask,
  round = 0,
  kind = 'reopen',
  title,
  fallbackTitle,
}: ComposeFeedbackArgs = {}): string {
  const fb = String(feedback ?? '').trim();
  const refLine = feedbackRefLine({ task: parentTask == null ? '' : String(parentTask), round, kind });
  if (!fb && !refLine) return '';
  const head = `# ${feedbackTitleOf(fb, title, fallbackTitle)}`;
  const parts: string[] = [head];
  const anchor = quoteBlock(quote);
  if (anchor) parts.push(anchor);
  if (fb) parts.push(fb);
  else parts.push('（本次未填写新的要求，按上一条任务的正文执行。）');
  if (refLine) parts.push(refLine);
  return `${parts.join('\n\n')}\n`;
}

/** 正文是否为本仓的新信封形态（有引用行，或没有旧段名）。 */
export function isEnvelopeBody(text: unknown): boolean {
  const s = String(text ?? '');
  if (!s.trim()) return false;
  if (feedbackRefsIn(s).length) return true;
  return !/^##\s*(上一轮完成总结|验收反馈|反馈修改)\s*$/m.test(s) && !/^>\s*\[!(NOTE|WARNING)\]/m.test(s);
}

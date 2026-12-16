// 正文拼装原语——模型层 buildBody 的**唯一实现**，`text.ts` 从这里再导出。
// 原语必须与模型同目录：shared 层 eslint 只允许同目录相对引用（见 base.ts 头注）。
// 纯函数、零依赖：node 单测直接 import，vite 打包进前端，服务端 src/modules 共用。

/** 上轮 ack 完成总结段标题（#144 前的旧形态，只读兼容） */
export const ACK_SUMMARY_HEADING = '## 上一轮完成总结';
/** 验收反馈段标题（ack 场景：已完成任务的重做） */
export const FEEDBACK_HEADING = '## 验收反馈';
/** 普通反馈段标题（非 ack 场景：任务没完成时的「反馈修改」） */
export const PLAIN_FEEDBACK_HEADING = '## 反馈修改';

/**
 * 反馈逐行加粗（用户口径：重开的任务要携带着反馈文字在正文中，最好加粗）。
 * 空行不加粗（`**` 会渲染成一行空的粗体）。
 */
export function boldFeedback(text: unknown): string {
  return String(text ?? '')
    .split('\n')
    .map((line) => (line.trim() ? `**${line}**` : line))
    .join('\n');
}

/** 划选原文 → 锚定引用块（面板与服务端共用一种格式）；空选区返回空串 */
export function quoteBlock(quote: unknown): string {
  const q = String(quote ?? '').trim();
  if (!q) return '';
  return `> 锚定：\n> ${q.replace(/\n/g, '\n> ')}`;
}

/**
 * 评论正文里锚定引用块的标记前缀（`> 锚定：` / 旧版 `> 锚定自「标题」：`）。
 *
 * 只测开头：ProseMirror 节点的 textContent 没有换行，`^` 就是引用块首行。
 * （服务端回填按「整行恰为标记」判，另见 anchor-backfill.ts——引文行不能误判成标记行。）
 */
const ANCHOR_QUOTE_RE = /^\s*锚定(?:自「[^」]*」)?\s*[：:]/;

/** 文本是不是锚定引用块（评论正文的引用段）。 */
export function isAnchorQuote(text: unknown): boolean {
  return ANCHOR_QUOTE_RE.test(String(text ?? ''));
}

/** feedbackSection / appendFeedback 的公共入参。 */
export interface FeedbackSectionOpts {
  heading?: string;
  quote?: string;
  feedback?: string;
  bold?: boolean;
}

/**
 * 反馈段：段名 +（可选）锚定引用 + 反馈正文（bold 时逐行加粗）。
 * 反馈与选区都空 → 返回空串（调用方据此不追加）。
 */
export function feedbackSection({ heading, quote, feedback, bold = false }: FeedbackSectionOpts = {}): string {
  const fb = String(feedback ?? '').trim();
  if (!fb) return '';
  const body = bold ? boldFeedback(fb) : fb;
  const anchor = quoteBlock(quote);
  return `${String(heading ?? PLAIN_FEEDBACK_HEADING)}\n\n${anchor ? `${anchor}\n\n` : ''}${body}`;
}

/**
 * 把反馈段**追加**到一份完整正文末尾（#79 服务端评论回写的拼装口径）：
 * 第一个区块永远是完整的之前的任务，接着才是引用字符和评论。
 * base 空 → 只返回反馈段；反馈段空 → base 原样返回（带收尾换行规整）。
 */
export function appendFeedback({
  base,
  heading,
  quote,
  feedback,
  bold = false,
}: FeedbackSectionOpts & { base?: string } = {}): string {
  const b = String(base ?? '').trimEnd();
  const sec = feedbackSection({ heading, quote, feedback, bold });
  if (b && !sec) return `${b}\n`;
  if (!b && !sec) return '';
  return `${b ? `${b}\n\n` : ''}${sec}\n`;
}

// ─── 反馈轮正文：标题行 + 本轮反馈（正文不累积历史）───────────────────
//
// 判据：反馈域只编排上下文，不产生新活。一轮的正文只写**这一轮要改什么**——
// 原始需求、历轮总结不复制进来（它们在库里各有归属：原始任务行、各轮的
// `tasks.feedback`）。历史怎么查由交付侧 rounds 段负责，不进正文。

/** 标题里的轮次后缀：拼下一轮前必须先剥掉，否则会叠成「…反馈第 2 轮 反馈第 3 轮」 */
const ROUND_TITLE_SUFFIX_RE = /\s*[（(]?反馈第\s*\d+\s*轮[）)]?\s*$/;

/** round 前后的展示文字（一处定义，拼标题与解析共用） */
const ROUND_TITLE_MARK = '反馈第';

/** 第 N 轮的标题文字：`<原题> 反馈第 N 轮`（原题已带后缀时先剥，不叠加） */
export function feedbackRoundTitle(baseTitle: unknown, round: unknown): string {
  const base = String(baseTitle ?? '').replace(ROUND_TITLE_SUFFIX_RE, '').trim();
  const n = Number(round) || 1;
  return `${base ? `${base} ` : ''}${ROUND_TITLE_MARK} ${n} 轮`;
}

/**
 * 反馈派生的正文：标题行 +（可选）锚定引用 + 本轮反馈正文。
 * 不加粗：整段都是本轮反馈，没有「哪段是反馈」需要区分。反馈与标题都空 → 空串。
 */
export function feedbackRoundBody({
  title,
  round,
  quote,
  feedback,
}: { title?: string; round?: number; quote?: string; feedback?: string } = {}): string {
  const fb = String(feedback ?? '').trim();
  const head = String(title ?? '').trim();
  if (!fb && !head) return '';
  const parts = [head ? `# ${feedbackRoundTitle(head, round)}` : '', quoteBlock(quote), fb].filter(Boolean);
  return `${parts.join('\n\n')}\n`;
}

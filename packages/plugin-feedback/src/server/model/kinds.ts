// 三种**派生**（要建新任务的那三种）：
//   Reopen   —— 验收反馈：旧任务被取代，正文是新一轮的要求
//   Comment  —— 划选评论：并行旁支，旧任务保持活着
//   Fork     —— 分支：正文逐字复制，源任务不动
//
// 它们只在 compose() 与 originPolicy() 上有差别，其余全由基类 Derivation 锁死。
// 正文拼装口径与宿主 `src/shared/feedback/envelope.ts` 一致（插件不 import 宿主 src，
// 所以这里自持一份 20 行的实现；格式变更必须两边同时改，见 docs/pretask-plugins.md §15）。
//
// 信封形态（存储即交付）：
//     # <本轮首句>
//     > <划选原文，可选>
//     <本轮反馈全文>
//     <nxkv.plugin.feedback task="12" round="2" kind="reopen"/>

import { Derivation, type DerivationInput } from './derivation.js';

/** 引用块标签名（与宿主 envelope 同一套词表）。 */
const REF_TAG = 'nxkv.plugin.feedback';
/** 首句标题最大长度（与宿主 titleFromMd 的 48 字对齐）。 */
const MAX_TITLE = 48;

/** 信封末尾的自闭合引用行。 */
function refLine(seq: number, round: number, kind: 'reopen' | 'comment'): string {
  const attrs = [`task="${seq}"`];
  if (Number(round) > 0) attrs.push(`round="${round}"`);
  attrs.push(`kind="${kind}"`);
  return `<${REF_TAG} ${attrs.join(' ')}/>`;
}

/** 划选原文块（多行逐行加 `> `）。 */
function quoteBlock(quote: unknown): string {
  const q = String(quote ?? '').trim();
  if (!q) return '';
  return q
    .split('\n')
    .map((l) => (l.trim() ? `> ${l}` : '>'))
    .join('\n');
}

/** 首句标题：取用户正文第一行，剥掉 markdown 标题符号，截断。 */
function titleOf(text: string, fallback: string): string {
  const first =
    String(text || '')
      .split('\n')
      .map((l) => l.replace(/^#+\s*/, '').trim())
      .find(Boolean) || '';
  const t = (first || fallback).replace(/\s+/g, ' ').trim();
  return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) + '…' : t;
}

/** 拼一封反馈正文（reopen / comment 共用）。 */
function feedbackBody(
  input: DerivationInput,
  kind: 'reopen' | 'comment',
  round: number,
  fallbackTitle: string,
): string {
  const body = String(input.body ?? '').trim();
  const parts = [`# ${titleOf(body, fallbackTitle)}`];
  const anchor = quoteBlock(input.quote);
  if (anchor) parts.push(anchor);
  parts.push(body || '（本次未填写新的要求，按上一条任务的正文执行。）');
  parts.push(refLine(input.origin.ref.seq, round, kind));
  return parts.join('\n\n') + '\n';
}

/** 验收反馈：上一轮没通过 → 另起一条接着做，旧任务被取代。 */
export class ReopenDerivation extends Derivation {
  readonly kind = 'reopen' as const;
  readonly label = '反馈';

  protected compose(input: DerivationInput): string {
    return feedbackBody(input, 'reopen', this.roundOf(input), '继续上一轮');
  }

  protected override originPolicy(): 'keep' | 'supersede' {
    return 'supersede';
  }
}

/** 划选评论：并行旁支，原任务继续活着（同一任务可有多条评论边）。 */
export class CommentDerivation extends Derivation {
  readonly kind = 'comment' as const;
  readonly label = '评论';

  protected compose(input: DerivationInput): string {
    return feedbackBody(input, 'comment', this.roundOf(input), '评论');
  }
}

/**
 * 分支：复制正文另起一条独立线，源任务不动、不进取代链。
 * 轮次继承父轮次（复制的是「同一代」的内容，不是下一轮）。
 */
export class ForkDerivation extends Derivation {
  readonly kind = 'fork' as const;
  readonly label = '分支';

  protected compose(input: DerivationInput): string {
    return String(input.origin.body || '');
  }

  protected override roundOf(input: DerivationInput): number {
    return Math.max(1, Number(input.origin.round) || 1);
  }
}

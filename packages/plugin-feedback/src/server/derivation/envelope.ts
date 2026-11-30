// 反馈正文的值对象：划选原文 / 引用行 / 信封。

import type { DerivationKind, TaskRef } from '../tree/refs.js';

const REF_TAG = 'nxkv.plugin.feedback';
const MAX_TITLE = 48;
const EMPTY_BODY = '（本次未填写新的要求，按上一条任务的正文执行。）';

/** 划选原文；空选择是 EMPTY，调用方不必判空。 */
export class SelectionQuote {
  static readonly EMPTY = new SelectionQuote('');

  private constructor(private readonly text: string) {}

  static of(raw: unknown): SelectionQuote {
    const t = String(raw ?? '').trim();
    return t ? new SelectionQuote(t) : SelectionQuote.EMPTY;
  }

  get isEmpty(): boolean {
    return this.text === '';
  }

  /** markdown 引用块；空选择产出空串。 */
  toBlock(): string {
    if (this.isEmpty) return '';
    return this.text
      .split('\n')
      .map((l) => (l.trim() ? `> ${l}` : '>'))
      .join('\n');
  }

  toString(): string {
    return this.text;
  }
}

/** 信封末尾的任务引用行。 */
export class FeedbackRef {
  constructor(
    private readonly target: TaskRef,
    private readonly round: number,
    private readonly kind: DerivationKind,
  ) {}

  toString(): string {
    const attrs = [`task="${this.target.seq}"`];
    if (this.round > 0) attrs.push(`round="${this.round}"`);
    attrs.push(`kind="${this.kind}"`);
    return `<${REF_TAG} ${attrs.join(' ')}/>`;
  }
}

/** 一封反馈正文：标题 + 可选锚定块 + 正文 + 引用行。 */
export class FeedbackEnvelope {
  private constructor(
    private readonly heading: string,
    private readonly quote: SelectionQuote,
    private readonly body: string,
    private readonly ref: FeedbackRef,
  ) {}

  static of(parts: {
    heading: string;
    quote: SelectionQuote;
    body: string;
    ref: FeedbackRef;
  }): FeedbackEnvelope {
    return new FeedbackEnvelope(parts.heading, parts.quote, parts.body, parts.ref);
  }

  /** 首句标题：剥 markdown 标记、压空白、截断；首行缺失时用兜底标题。 */
  static headingFrom(text: string, fallback: string): string {
    const first =
      String(text || '')
        .split('\n')
        .map((l) => l.replace(/^#+\s*/, '').trim())
        .find(Boolean) || '';
    const t = (first || fallback).replace(/\s+/g, ' ').trim();
    return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) + '…' : t;
  }

  toString(): string {
    const blocks = [`# ${this.heading}`];
    const quoted = this.quote.toBlock();
    if (quoted) blocks.push(quoted);
    blocks.push(this.body.trim() || EMPTY_BODY);
    blocks.push(this.ref.toString());
    return blocks.join('\n\n') + '\n';
  }
}

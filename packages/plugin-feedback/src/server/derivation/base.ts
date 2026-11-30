// 派生基类：一次派生 = 一个对象，run() 是 final 模板方法。
//   落意图 → 拼正文 → 建任务 → 回填边 → 处置父 → 结案
// 顺序不可覆写；子类只改 kind / label / compose / afterBind（+ 可选 round）。

import { isTaskRef } from '../tree/refs.js';
import type { DerivationKind, TaskRef } from '../tree/refs.js';
import { FeedbackEnvelope, FeedbackRef } from './envelope.js';
import type { DerivationDeps } from './ports.js';
import type { DerivationRequest } from './request.js';

export interface DerivationResult {
  child: TaskRef;
  edgeId: number;
  kind: DerivationKind;
}

/** 派生失败：带已落下的意图句柄，便于上层展示「恢复」入口。 */
export class DerivationError extends Error {
  readonly edgeId: number;
  readonly kind: DerivationKind;
  constructor(kind: DerivationKind, edgeId: number, cause: unknown) {
    super(`派生失败（${kind}）：${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'DerivationError';
    this.edgeId = edgeId;
    this.kind = kind;
    this.cause = cause;
  }
}

export abstract class Derivation {
  abstract readonly kind: DerivationKind;
  /** 展示名（树节点徽标 / 按钮文案）。 */
  abstract readonly label: string;
  /** 正文为空时的兜底标题。 */
  protected readonly fallbackTitle: string = '派生任务';

  constructor(
    protected readonly deps: DerivationDeps,
    protected readonly request: DerivationRequest,
  ) {}

  /** 新任务正文；必须是纯函数。 */
  protected abstract compose(): string;

  /** 轮次：默认父轮次 + 1；fork 覆写为继承。 */
  protected round(): number {
    return this.request.parentRound + 1;
  }

  /** 边回填后处置父任务；默认不碰（keep）。 */
  protected async afterBind(_child: TaskRef): Promise<void> {}

  /** 把父任务定格为被 child 取代；宿主没提供该能力就跳过。 */
  protected async replaceParent(child: TaskRef): Promise<void> {
    const supersede = this.deps.tasks.supersede;
    if (!supersede) return;
    await supersede({ origin: this.request.parent, by: child });
  }

  async run(): Promise<DerivationResult> {
    const parent = this.request.parent;

    // ① 先落意图：后续任何失败都留得下一条可查的 pending 行（只记关系，不记内容）。
    const edgeId = this.deps.edges.insertIntent({
      kind: this.kind,
      parent,
      round: this.round(),
      createdAt: Date.now(),
    });

    let child: TaskRef | null = null;
    try {
      // ② 正文（纯函数，失败不留下任务）
      const text = this.compose();
      if (!String(text || '').trim()) throw new Error('派生正文为空');

      // ③ 建任务（派生必落父任务所在队列）
      child = await this.deps.tasks.create({ text, topicKey: parent.topicKey });
      if (!isTaskRef(child)) throw new Error('宿主没有返回合法的任务地址');

      // ④ 回填边
      this.deps.edges.bindChild(edgeId, child);

      // ⑤ 处置父任务（策略在子类的 afterBind 里）
      await this.afterBind(child);

      // ⑥ 结案
      this.deps.edges.settle(edgeId, 'done');
      return { child, edgeId, kind: this.kind };
    } catch (e) {
      this.deps.edges.settle(edgeId, 'failed');
      throw new DerivationError(this.kind, edgeId, e);
    }
  }
}

/** 正文是信封形态的派生共用此层（reopen / comment）。 */
export abstract class FeedbackDerivation extends Derivation {
  protected compose(): string {
    return FeedbackEnvelope.of({
      heading: FeedbackEnvelope.headingFrom(this.request.text, this.fallbackTitle),
      quote: this.request.quote,
      body: this.request.text,
      ref: new FeedbackRef(this.request.parent, this.round(), this.kind),
    }).toString();
  }
}

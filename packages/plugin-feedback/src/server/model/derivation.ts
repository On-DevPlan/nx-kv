// 派生模型：把「反馈 / 评论 / 分支」收敛成一个抽象基类。
//
// 三者的**共同骨架**是同一件事：
//     一次派生 = 一个新任务 + 一条 child→parent 边 + 一段正文 + 对父任务的一次处置
// 差异只在 3 个钩子上（子类覆写）：
//     kind / label        边类型与展示名
//     compose()           正文怎么来（拼信封 / 复制原文）
//     originPolicy()      父任务怎么处置（保持 / 取代）
//
// 为什么没有「迁移（move）」这一支：搬队列是宿主 `update --project` 的行为，
// 插件收不到那个事件；而且宿主的 move 实际是「新建任务 + 取消旧任务」，
// 不是原地改地址。给插件留一个永远没人调用的 move 分支，只会制造死代码
// 和「要不要在树里显示」这种无解的问题。
//
// **顺序由基类锁死**（模板方法）：意图落库 → 建任务 → 回填边 → 处置父任务 → 结案。
// 子类改不了顺序，只能改内容——这就是「归属方式的稳定性」：新增一种派生
// （比如「从交付物派生验收任务」）时，不可能漏写边、不可能把边写在任务之后、
// 也不会因为某次崩溃留下「任务建了但树里没边」的孤儿。
//
// 生命周期独立（与任务数据解耦）的三条落点：
//   1. 插件表先写 `state='pending'` 的**意图行**，任务建好才回填 child → 崩溃后能看出
//      「有一次派生没走完」。注意**不缓存用户输入**（正文即真相），所以重放要用户重填；
//   2. 插件只认 (topicKey, seq)，不读宿主行、不写宿主表；
//   3. 唯一碰到任务的动作走 TaskGateway 三个原语，宿主不 import 本包、本包不 import 宿主。

import type { DerivationKind, EdgeRow, TaskRef } from './refs.js';
import { isTaskRef } from './refs.js';

/** 父任务的只读快照（宿主原语 read 的返回；插件不持任务对象）。 */
export interface TaskSnapshot {
  ref: TaskRef;
  /** 首行标题（宿主给出，缺失时插件自己从 body 取）。 */
  title: string;
  body: string;
  /** 宿主状态字符串，插件只透传、不做业务判断。 */
  status: string;
  round: number;
}

/** 宿主必须提供给插件的**唯一写能力**（通用任务原语，与反馈无关）。 */
export interface TaskGateway {
  /** 新建一条待领取任务；只回一个地址，不回宿主内部对象。 */
  create(input: { text: string; topicKey: string; cwd?: string }): Promise<TaskRef>;
  /** 旧任务被取代：宿主把 origin 定格 + 指向 by（插件只声明意图）。 */
  supersede?(input: { origin: TaskRef; by: TaskRef }): Promise<void>;
  /** 只读：取父任务快照（拼正文/展示树时需要）。 */
  read(ref: TaskRef): Promise<TaskSnapshot | null>;
}

/** 插件自己的边表读写（实现见 store.ts；此处只要接口，便于纯逻辑单测）。 */
export interface EdgeStore {
  /** 落一条意图行，返回句柄（id）。 */
  insertIntent(edge: Omit<EdgeRow, 'id' | 'child' | 'state'>): number;
  /** 任务建成后回填 child 地址。 */
  bindChild(id: number, child: TaskRef): void;
  /** 结案。 */
  settle(id: number, state: 'done' | 'failed'): void;
}

/** 一次派生的输入（用户这次写了什么；**全部只进正文，不落边表**）。 */
export interface DerivationInput {
  origin: TaskSnapshot;
  /** 用户这次写下的正文（反馈 / 评论）。fork 不读（它复制 origin.body）。 */
  body?: string;
  /** 划选原文（comment 专有），拼进正文引用块。 */
  quote?: string;
}

/** 一次派生的结果。 */
export interface DerivationResult {
  child: TaskRef;
  edgeId: number;
  kind: DerivationKind;
}

/** 派生失败时抛出，带已经落下的意图句柄，便于上层展示「恢复」入口。 */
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

/**
 * 派生模型抽象基类。子类只覆写下面 3 个钩子，不得覆写 run()。
 *
 * 只有一层继承：边表里每一条边都是「新任务由旧任务派生」，没有第二种事件，
 * 所以不需要再抽一层 EdgeEvent —— 那一层在删掉 move 之后就没有存在意义了。
 */
export abstract class Derivation {
  /** 边类型（落库的 kind 列）。 */
  abstract readonly kind: DerivationKind;
  /** 展示名（树节点徽标 / 按钮文案）。 */
  abstract readonly label: string;
  /** 新任务正文 —— 子类唯一允许「碰任务内容」的地方；必须是纯函数。 */
  protected abstract compose(input: DerivationInput): string;

  /** 父任务处置：keep = 原样活着；supersede = 被新任务取代。 */
  protected originPolicy(_input: DerivationInput): 'keep' | 'supersede' {
    return 'keep';
  }

  /** 轮次：缺省父轮次 + 1；fork 覆写为继承。 */
  protected roundOf(input: DerivationInput): number {
    return Math.max(1, Number(input.origin.round) || 1) + 1;
  }

  /**
   * 模板方法（final）：顺序不可变。
   * ① 校验 → ② 落意图 → ③ 拼正文 → ④ 建任务 → ⑤ 回填边 → ⑥ 处置父 → ⑦ 结案。
   */
  async run(input: DerivationInput, deps: { tasks: TaskGateway; edges: EdgeStore }): Promise<DerivationResult> {
    if (!isTaskRef(input.origin?.ref)) throw new Error('派生缺少 origin 地址');
    const parent = input.origin.ref;
    const round = this.roundOf(input);

    // ② 先落意图：任何后续失败都留得下一条 pending 行（只记关系，不记用户输入）。
    //    用户写的内容唯一的归宿是 compose() 产出的任务正文，表里不留副本。
    const edgeId = deps.edges.insertIntent({
      kind: this.kind,
      parent,
      round,
      createdAt: Date.now(),
    });

    let child: TaskRef | null = null;
    try {
      // ③ 正文（纯函数，失败不会留下任务）
      const text = this.compose(input);
      if (!String(text || '').trim()) throw new Error('派生正文为空');

      // ④ 建任务（宿主原语；插件不知道它落在哪一行）
      // 派生必落父任务所在队列——跨队列不是派生，插件也不该把任务搬来搬去。
      child = await deps.tasks.create({ text, topicKey: parent.topicKey });
      if (!isTaskRef(child)) throw new Error('宿主没有返回合法的任务地址');

      // ⑤ 回填边（这一步之后，树里才能看到这条边）
      deps.edges.bindChild(edgeId, child);

      // ⑥ 处置父任务（只有声明了 supersede 的子类才走；宿主没有该原语就跳过）
      if (this.originPolicy(input) === 'supersede' && deps.tasks.supersede) {
        await deps.tasks.supersede({ origin: parent, by: child });
      }

      // ⑦ 结案
      deps.edges.settle(edgeId, 'done');
      return { child, edgeId, kind: this.kind };
    } catch (e) {
      deps.edges.settle(edgeId, 'failed');
      throw new DerivationError(this.kind, edgeId, e);
    }
  }
}

// 派生边模型的**抽象基类** —— 「一条新任务从父任务派生出来」这件事的唯一骨架。
//
// 为什么要有基类：四种 `task_links.type` 此前散成一张特性表（`FEEDBACK_TRAITS`）
// 加一堆 `if (kind === 'comment')` 分支，读代码要同时在三个文件里拼一个行为：
// 特性表说「父任务保留」、`deriveFeedback` 里另有一处 `kind === 'comment'` 早退、
// 正文拼装又是第三个分支。任何一处改了另两处不改，链尖判定与正文形态立刻分叉
// （v23 之前 `move` 冒充 `reopen` 就是这么发生的）。
//
// 现在一个 kind = 一个子类，四个问题在类里一次回答：
//   · 边类型叫什么（type / label）
//   · 父任务怎么处置（parentAction）
//   · 新任务正文长什么样（buildBody）+ 轮次怎么走（roundDelta）
//   · 是否算作「派生出了下一轮」（countsRound）
// 共用骨架（显式正文优先、done 终态不处置、plan 出站形状）收在基类的模板方法
// `plan()` 里——子类只实现差异，不再各自复制一遍流程。
//
// 只有一个中间层，因为只有「反馈」是有分派点的族：
//
//   LinkModel（抽象）
//     ├─ FeedbackModel（抽象）   = 对着已交付的任务提意见 → 编排上下文
//     │    ├─ ReopenFeedback       验收反馈（派生下一轮）
//     │    └─ CommentFeedback      划选评论（并行旁支）
//     ├─ ForkLink                  分支（逐字复制正文另起一条）—— 提交侧独立动作
//     └─ MoveLink                  搬队列（同一轮换归属）—— 提交侧独立动作
//
// 为什么提交侧没有中间层（2026-12-01 追问后收口）：
//   中间层的价值是**给分派点提供多态**。全仓唯一的 `modelOf(kind).plan()` 在
//   `lifecycle/feedback.ts`——它不知道会遇到哪种 kind，把「正文怎么拼、父任务怎么
//   处置」交给模型。提交侧没有这个点：`fork` 走 `addTask` 的 forkOf 分支、`move`
//   走 `relocateTask`，各自都知道自己是谁，不按 kind 分派。
//   曾有过 `SubmitModel` 中间层：零方法、`plan()` 永不被调用，唯一内容是
//   `domain='submit'`——一个靠「不是反馈」的否定定义拼出来的族。删掉后 fork/move
//   直接继承 LinkModel，`domain` 字段一并退休（它只有一个消费方，而那个消费方
//   想问的其实就是「是不是反馈」= `instanceof FeedbackModel`）。
//   判断标准：**没有分派点就不需要多态容器**。新增提交类派生边时直接继承 LinkModel。
//
// 纯计算、零依赖：不碰 db、不碰 node:、不碰 doc-title（标题由调用方提取后传入），
// 所以服务端、CLI、前端都能直接 import 同一份。

/** 父任务处置：取代（作废并记取代者）/ 保留（继续活着）/ 定格（链尖不再延伸）。 */
export type ParentAction = 'supersede' | 'keep' | 'freeze';

/** 正文字形：只写本轮 / 追加到父正文 / 逐字复制 / 不改。 */
export type BodyShape = 'round' | 'append' | 'verbatim' | 'none';

/** 父任务的只读快照（派生判据只依赖这几项）。 */
export interface ParentSnapshot {
  /** 父任务正文原文 */
  text: string;
  /** 父任务在第几轮（`tasks.round`） */
  round: number;
  /** 父任务状态：done 是终态，任何派生都不处置它 */
  status: string;
  /** 父任务的完成总结（`tasks.feedback`）——本轮模型不读，交付侧 rounds 段用 */
  roundSummary?: string;
}

/** 派生请求：调用方把「用户说了什么」交给模型，模型返回「新任务长什么样」。 */
export interface DeriveInput {
  parent: ParentSnapshot;
  /** 原题（从父正文提取的纯文本标题）；模型不碰提取逻辑，保持零依赖 */
  title?: string;
  /** 显式正文：给了就整篇替换，不跑 buildBody（`localtask reopen --text`） */
  explicitText?: string;
  /** 本轮反馈正文 */
  feedback?: string;
  /** 划选锚定的原文 */
  quote?: string;
  /** 覆盖默认段名（历史兼容：面板可传 `## 反馈修改`） */
  heading?: string;
  /** 覆盖加粗口径 */
  bold?: boolean;
}

/** 派生计划：调用方照此执行，不再自己判断 kind。 */
export interface DerivePlan {
  text: string;
  round: number;
  parentAction: ParentAction;
  linkType: string;
  countsRound: boolean;
}

/**
 * 特性表的行形状（`kinds.ts` 的 `KindTraits` 就是它）。
 *
 * 放在 base 而不是 kinds：kinds 依赖模型（词表由模型派生），模型不能反向 import
 * kinds——shared 层只允许同目录相对引用，`../kinds.js` 会被 lint 拦下。
 */
export interface LinkTraits {
  label: string;
  parent: 'supersede' | 'keep';
  round: 'increment' | 'inherit';
  body: 'envelope' | 'verbatim';
  countsAsRound: boolean;
}

/**
 * 派生边模型（抽象基类）。
 *
 * 子类只声明差异；流程在 `plan()` 里唯一的实现，任何 kind 都走同一条路。
 */
export abstract class LinkModel {
  /** `task_links.type` 的取值 */
  abstract readonly type: string;
  /** 展示名（链标签 / CLI / 面板共用） */
  abstract readonly label: string;
  /** 正文字形（自述用；行为由 buildBody 实现） */
  abstract readonly body: BodyShape;
  /** 轮次增量：新一轮 +1；搬队列不变 0 */
  abstract readonly roundDelta: 0 | 1;
  /** 是否计入 childRoundCount（「本条已被下一轮取代」的判据） */
  abstract readonly countsRound: boolean;
  /** 父任务处置（done 终态由 plan 统一改成 keep） */
  protected abstract readonly parentAction: ParentAction;

  /**
   * 自身特性（`kinds.ts` 的词表由这些 getter 汇总）。
   *
   * 缓存成实例字段：`traitsOf(kind)` 的调用方习惯用引用比较（`assert.equal`），
   * 每次新建对象会让「同一种类型的特性」不再恒等。
   */
  get traits(): LinkTraits {
    return (this._traits ??= {
      label: this.label,
      parent: this.parentAction === 'supersede' ? 'supersede' : 'keep',
      round: this.roundDelta === 1 ? 'increment' : 'inherit',
      body: this.body === 'verbatim' ? 'verbatim' : 'envelope',
      countsAsRound: this.countsRound,
    });
  }

  private _traits?: LinkTraits;

  /** 父轮回 → 本轮的轮次号 */
  roundOf(parentRound: unknown): number {
    return (Number(parentRound) || 1) + this.roundDelta;
  }

  /**
   * 模板方法：出一条派生计划。
   *
   * 三步固定顺序，子类不重写：
   *   1. 轮次（父 + roundDelta）
   *   2. 正文（显式 text 整篇替换；否则交给子类的 buildBody）
   *   3. 父任务处置（done 终态一律 keep——上一轮的交付事实不因派生消失）
   */
  plan(input: DeriveInput): DerivePlan {
    const parent = input.parent || { text: '', round: 1, status: '' };
    const round = this.roundOf(parent.round);
    const explicit = String(input.explicitText ?? '').trim();
    const text = explicit || this.buildBody(input, round);
    return {
      text,
      round,
      parentAction: String(parent.status) === 'done' ? 'keep' : this.parentAction,
      linkType: this.type,
      countsRound: this.countsRound,
    };
  }

  /** 子类实现：本轮正文（显式 text 时不调用） */
  protected abstract buildBody(input: DeriveInput, round: number): string;
}

/**
 * 反馈模型（唯一的中间层）：**只编排上下文，不产生新活**。
 *
 * 判据：改变「这一轮执行者看到什么」= 反馈；改变「存在哪些活 / 归谁 / 排第几」
 * = 提交。这一族不写新需求（正文来自父任务或用户意见），它的两个成员 share 同一件事：
 * 「本轮正文从哪来」——所以 `feedbackOf` 值得一个中间层。
 *
 * 这个类同时是「域」的类型载体：`FEEDBACK_MODELS` 由 `LINK_MODELS` 按
 * `instanceof FeedbackModel` 派生，不再手写第二份列表（分类只有一份来源）。
 */
export abstract class FeedbackModel extends LinkModel {
  /** 反馈正文（空则视为「没提意见」） */
  protected feedbackOf(input: DeriveInput): string {
    return String(input.feedback ?? '').trim();
  }
}

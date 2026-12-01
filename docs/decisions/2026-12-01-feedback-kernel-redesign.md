# 反馈机制重设计：内核内聚 + 策略化抽象

- date: 2026-12-01
- 状态: 设计稿（待评审）
- 相关: `docs/decisions/versions/2026-11-30-v23.md`、`2026-11-30-v24.md`、分支 `refactor/feedback-plugin`

## 0. 结论

**保留反馈在内核，不采纳「反馈即插件」的归属方案；但把该分支的抽象骨架整体搬进内核。**

三条资产值得直接采纳：

1. **行为分类学**：`reopen` / `comment` / `fork` 不是三个入口，而是「父任务如何处置 × 轮次如何递进 × 正文如何成形」三组正交属性的三个典型组合。
2. **抽象形态**：值对象（`TaskRef` / `TaskSnapshot` / `SelectionQuote` / `FeedbackEnvelope`）+ 模板方法（`run()` 锁死步骤顺序，子类只改内容）+ `Record<Kind, Ctor>` 注册表（新增一种派生，编译期就报缺项）。
3. **正文与交付口径**：信封正文（标题 → 锚定 → 本轮反馈 → 自闭合引用行）+ 交付期「只展开一跳」（父任务只给标题与完成总结，全文让 agent 用 `localtask show` 自己取）。

一处必须纠偏的认知：**那个分支其实没有把行为搬走，只把词汇搬走了。** 详见第 1 节。因此本设计的目标不是「把插件搬回来」，而是「在不拆模块的前提下，拿到它换来的结构收益」。

## 1. 事实核对：分支实际改了什么

| 关注点 | 分支现状 | 判定 |
|---|---|---|
| 写路径 | `POST /api/localtasks/reopen` → `reopenTask`（`lifecycle/task-lifecycle.ts`，仍在 `src/modules/localtask/`） | 行为**未离开内核** |
| 父任务处置 | `if (task.status === 'done' \|\| kind === 'comment')` 仍在内核里按 `kind` 分支 | 内核**仍在解释** `kind` |
| 动作契约 | `kind` / `quote` / `feedback` / `feedbackHeading` / `feedbackBold` 全部保留 | 契约**未变** |
| 插件服务端 | `packages/plugin-feedback/src/server/derivation/*`（基类 + 3 个子类）、`plugin_feedback_edge` | **无运行时写入方**：仅单测与 `migrateLegacy` 引用；`derivationOf` / `TREE_KINDS` 无外部调用 |
| 语义归属 | `task_links` 拆成 `task_lineage`（只留结构）+ `plugin_feedback_edge`（kind/round） | 插件表只有迁移写入，新派生不落行 |
| 可见代价 | `taskView.childRoundCount` 下线、`localtask chain` 的「反馈/评论/分支」标签消失 | **CLI 退化，补偿推到 v25** |

分支自己的 v24 文档已写明这一点：「`derive()` 留到 v25：那是 SDK 变更（`PluginContext.tasks` + 插件 rpc）」。也就是说，被否决的不是「抽象」，而是**半程拆分**：词汇、表、状态机都搬进了可被关闭的宿主侧，而唯一真正产生行为的代码仍在核心里按 `kind` 分支。这半程拆分付出了两个确定的代价（CLI 语义退化、插件表与内核表的一致性靠迁移脚本维系），却没换来任何运行时解耦。

这恰是「反馈涉及 CLI 与 action，不宜做成插件」的技术依据：**反馈的对外契约是 `localtask.reopen` 这一条动词，不是一组 UI 面板。**

## 2. 五轴拆解：把「几种反馈行为」理清

现状把五件事压在一个 `kind` 与两个模式参数（`feedbackHeading` / `feedbackBold`）上，于是「入口不同」被误当成「行为不同」。拆开看：

| 轴 | 取值 | 是否输入 | 现状 |
|---|---|---|---|
| A 提交物 | 反馈文本 / 划选原文 / 整篇正文 | 输入 | `feedback` / `quote` / `text` 三个参数，语义重叠 |
| B 父任务处置 | 取代（supersede）/ 保留（parallel）/ 不动（copy） | 输入（由策略决定） | `kind` 隐含表达 |
| C 轮次 | +1 / 继承 / 不适用 | **推导** | 散落在 `reopenCount + 1 + 1`、`addTask` 的 `forkRound` 两处 |
| D 正文字形 | 信封 / 逐字复制 | **推导** | `feedbackHeading` + `feedbackBold` 暴露给契约，调用方可选「旧段名」或「callout」 |
| E 入口 | CLI 动词 / HTTP / 面板 dock / 划选菜单 / `add --fork-of` | 宿主侧 | 五个入口各写一段拼装逻辑 |

新口径只有 **A、B、落点** 是输入；C 与 D 由 B 的策略派生；E 一律退化为薄适配器。

这张表同时暴露了现状的两个具体缺陷：

- **D 不该是参数。** 信封上线后 `## 验收反馈` 这种段名已不再新写，但契约里仍留着 `feedbackHeading`「旧段名」的可选值，等于把「历史上出现过两种正文字形」这件事永久写进对外 API。
- **C 有两份实现。** `reopenTask` 用 `reopenCount + 2` 现算，`addTask` 用 `resolveForkRef` 再算一遍，两者靠注释「与下方 insertTask 的 round 同源」人工对齐。

## 3. 内核结构

### 3.1 目录

```
src/modules/feedback/
  domain/
    kinds.ts            # DerivationKind + KIND_TRAITS（唯一的特性表）
    refs.ts             # TaskRef / refKey / isTaskRef
    envelope.ts         # SelectionQuote / FeedbackRef / FeedbackEnvelope
    request.ts          # DerivationRequest（构造期校验的输入值对象）
  derivation/
    base.ts             # Derivation 抽象类（run() 模板方法）
    reopen.ts           # ReopenDerivation
    comment.ts          # CommentDerivation
    fork.ts             # ForkDerivation
    registry.ts         # Record<Kind, Ctor> + derivationOf()
  ports.ts              # TaskGateway / LineageStore / Clock
  derive.ts             # 用例入口 deriveFeedback()（唯一写入口）
  index.ts              # 出口
```

`src/modules/localtask/lifecycle/task-lifecycle.ts` 只保留 `claimFirstPending` / `completeTask`；`reopenTask` 变成一行转发（保留旧符号名，避免破坏 `service.js` 的 `export *` 与既有测试）。

### 3.2 特性表：把「策略」写成数据

```ts
export type DerivationKind = 'reopen' | 'comment' | 'fork';

export interface KindTraits {
  /** 展示名：CLI 帮助、UI 徽标、chain 标签共用 */
  label: string;
  /** 父任务处置 */
  parent: 'supersede' | 'keep';
  /** 轮次 */
  round: 'increment' | 'inherit';
  /** 正文字形 */
  body: 'envelope' | 'verbatim';
  /** 是否产出轮次语义（childRoundCount 计入） */
  countsAsRound: boolean;
}

export const KIND_TRAITS: Record<DerivationKind, KindTraits> = {
  reopen:  { label: '反馈', parent: 'supersede', round: 'increment', body: 'envelope', countsAsRound: true },
  comment: { label: '评论', parent: 'keep',      round: 'increment', body: 'envelope', countsAsRound: false },
  fork:    { label: '分支', parent: 'keep',      round: 'inherit',   body: 'verbatim', countsAsRound: false },
};
```

**为什么是继承 + 数据双轨，而不是纯继承或纯数据：**

- 步骤顺序是不变量（落意图 → 建任务 → 写边 → 处置父 → 结案），适合模板方法，且子类确实有 `compose()` 的实质差异 → 用继承。
- 三个正交属性是**横向**的，且可预期会增长（`split` / `retry` / `rewrite`）。若纯继承，每个新 kind 就是一个新类，而所有读取方（CLI 帮助、chain 标签、列表徽标、`childRoundCount` 判据）仍要各自写 `switch` → 用数据表。
- 关键收益：**读取方不再问「这个 kind 是什么」，只问「这个 kind 的特性是什么」。** 新增一种派生 = 一个子类 + 一行特性登记，没有第三个地方要改。

### 3.3 模板方法

```ts
export abstract class Derivation {
  abstract readonly kind: DerivationKind;
  protected abstract compose(): FeedbackBody;

  async run(): Promise<DerivationResult> {
    // ① 读父任务快照（只读，不持宿主对象）
    // ② 定落点与轮次（KIND_TRAITS.round）
    // ③ 拼正文（纯函数，失败不产生任何写入）
    // ④ 单事务：insertTask + appendLineage(带 kind) + 处置父
    // ⑤ 返回 { child, parent, kind, round, movedFrom }
  }
}
```

与分支的差异在 ④：分支拆成 `insertIntent → create → bindChild → settle('done'|'failed')`，因为它的 `create` 是跨进程异步端口，需要一张 pending 行兜住半成品。内核里 `insertTask`、`appendLineage`、supersede 三条写都在同一个 `tx()` 内，**回滚即原子性**，pending/failed 状态机是纯冗余。留一句注释说明「若将来派生变成异步（agent 代建任务 / 跨库派生），再引入意图表」，避免后人误以为漏了。

### 3.4 端口与用例

```ts
export interface TaskGateway {
  read(ref: TaskRef): Promise<TaskSnapshot | null>;
  create(input: { text: string; topicKey: string; round: number }): TaskRef;
  supersede(input: { origin: TaskRef; by: TaskRef }): void;
}

export interface LineageStore {
  append(child: TaskRef, parent: TaskRef, kind: DerivationKind): void;
}

export interface DeriveFeedbackInput {
  cwd?: string; key?: string; id: number;
  kind?: DerivationKind;        // 缺省 reopen
  feedback?: string;            // 提交物
  quote?: string;               // 锚定
  text?: string;                // 整篇替换（附件场景）
  moveTo?: { cwd: string };     // 落点
}

export async function deriveFeedback(input: DeriveFeedbackInput): Promise<DeriveView>;
```

调用链固定为：`action → deriveFeedback → derivationOf(kind).run() → ports`。CLI、HTTP、面板 dock、划选评论、`add --fork-of` 五个入口全部落在这一个函数上。

**`add --fork-of` 是本次设计顺带能消掉的重复。** 现状 `addTask` 自己算 `forkRound`（`task-ops.ts:147`）、自己解析 `resolveForkRef`、自己决定 `forkKind` 缺省为 `comment`，与 `ForkDerivation` 的语义重复。收口后 `addTask({ forkOf })` 只做转发。

### 3.5 存储：一次重建，此后加 kind 零 DDL

分支的诊断是对的：**`CHECK (type IN (...))` 让一个新派生类型触发 12-step 重建**（v14 就是为了加 `fork` 重建了 `task_links`）。但它的处方（把 kind 搬到插件表）代价过高。等效且更便宜的处方是——**去掉 CHECK，把枚举校验放到代码里**：

```sql
-- v25: task_links → task_derive
CREATE TABLE task_derive (
  child_id   INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  parent_id  INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  kind       TEXT    NOT NULL,              -- 无 CHECK：校验由 KIND_TRAITS 在写入前完成
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_task_derive_parent ON task_derive (parent_id);
```

三点说明：

1. `child_id` 作主键即一父约束，`ux_task_links_parent` 那个额外唯一索引可以去掉；`(src,dst,type)` 复合主键里 `type` 的参与本就多余（一个子任务只有一个来源）。
2. `kind` 保留在内核，于是 `childRoundCount`、`localtask chain` 的类型标签、任务列表的徽标全部**不需要**任何补偿逻辑，分支那两处 CLI 退化直接不发生。
3. `round` **不写入边表**：它已经是 `tasks.round` 的一等列。分支把 round 放进插件边表，然后不得不在 v24 文档里承认「快照的 round 是 best-effort，时钟回拨会算成 1」，根因就是这件数据被搬离了它唯一可靠的位置。

写入前校验：

```ts
if (!(kind in KIND_TRAITS)) throw badInput(`未知派生类型：${kind}`);
```

## 4. 与分支的逐项取舍

| 分支做法 | 本设计 | 理由 |
|---|---|---|
| 行为分类对方（reopen/comment/fork） | **采纳** | 这是分支最大的贡献，且与现有语义一致 |
| 值对象 + 模板方法 + 注册表 | **采纳** | 顺序不变量有了唯一表达，新 kind 编译期报缺 |
| 信封正文 + 引用行 | **采纳** | 正文体积与轮次解耦，消灭 O(N²) 拷贝 |
| 交付期「只展开一跳」 | **采纳** | 父任务给标题 + 完成总结，全文按需 `show` |
| `derive()` 走插件端口 | **否决** | 内核单事务已保证原子性；跨进程端口是纯粹为拆分支付的复杂度 |
| `plugin_feedback_edge` + `migrateLegacy` 快照 | **否决** | 一张只有迁移脚本写入的表，等于把语义放进一个「可被关闭」的宿主 |
| `task_lineage` 去掉 kind | **否决** | 代价是 CLI 可见退化；改为「去 CHECK 保列」 |
| pending / failed 边状态机 | **否决** | 单事务下无中间态可残留 |
| 反馈 dock 做成插件包（`ui.panel` 纯面板条目） | **暂缓** | 60 行表单换来一个独立 npm 包 + 构建链，收益不足以抵成本；`gettask.ts` 里「模板空 + 有 panel = 纯面板条目」这条归一化**保留**（它是通用能力，其它插件用得上） |

## 5. 迁移分期

| 阶段 | 内容 | 行为变化 | 门禁 |
|---|---|---|---|
| S1 | 代码搬家：拼装原语进 `src/shared/feedback/`，`reopenTask` 编排进 `lifecycle/feedback.ts`；`reopenTask` 降为一行转发；特性表落地（仅登记，不接读取方） | **零** | 现有 `localtask-reopen.test.mjs` / `ack-nodes.test.mjs` 原样绿 |
| S2 | 三个策略落地 + 特性表接入读取方（chain 标签、`childRoundCount`、CLI 帮助）；`add --fork-of` 转发到 `ForkDerivation` | 无契约变化 | 新增「策略矩阵」表驱动单测：kind × (父处置/轮次/字形/round计入) |
| S3 | v25 迁移：`task_links` → `task_derive`（去 CHECK、留 kind、去 round）；`links.ts` 与 `lineage.ts` 合并 | `chain` 标签恢复/保持 | `db-bootstrap` / `db-migrate-*` + 真实 CLI 冒烟 |
| S4 | 契约收敛：`feedbackHeading` / `feedbackBold` 标记 deprecated（接受但忽略），`attachments` 要么进 schema 要么删参数 | 对调用方无破坏 | `pnpm gen && pnpm gen:dart`，指纹复核 |

**S1 单独可交付**，且是唯一不需要迁移与契约动作的阶段——建议先落 S1，观察一周再动 S3。

前置清理（S1 顺手做，别留到后面）：

- `reopenTask` 的 `attachments: _attachments` 是死参数：schema 里没有它，zod 早就剥掉了。要么在 schema 声明并真正落库，要么从服务边界删掉，别留一个看起来能传的入参。
- `feedbackHeading` / `feedbackBold` 两处 `_` 前缀的未使用解构，应在 S4 一并清掉。

## 6. 风险与未决

1. **`kind` 无 CHECK 后，脏数据的守卫从数据库转移到代码。** 需要在 `appendLineage` 与 `normalizeTask` 两处对未知 kind 做降级（记 warning + 按 `reopen` 处理），并补一条单测钉住。否则 `verify` 全绿而界面标签空白。
2. **`childRoundCount` 的判据口径要明确。** 现状是「reopen 边数」，改由 `KIND_TRAITS.countsAsRound` 计算后，`fork` 是否计入需要产品确认——按现有语义（fork 继承轮次、不是新一轮）应**不计入**。
3. **`add --fork-of` 的 `forkKind` 参数是否保留。** 收口到策略表后它变成冗余输入；建议在 S2 保留（兼容脚本），S4 与契约一起谈。
4. **S3 的 12-step 重建有一次性风险。** 与 v24 同样的坑：迁移顺序（先 `exec(sql)` 再 `apply()`）决定了建表与删表不能写在同一个 SQL 文件里，必须按 v24 的两段式。迁移前留 `db backup`。

## 7. 一句话总结

分支把「反馈有几种」想清楚了，却把「反馈属于谁」判断错了；本设计取它的分类与抽象，把归属留在内核，并用「去 CHECK 保列」这一个更小的动作，换掉它整张插件边表。

## 8. S1 落地记录（2026-12-01）

### 落点

| 文件 | 动作 |
|---|---|
| `src/shared/feedback/text.ts` | 由 `src/shared/feedback-text.ts` **整体移动**，内容未改（测试只改 import 路径） |
| `src/shared/feedback/kinds.ts` | 新增：`KIND_TRAITS` / `parseDerivationKind` / `traitsOf` / `isDerivationKind` |
| `src/modules/localtask/lifecycle/feedback.ts` | 新增：`deriveFeedback`，从 `task-lifecycle.ts` **整体搬来**（只改 import 与 kind 归一） |
| `src/modules/localtask/lifecycle/task-lifecycle.ts` | 462 → 257 行；只留 `claimFirstPending` / `completeTask` + `reopenTask` 转发 |
| `tests/unit/feedback-kinds.test.mjs` | 新增 5 例：CHECK 对齐、三条语义、组合自洽、词汇面、未知 kind 容错 |

### 与 §3.1 的差异：没建 `src/modules/feedback/`

eslint 的 `src/modules/**` 规则禁止模块间互相依赖（`claim → localtask` 是历史例外，不在继续扩）。这个模块落地当天就要 `import localtask/infra/repo`，等于新开一条互依边——**先建目录再补端口，会让一条违规依赖变成既成事实**。所以 S1 采用「目录内分文件」：编排留在 `localtask/lifecycle/`，纯词汇与文本原语留在 `shared/feedback/`（后端与前端都合法引用）。

S2 引入端口后再建 `src/modules/feedback/`：它只依赖自己声明的 `TaskGateway` / `LineageStore`，由 localtask 注入适配器，依赖方向成为 `localtask → feedback`，合规。

### 验证

`pnpm run lint`（含 `check-tdz` / `check-service-calls` / `check-test-isolation`）全绿、`tsc -b` 干净、unit **1224/1224**、smoke **91/91**、`vite build` 通过。

### 这一步刻意没做的事

- `feedbackHeading` / `feedbackBold` 仍是活参数（S4 才降级）；
- `attachments` 仍是死参数（schema 里没有，zod 剥掉）；
- 前端 `buildReopenText` 仍是第二份拼装实现（S2 起服务端拼装后应删）；
- `KIND_TRAITS` 只被测试消费，未接任何读取方（S2 才接 chain 标签与 `childRoundCount`）。


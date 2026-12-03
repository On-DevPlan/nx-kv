# 派生边与反馈域：最终架构

**日期**：2026-12-01（v25 / OOP 模型层 / 右栏任务链 同日定案）
**范围**：`task_links` 的四种派生边、反馈派生（feedback / comment）、轮次、链导航
**前序**：`2026-12-01-feedback-responsibility-audit.md`（八项违规）、`versions/2026-12-01-v23.md`、`versions/2026-12-01-v25.md`

> **2026-12-03 更名**：边类型 `reopen` 已更名为 `feedback`（v27，动作层同步 `localtask feedback`），
> 本文按新名书写；涉及 v23 / v24 迁移史的段落保留旧名。

## 1. 一句话

`task_links.type` 只有四种现行取值，**每种是一个模型子类**（一个 kind = 一个类），
由类自己回答「边叫什么 / 属于哪个域 / 父任务怎么处置 / 正文长什么样 / 轮次走几格」；
词表、标签、计轮判据全部从注册表派生，轮次换算只有一个实现。

## 2. 四种边：职责矩阵

| type | 模型类 | 语义域 | 唯一写入入口 | 父任务处置 | round | childRoundCount | 正文字形 |
|---|---|---|---|---|---|---|---|
| `feedback` | `AcceptFeedback` | 反馈 | `localtask.feedback`（kind 缺省） | **取代**（done 保持，其余 cancelled + `ext_superseded_by`） | +1 | **计入** | 只写本轮 |
| `comment` | `CommentFeedback` | 反馈 | `localtask.feedback --kind comment` | **保留**（并行旁支） | +1 | 不计 | 追加到父正文 |
| `fork` | `ForkLink` | 提交 | `localtask fork` / `localtask add --fork-of`（都落 `addTask` 的 forkOf 分支） | **不动**（正文逐字复制） | +1 | 不计 | 逐字复制 |
| ~~move~~ | ~~MoveLink~~ | — | **v28 退役**：搬队列改原地换归属（`advanceSeq`），不派生、不写边 | — | 不变 | — | — |

两条边界：

- **反馈 ≠ 所有派生。** 反馈的共同形态是「对着一条已交付任务提意见」，只有 feedback / comment；
  fork 是提交侧顺手记下的来源边（保留父任务、
  一个 round +1、一个不变）。**这条分水岭是语义分类，不是类层级**——只有反馈域有中间层，
  因为只有它有分派点（详见 §9）。
- **v28：move 退出谱系表。** 搬队列不是「一件活儿派生出另一件活儿」，是属性变更——
  原地换归属（advanceSeq，rowid 不变），不写边；v23 的独立 type 只是让排除成为可能。

> 历史别名 `feedback` 已在 **v24 删除**（并入 `reopen`）：零写入方、存量实测 0 行。
> `note` 列已在 **v25 删除**：反馈正文在子任务正文里、轮次在 `tasks.round` 里、
> 总结在父行 `tasks.feedback` 里，边上那份是第三份副本（见 §4 与 v25 文档）。

## 3. 五层职责

依赖方向单行：`模型 ← 词表 ← 判据 ← 换算 ← 呈现`。模型在最左是因为它零依赖
（纯计算，不碰 db / `node:` / doc-title），所以服务端、CLI、前端 import 同一份。

### L0 模型 —— `src/shared/links/`

一个 kind 一个类，行为差异写在类里（详见 §9）：

```
LinkModel（抽象，模板方法 plan()）
  ├─ FeedbackModel（抽象）  = 对着已交付任务提意见 → 只编排上下文
  │    ├─ AcceptFeedback     验收反馈（派生下一轮）
  │    └─ CommentFeedback    划选评论（并行旁支）
  ├─ ForkLink               分支（逐字复制正文另起一条）—— 提交侧独立动作
  （MoveLink 已于 v28 退役——搬队列原地换归属，不再写边）
```

**只有一个中间层。** 中间层的价值是给分派点提供多态，而全仓唯一的
`modelOf(kind).plan()` 在 `deriveFeedback` 里——提交侧没有分派点（`fork` 走 `addTask`、
）。曾经有一个 `SubmitModel`，零方法、
`plan()` 永不被调用，唯一内容是 `domain='submit'`，即「不是反馈」的否定定义——已删除。

**目录名为什么是 `links` 而不是 `feedback`**：这个单元里装着四种边，其中两种从来不是反馈
（`fork` 从 #177 起就是独立类型，`move` 是 v23 才加的）。旧目录名是 v24 之前的遗产——那时
`feedback` 既是一个边类型别名、也是目录名；v24 把别名并入 `reopen`，名字却留了下来，于是
「名字比内容窄」：`FEEDBACK_KINDS` 只有两个值，目录里有四个。改名不是把反馈搬走，而是按
**父概念**重新命名：`links`（派生边）⊃ `feedback`（反馈域），反馈仍是其中一族
（`FeedbackModel` / `FEEDBACK_*` 命名不变）。

**为什么九份文件平铺、不设 `model/` 子目录**：`src/shared/**` 的 eslint 规则禁**所有** `../`
引用（`group: ['../**', 'node:*']`），本意是「不许依赖 `node:` / 第三方包」（同构层要求），
但它顺带禁掉了 shared 内部的跨目录引用。模型子类的 `buildBody` 要用正文原语、`text.ts` 要用
同一批原语——只要分两层目录就必然违规。所以这个单元必须同目录：`base.ts`（基类）、
`primitives.ts`（正文原语）、四个子类、`index.ts`（注册表）、`kinds.ts`（词表投影）、
`text.ts`（反馈段拼装与交付口径）。**要拆子目录，先拆这条 lint 规则**，否则拆了又要靠
`../` 连回去。

### L1 词表 —— `src/shared/links/kinds.ts`（投影，不是真相）

| 导出 | 来源 | 用途 |
|---|---|---|
| `LINK_KINDS` / `LINK_LABEL` | `LINK_MODELS.map(m => m.type / m.label)` | `task_links.type` 全集与标签（**唯一词表**，与 CHECK 逐值相等） |
| `FEEDBACK_KINDS` / `FEEDBACK_TRAITS` | `FEEDBACK_MODELS` | 反馈行为及其正交特性（父处置 / 轮次 / 字形 / 计轮） |
| `ROUND_LINK_KINDS` | `.filter(m => m.countsRound)` | **计入 childRoundCount 的类型集**（目前只有 `feedback`），被仓储层拼进 SQL |
| `modelOf(kind)` / `findModel(kind)` | 注册表 `BY_TYPE` | 取模型：前者脏值退回 feedback，后者返回 null |
| `parseFeedbackKind` | 只有 `comment` 是特例 | `localtask.feedback` 的 kind 归一 |
| `traitsOf(kind)` | 只查反馈域 | 非反馈值（fork / 脏串）一律退回 feedback traits |
| `isLinkKind` / `linkLabelOf` | `LINK_KINDS` / `LINK_LABEL` | 窄化与标签查询（脏值不炸读取方） |

消费方：`repo/links.ts`（写入校验）、`tasks.ts`（SQL 判据）、`ui/action-render.ts`（CLI 标签）、
`page/chain/index.tsx`（面板标签）、`lifecycle/task-view.ts`（`forkKind` 投影）、
`lifecycle/feedback.ts`（取模型执行 plan）。

### L2 判据 —— 唯一 SQL + 唯一顺链规则

- 「这条是否已有下一轮」= `childRoundCount`，由 `infra/repo/tasks.ts` 一处计算，类型集来自 `ROUND_LINK_KINDS`；
- 「这条被谁取代了」= `ext_superseded_by`，由 `lifecycle/feedback.ts` 顺链走尖读取；
- 两者一致性的结构性保证：**`AcceptFeedback` 是唯一同时 `parentAction='supersede'` 且 `countsRound=true` 的模型**。
  其余三个都不写 `superseded_by`、都不计轮。这条以前靠人记，现在靠 `FEEDBACK_TRAITS` 两列同时为真。

### L3 换算 —— `src/core/db/task-round.ts`

| 函数 | 语义 |
|---|---|
| `roundOfReopenCount(n)` | 对外形态 `reopenCount` → 库内 `round`（根 = 1） |
| `reopenCountOfRound(r)` | 反向投影 |
| `nextRound(parentRound)` | **下一轮**（+1）：feedback、fork 派生 |
| `sameRound(parentRound)` | **轮次不变**：分支 / 评论（搬队列已不派生，不走本函数） |

函数名即语义，调用处不再出现 `+1 + 1`。模型侧的 `roundDelta`（`0 | 1`）是它的声明式版本，
`plan()` 里只做 `roundOf(parentRound) = parent + roundDelta`。

### L4 呈现 —— 两份渲染器，一份词表

| 渲染器 | 位置 | 取标签方式 |
|---|---|---|
| CLI 文本树 | `ui/action-render.ts` | `KIND_TAG = { origin, current, ...LINK_LABEL }` |
| 右栏「任务链」面板 | `web/frontend/page/chain/index.tsx` | `linkLabelOf()`，链根由后端补 `origin` 伪类型 |

**从三份收敛到两份**：进程页的 `chain-view.tsx` 与 Markdown 的 `task-chain-graph.tsx` 已随弹窗一起删除（§10）。
剩下两份输出载体不同（ANSI / DOM），共享词表、不共享实现。

## 4. 表结构终态

### task_links（v25）

```sql
CREATE TABLE task_links (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','feedback','fork','move')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)                  -- 不能从自己派生
);

CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);   -- 一个任务只有一个来源 → 链是树
CREATE INDEX ix_task_links_children ON task_links (dst_id);        -- 反查子任务
```

约束要点：

- **`ux_task_links_parent`** 保证链是树不是网（一父约束只保证祖先是一条线，后代仍可分叉）；
- **`CHECK (type IN ...)`** 是类型合法性的**唯一裁决者**（`core/db/import-json` 不再自己判词表）；
- 方向恒为 `新 → 旧`，遍历祖先走 `dst_id` 反查。

### 为什么 v25 删了 `note`

同一句反馈此前存在**三份**：子任务正文（权威）、`tasks.feedback` 的总结（另一物）、边的 `note`（副本）。
实测 `note` **零读取方**：CLI `chain` 不打印、面板只读 `type`、交付不读、`ext_superseded_by` 才是「被谁取代」的判据。
一份没有读取方的副本只会与正文漂移——v23 注释里已写明「不依赖 note 文本」，v25 把它删掉。

删列必须走 SQLite 12-step（不能 ALTER CHECK、不能直接 DROP 带 CHECK 的列）：
建新表 → 拷四列 → 换名 → 重建两个索引。真实库迁移后 354 条边（331 feedback / 11 move / 8 comment / 4 fork）一条不少。

### tasks 上承载派生语义的两处

```sql
-- 库里存 round（第几轮，根任务 = 1）；对外 JSON 形态是 reopenCount = round - 1
round INTEGER NOT NULL DEFAULT 1
```

```jsonc
// tasks.ext（JSON），键名集中定义在 infra/repo/rows.ts 的 EXT 常量
{
  "ext_superseded_by": 42,                 // 取代本任务的是谁（同主题 seq，跨队列为 "key:seq"）
  "ext_move_from": { "key": "…", "seq": 7 } // 搬家来源（v28 起单向：任务记来源审计）
}
```

> `tasks.feedback` / `feedback_at` 是**正文列**（旧反馈文本），与边的 `type` 无关。
> v24 之前两者都叫 `feedback`（边类型是别名），最容易看错的一处，现已只剩正文列。

## 5. 写入方清单（全仓仅三处 + 导入）

| 调用 | type | 走模型？ |
|---|---|---|
| `lifecycle/feedback.ts` `deriveFeedback` | `plan.linkType`（kind 归一后取模型） | **是**（`modelOf(kind).plan()`） |
| `lifecycle/task-ops.ts` `addTask` 的 `forkOf` 分支（`forkTask` 是它的包装，固定 `fork`） | `forkKind`：`feedback` / `fork`，其余一律 `comment` | 否（提交域，提交时才记来源） |
| `lifecycle/task-view.ts` `relocateTask` | —（v28 起不写边，原地 `advanceSeq`） | 否（只搬行） |

**`cloneTask` 不在此列**：克隆只复制正文内容，「从哪来」对它无意义，所以它**不写边**
（`task-ops.ts` 的注释明写「不写 forkOf / forkKind」）。旧版本这份清单把它列成 `fork` 是错的。

`import-json/links.ts` 是第四处，但它**不做类型判定**：原值写入，`CHECK` 拒收时退回 `feedback`
重试并记 warning（core 不认识业务词表）。

## 6. 审计八项 → 收口结果

| 违规 | 收口方式 | 现状 |
|---|---|---|
| V1 六份词汇表 | `LINK_TYPES`/`CHAIN_KIND`/`KIND_TAG`/导入白名单全部改为引用 `kinds.ts`；`CHAIN_KIND` 删除；`KIND_TAG` 只留渲染态 `origin`/`current`；测试从最新迁移脚本抽 CHECK 双向比对 | 已收口；v25 起 `kinds.ts` 自己也只是注册表的投影 |
| V2 八处轮次换算 | 归一到 `core/db/task-round.ts`；模型侧只声明 `roundDelta` | 已收口 |
| V3 三套「已取代」判据 | v23 给搬队列独立 type，`childRoundCount` 与 `superseded_by` 恢复一致 | 已收口 |
| V4 `feedback` 承载两义 | 同上，`relocateTask` 改写 `move` | 已收口 |
| V5 `forkKind` 两个口径 | `chainLite` 不再吞 `fork`/`move`（改用 `isLinkKind`），与 `nodeOf` 同为「原始 type 字符串」 | 已收口 |
| V6 正文两份实现 | feedback 的全部入口（`spawnFeedbackTask`、`runFeedbackTask` 的 acked 分支）改走 `postFeedback`；客户端拼装只剩「本地有未保存编辑 / 附件插入」的评论分支 | 已收口（§7.1 保留了唯一例外） |
| V7 两条反馈入口 | 全仓不再有 `addTask({forkOf, forkKind:'feedback'})` | 已收口 |
| V8 三套链渲染 | 弹窗与进程页链视图删除，只剩 CLI + 右栏面板，共享 `LINK_LABEL` | **已收口**（v25 同期） |

## 7. 剩余边界（明确不修的）

1. **客户端拼装仍存在一处**：`submitCommentInPlace` 在 `dirty || 附件 || 插入` 时用
   `shared/links/text.ts` 的 `appendFeedback`/`appendAckFeedback` 拼装。这不是重复实现——
   差异在 **base 来源**（客户端有服务端看不到的未保存内容）。服务端可算的路径一律走 `postFeedback`。
2. **`fork` 的 round 是 +1**：`round` 定义为「链上第几楼」，不是「第几轮反馈」。分支确实加深了一层链。
3. **两份渲染不合并**：输出载体不同（ANSI / DOM），共享词表已足够。右栏宽度只有 16%，
   缩进树比 SVG 树图更实用（横向树图在窄栏里必然要左右滚）。
4. **旧段名正文不追溯改写**：`## 上一轮完成总结` / `## 验收反馈` 形态的存量正文原样保留
   （读取方只读兼容，不做批量重写）。`feedback` 的 `buildBody` 在 `heading !== FEEDBACK_HEADING`
   时退回 `appendFeedback`，就是为了这类历史形状不当场变形。
5. **`note` 不补回**：需要「这一轮的意见」读子任务正文，需要「上一轮的总结」读父行
   `tasks.feedback`，需要「被谁取代」读 `ext_superseded_by`。三个问题各有归属，边只记拓扑。

## 8. 正文字形：一轮只写这一轮

判据：**反馈域只编排上下文，不产生新活**。所以一轮的正文只该写「这一轮要改什么」：

```
# <原任务标题> 反馈第 4 轮

<本轮反馈正文>
```

就这两块。不含完成总结、不含历轮反馈、不含引用行。

| 历史 | 唯一存储 | 谁能拿到 |
|---|---|---|
| 第 k 轮完成总结 | 该任务行 `tasks.feedback`（`roundSummary`） | `localtask show` / `chain` 的人读输出、反馈回执的 `before`、**交付侧的 round 段** |
| 第 k 轮验收反馈 | 该任务行**自己的** `tasks.text` | `localtask show --id k` |
| 第 k 轮完整正文 | 同上 | 同上 |

正文再抄一份就是第 N 份副本；累积式正文还会逼交付侧再压一遍（同一件事做两遍，第二遍靠正则猜段）。

### 交付侧的轮次段：单段 + kind 分支，父轮**正文原文**内联（2026-12-03 改）

只在 `round > 1` 时出段。**一个段 `round`**（`promptplug/plugins/round.ts`，get 链 order 15），
模板内按派生 kind 分支：feedback / comment / fork 的措辞不同，未知 kind fail-closed 不出段
（v28 起 move 已退役，不会再出现）。
**分支之后是与 kind 无关的共享段**——任务树坐标 + 直接来源任务正文原文
（fork 跳过内联：它的正文本就是父任务副本）：

```
<nx-kv.round>
本轮是第 4 轮（由反馈派生）：正文只写这一轮要改什么，不是完整需求。
任务树：#1《<根任务标题>》 → #3《<父任务标题>》 → #4（本轮）
直接来源任务 #3 的完成总结：<父行 roundSummary>
直接来源任务 #3（第 3 轮）正文原文（已内联，不用再查）：
—— 原文 · 开始 ——
# <父任务标题> 反馈第 3 轮

<第 3 轮反馈原文>
—— 原文 · 结束 ——
</nx-kv.round>
```

段内顺序固定为「本轮语义（kind 分支）→ 任务树 → 上一轮结论 → **父轮正文原文（段末）**」。
原文挂在段末是有意的：agent 先读到这一轮要改什么、上一轮做到哪，需要追上下文时
原文就在手边；把长原文塞在段中间会把本轮任务和它的语境切开。

数据来自 `lifecycle/task-view.ts` 的 `chainBrief()`：一次递归查询取 ancestors，
depth 1 = 直接父、depth 最大 = 链根，**只读一跳**。父行本来就要读（取 `roundSummary`），
`text` 是同一行的字段 → **内联原文是零新增查询**。

**为什么从「只给标题 + 摘要 + chain 命令」改成「内联父轮原文」**：
`feedback` / `comment` 的正文都不复制父任务（§8 的判据：一轮只写这一轮），所以 agent 想知道
「上一轮到底要我做成什么样」，只能跑 `chain` + `show` —— 每领一次多 2 次工具往返，
且轮次越深越难凑。原文内联后**领取一次 = 上下文自包含，查询次数恒为 O(1)**；
段里也不再出现 `chain` / `show` 的命令指引（只在数据缺失时才退回）。

**为什么不用 md note 块把历轮显示在正文里**（三条理由，缺一不可）：
1. **它是副本，不是事实**。note 块一旦写进正文，就得每轮重写一遍，谁保证它与真实历史一致？
   结构化数据（任务行 / 边 / `roundSummary`）才是单一真相。
2. **它是文本，不是索引**。序列化进正文的历史失去可查询性，agent 只能读、不能查。
3. **它会抢注意力**。`[!WARNING]` 是醒目色块，用来看「现在要改什么」；历史不该用同一个视觉权重
   占同一个位置，否则最新一轮反而不显眼（这正是 #157 当初要在交付侧重排的原因）。

> 第 3 条也是「原文只进**交付提示词**、不进**任务正文**」的原因：提示词是给人读的一次性上下文，
> 正文是可沉淀的事实。同一个字句在两边承担的角色不同，不能互相替代。

**取舍与代价**（明确记录）：
- 提示词变长 = 父轮正文长度（实测第 2 轮交付 513 字 / 评论旁支 492 字，父轮正文是 3 条约束的规格），换掉的是每次 2 次检索。
- 只内联**一跳**：第 3 轮起，原始需求仍只有 `#id + 标题`。再往上翻才需要 `chain`，属真需要翻的场景。
- 老正文（累积式 / callout 形态）不改写：`reorderRoundsForDelivery` 仍是交付侧的兼容层，
  遇到老数据照旧「倒序聚焦 + 历史精简」；新数据它是恒等变换。
- `comment`（划选评论）与 `feedback` 同口径内联父正文；`fork` 的正文本来就是父任务的逐字副本，不内联。

## 9. OOP 模型层（v25 落点）

### 为什么改成类

之前一条边类型的行为散在**三个文件**：`FEEDBACK_TRAITS` 说「父任务保留」、`deriveFeedback`
里另有一处 `if (kind === 'comment')` 早退、正文拼装又是第三个分支。任何一处改了另两处不改，
链尖判定与正文形态立刻分叉——v23 之前 `move` 冒充 `reopen` 就是这么发生的。

现在加一种类型：

1. 在 `shared/links/` 下写一个子类文件（反馈域继承 `FeedbackModel`，提交侧直接继承 `LinkModel`）；
2. 在 `index.ts` 的 `LINK_MODELS` 里加一个实例（反馈域不用管 `FEEDBACK_MODELS`，它由
   `instanceof FeedbackModel` 过滤得出，见 §9 末）；
3. 迁移脚本放宽 `task_links.type` 的 CHECK。

改 3 处，且第 1 步是**新增文件**而不是在已有分支里插 `if`。

### 模板方法：`plan()`

子类只声明差异，流程在基类唯一的实现里：

```ts
plan(input: DeriveInput): DerivePlan {
  const parent = input.parent || { text: '', round: 1, status: '' };
  const round = this.roundOf(parent.round);            // 1. 父 + roundDelta
  const explicit = String(input.explicitText ?? '').trim();
  const text = explicit || this.buildBody(input, round); // 2. 显式正文优先
  return {
    text, round,
    parentAction: String(parent.status) === 'done' ? 'keep' : this.parentAction, // 3. done 终态不处置
    linkType: this.type,
    countsRound: this.countsRound,
  };
}
```

三条固定规则收在基类，任何 kind 都走同一条路：

- **显式正文整篇替换**：`localtask feedback --text` 给了正文就不跑 `buildBody`；
- **done 是终态**：上一轮的交付事实不因派生消失，`supersede` 在 done 上降级为 `keep`；
- **出站形状统一**：调用方拿 `plan` 直接落盘，不再自己判断 kind。

### 子类清单

| 类 | type | body | roundDelta | countsRound | parentAction | buildBody 要点 |
|---|---|---|---|---|---|---|
| `AcceptFeedback` | `feedback` | `round` | 1 | `true` | `supersede` | `# <原题> 反馈第 N 轮` + 本轮反馈；自定义 heading 时退回 `appendFeedback`（历史兼容） |
| `CommentFeedback` | `comment` | `append` | 1 | `false` | `keep` | 父正文 + 反馈段（含划选引用） |
| `ForkLink` | `fork` | `verbatim` | 1 | `false` | `keep` | 逐字复制父正文 |
| ~~MoveLink~~ | — | — | — | — | — | **v28 退役**（搬队列原地换归属） |

提交侧两个模型（`ForkLink` / `MoveLink`）直接继承 `LinkModel`，它们的 `plan()` **没有调用方**：
提交侧写边不经模型（`addTask` 与 `relocateTask` 都在手边，再绕一层没有收益）。这两个类现在的
作用是让 `LINK_KINDS` / `LINK_LABEL` / `ROUND_LINK_KINDS` 由一份注册表生成（否则 fork 的
标签与「不计轮」又得手写回词表）。接 `plan()` 的时机是「提交侧需要派生正文」那天。
**不要因为「它们没被调用」就再给它们加一个中间层**——没有分派点的族不需要容器，加回去只会
让「域」这个概念重新变成两份手写分类。

### 分类只有一份来源

`FEEDBACK_MODELS` 不手写，由注册表过滤得出：

```ts
export const LINK_MODELS = Object.freeze([new AcceptFeedback(), new CommentFeedback(), new ForkLink(), new MoveLink()]);
export const FEEDBACK_MODELS = Object.freeze(LINK_MODELS.filter((m) => m instanceof FeedbackModel));
```

这样「继承了谁」与「属于反馈域」是同一个事实。`traitsOf(kind)` 的域判定也用
`instanceof FeedbackModel`，不再读 `domain` 字段——那个字段只有两个取值、只有一个消费方，
等价于一个布尔判断却要在每个子类里声明一次（已随 `SubmitModel` 一起删除）。

### 分层带来的一个约束

`shared` 层的 eslint 规则 `group: ['../**', 'node:*']` **只允许同目录相对引用**。
所以模型要用的正文原语（`quoteBlock` / `feedbackRoundBody` / `appendFeedback` …）必须与模型
同处一个目录：落在 `primitives.ts`，`text.ts` 改为再导出。调用方零改动
（`import { appendAckFeedback } from 'shared/links/text.js'` 仍然有效）。

`traits` 缓存成实例字段（`this._traits ??= {...}`）也是被这个结构逼出来的：调用方习惯用
引用比较（`assert.equal(traitsOf('feedback'), FEEDBACK_TRAITS.feedback)`），getter 每次新建对象会让
「同一种类型的特性」不再恒等。

## 10. 任务链导航：右栏标签（v25 落点）

### 三次删除，一个入口

| 删掉的 | 为什么 |
|---|---|
| 页内 ack 定位轨（`AckRail` / `extractAckNodes`） | 新正文没有 callout 了（§8），轨上没有节点；跨轮导航本就是链的活 |
| 任务链**弹窗**（`TaskChainModal`） | 弹窗盖住正文——而看链的动机恰恰是「一边看链一边看正文」 |
| 进程页「只展示当前任务的任务链」（`chain-view.tsx`） | 它本是弹窗的替代品，现在与右栏面板合一 |

结果是**一个入口**：任务页「更多 → 任务链」→ 右栏面板。

### 面板形态

- `component: 'chain'`，落点 `AREA.RIGHT`（`workspace/areas.ts` 的 `PANEL_AREA`），
  进 `SINGLETON_PANELS`（同一时刻只有一个，切任务只换内容不新开）；
- 必须在 `RIGHT_AREA_COMPONENTS` 里——否则主区换页时 `clearMainPanels` 会把它当主区内容删掉
  （实测表现：点链上一个节点，面板消失）；
- config 与主区 `page` 同形（`{ dirKey, task }` 或 `{ groupId, task }`），`openPanel` 的两处
  `syncProgressPanel` 旁边同步调 `syncChainPanel`：改 config **并 `renameTab`**，否则页签停在旧标题。

### 渲染

缩进树（`ChainRow` 递归），不用 SVG 树图：右栏 16% 宽，横向树图必然要左右滚。
层级由 `.mdw-chain-kids` 的嵌套缩进表达（内联 `paddingLeft` 会与外层叠加，实测变成 8/22/36）。
数据仍走 `GET /api/localtasks/chain`：后端 `taskChain` 的 `tree` 是结构真相（祖先路径 + 自身 + 后代子树，防环限深）。

### 顺带修掉的既有 bug

`taskChain` 包装祖先节点的循环用了**倒序**（先包最远的根），导致整棵树上下颠倒：
看第 3 轮时渲染成 `#2 → #1 → #3`。这个 bug 从 #172 起就在，只是弹窗里不显眼。
改成按 `ancestorLinks` 正序包装后是 `#1 → #2 → #3`（探针实测已确认）。

## 11. 验收口径

| 项 | 命令 | 结果 |
|---|---|---|
| 词表与 CHECK 一致 | `tests/unit/*kinds*` 从最新迁移脚本抽 CHECK 双向比对 | 逐值相等 |
| 模型行为 | `tests/unit/localtask-fork.test.mjs`、`prompt-blocks.test.mjs` | 1238/1238 |
| 迁移 | `tests/unit/db-migrate-sample.test.mjs` 期望路径含 `24->25` | 通过 |
| 真实库 | `PRAGMA user_version = 25`；`task_links` 四列；354 边 / 825 任务 | 无损 |
| 面板 | 隔离 `NX_KV_HOME` + Chrome 探针（`nx-kv-panel-probe` skill） | 右栏面板、树序 `#1→#2→#3`、点节点后主区与面板头同步 |

# 派生边与反馈域：最终架构

**日期**：2026-12-01
**范围**：`task_links` 的四种派生边、反馈派生（reopen / comment）、轮次、链渲染
**前序**：`2026-12-01-feedback-responsibility-audit.md`（八项违规）、`versions/2026-12-01-v23.md`

## 1. 一句话

`task_links.type` 只有四种现行取值，每种由一个**入口**写入、被一个**判据**读取、被一个**词表**命名；轮次换算只有一个实现。

## 2. 四种边：职责矩阵

| type | 语义域 | 唯一写入入口 | 父任务处置 | round | childRoundCount | 标签 |
|---|---|---|---|---|---|---|
| `reopen` | 反馈 | `localtask.reopen`（kind 缺省） | **取代**（done 保持，其余 cancelled + `ext_superseded_by`） | +1 | **计入** | 反馈 |
| `comment` | 反馈 | `localtask.reopen --kind comment` | **保留**（并行旁支） | +1 | 不计 | 评论 |
| `fork` | 提交 | `localtask add --fork-of` | **不动**（正文逐字复制） | +1 | 不计 | 分支 |
| `move` | 提交 | `localtask update --project`（`relocateTask`） | **定格**（cancelled + `ext_move_from`） | **不变** | 不计 | 搬队列 |

两条边界：

- **反馈 ≠ 所有派生。** 反馈的共同形态是「对着一条已交付任务提意见」，只有 reopen / comment；fork 与 move 是提交侧顺手记下的来源边。
- **`reopen` 与 `move` 必须分开。** 两者共用 type 时，「这条是否已有下一轮」有三个矛盾答案（见 v23 文档）。

> 历史别名 `feedback` 已在 **v24 删除**（并入 `reopen`）：零写入方、存量实测 0 行，
> 留着它只是让每个读取方多背一句映射。词表现在与 CHECK 逐值相等。

## 3. 四层职责

依赖方向单行：`词汇 ← 判据 ← 换算 ← 呈现`，且词汇在 `shared`（前端也能用），换算在 `core`（`import-json` 也要用）。

### L1 词汇 —— `src/shared/feedback/kinds.ts`

| 导出 | 用途 |
|---|---|
| `LINK_KINDS` / `LINK_LABEL` | `task_links.type` 全集与标签（**唯一词表**，与 CHECK 逐值相等） |
| `FEEDBACK_KINDS` / `FEEDBACK_TRAITS` | 反馈行为及其正交特性（父处置 / 轮次 / 字形 / 计轮） |
| `ROUND_LINK_KINDS` | **计入 childRoundCount 的类型集**（目前只有 `reopen`），被仓储层拼进 SQL |
| `parseFeedbackKind` | `localtask.reopen` 的 kind 归一（只有 `comment` 是特例） |
| `isLinkKind` / `linkLabelOf` | 窄化与标签查询（脏值不炸读取方） |

消费方：`repo/links.ts`（写入校验）、`tasks.ts`（SQL 判据）、`ui/action-render.ts`（CLI 标签）、`page/progress/chain-view.tsx`（面板标签）、`lifecycle/task-view.ts`（forkKind 投影）。

### L2 判据 —— 唯一 SQL + 唯一顺链规则

- 「这条是否已有下一轮」= `childRoundCount`，由 `infra/repo/tasks.ts` 一处计算，类型集来自 `ROUND_LINK_KINDS`；
- 「这条被谁取代了」= `ext_superseded_by`，由 `lifecycle/feedback.ts` 顺链走尖读取；
- 两者一致性的结构性保证：**`reopen` 是唯一同时写 `superseded_by` 且计入轮次的边**。其余三种都不写 `superseded_by`、都不计轮。

### L3 换算 —— `src/core/db/task-round.ts`

| 函数 | 语义 |
|---|---|
| `roundOfReopenCount(n)` | 对外形态 `reopenCount` → 库内 `round`（根 = 1） |
| `reopenCountOfRound(r)` | 反向投影 |
| `nextRound(parentRound)` | **下一轮**（+1）：reopen、fork 派生 |
| `sameRound(parentRound)` | **轮次不变**：搬队列 |

函数名即语义，调用处不再出现 `+1 + 1`。

### L4 呈现 —— 三个渲染器，一份词表

| 渲染器 | 位置 | 取标签方式 |
|---|---|---|
| CLI 文本树 | `ui/action-render.ts` | `LINK_LABEL` + 自己的 `origin`/`current` 渲染态 |
| 面板链视图 | `page/progress/chain-view.tsx` | `linkLabelOf()` |
| Markdown 链图 | `components/md/standalone/task-chain-graph.tsx` | 直接用原始 `forkKind` 作 class |

三者共享词表，不共享实现（输出载体不同：ANSI / DOM / SVG）。

## 4. 表结构终态

### task_links（v24）

```sql
CREATE TABLE task_links (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','reopen','fork','move')),
  note       TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)                  -- 不能从自己派生
);

CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);   -- 一个任务只有一个来源 → 链是树
CREATE INDEX ix_task_links_children ON task_links (dst_id);        -- 反查子任务
```

约束要点：

- **`ux_task_links_parent`** 保证链是树不是网；
- **`CHECK (type IN ...)`** 是类型合法性的**唯一裁决者**（`core/db/import-json` 不再自己判词表）；
- 方向恒为 `新 → 旧`，遍历祖先走 `dst_id` 反查。

### tasks 上承载派生语义的两处

```sql
-- 库里存 round（第几轮，根任务 = 1）；对外 JSON 形态是 reopenCount = round - 1
round INTEGER NOT NULL DEFAULT 1
```

```jsonc
// tasks.ext（JSON），键名集中定义在 infra/repo/rows.ts 的 EXT 常量
{
  "ext_superseded_by": 42,                 // 取代本任务的是谁（同主题 seq，跨队列为 "key:seq"）
  "ext_move_from": { "key": "…", "seq": 7 } // 搬家来源 / 去向（双向写，用于识别搬队列）
}
```

> `tasks.feedback` / `feedback_at` 是**正文列**（旧反馈文本），与边的 `type` 无关。
> v24 之前两者都叫 `feedback`（边类型是别名），最容易看错的一处，现已只剩正文列。

## 5. 写入方清单（全仓仅四处）

| 调用 | type |
|---|---|
| `lifecycle/feedback.ts` `deriveFeedback` | `kind`（`parseFeedbackKind` 归一为 reopen/comment） |
| `lifecycle/task-ops.ts` `addTask`（forkOf） | `forkKind`（`reopen` / `fork` / 缺省 `comment`） |
| `lifecycle/task-ops.ts` `cloneTask` | `fork` |
| `lifecycle/task-view.ts` `relocateTask` | **`move`** |

`import-json/links.ts` 是第五处，但它**不做类型判定**：原值写入，`CHECK` 拒收时退回 `reopen` 重试并记 warning（core 不认识业务词表）。

## 6. 审计八项 → 收口结果

| 违规 | 收口方式 |
|---|---|
| V1 六份词汇表 | `LINK_TYPES`/`CHAIN_KIND`/`KIND_TAG`/导入白名单全部改为引用 `kinds.ts`；`CHAIN_KIND` 删除；`KIND_TAG` 只留渲染态 `origin`/`current`；测试从最新迁移脚本抽 CHECK 双向比对 |
| V2 八处轮次换算 | 归一到 `core/db/task-round.ts` 的四个函数 |
| V3 三套「已取代」判据 | v23 给搬队列独立 type，`childRoundCount` 与 `superseded_by` 恢复一致 |
| V4 `reopen` 承载两义 | 同上，`relocateTask` 改写 `move` |
| V5 `forkKind` 两个口径 | `chainLite` 不再吞 `fork`/`move`（改用 `isLinkKind`），与 `nodeOf` 同为「原始 type 字符串」 |
| V6 正文两份实现 | reopen 的全部入口（`spawnFeedbackTask`、`runFeedbackTask` 的 acked 分支）改走服务端；客户端拼装只剩「本地有未保存编辑 / 附件插入」的评论分支（服务端拿不到这些输入） |
| V7 两条反馈入口 | 同上：不再有 `addTask({forkKind:'reopen'})` |
| V8 三套链渲染 | 共享 `LINK_LABEL`，保留三份渲染实现（载体不同） |

## 7. 剩余边界（明确不修的）

1. **客户端拼装仍存在一处**：`submitCommentInPlace` 在 `dirty || 附件 || 插入` 时用 `buildReopenText`。这不是重复实现——它内部复用 `shared/feedback/text.ts` 的 `appendFeedback`/`appendAckFeedback`，差异在 **base 来源**（客户端有服务端看不到的未保存内容）。
2. **`fork` 的 round 是 +1**：`round` 定义为「链上第几楼」，不是「第几轮反馈」。分支确实加深了一层链。
3. **三套渲染不合并**：输出载体不同，共享词表已足够。
4. **旧段名正文不追溯改写**：`## 上一轮完成总结` / `## 验收反馈` 形态的存量正文原样保留（读取方只读兼容，不做批量重写）；`task_links.type` 里的 `feedback` 别名则已在 v24 迁移中并入 `reopen`。

## 8. 正文字形：一轮只写这一轮（2026-12-01 定案）

判据：**反馈域只编排上下文，不产生新活**。所以一轮的正文只该写「这一轮要改什么」：

```
# <原任务标题> 反馈第 4 轮

<本轮反馈正文>
```

就这两块。不含完成总结、不含历轮反馈、不含引用行。

| 历史 | 唯一存储 | 谁能拿到 |
|---|---|---|
| 第 k 轮完成总结 | 该任务行 `tasks.feedback`（`roundSummary`） | `localtask show` / `chain` 的人读输出、反馈回执的 `before` |
| 第 k 轮验收反馈 | `task_links.note` | 同上 |
| 第 k 轮完整正文 | 该任务行自己的 `tasks.text` | `localtask show --id k` |

正文再抄一份就是第 N 份副本；累积式正文还会逼交付侧再压一遍（同一件事做两遍，第二遍靠正则猜段）。

**「第几轮、历史去哪查」由交付侧的 `rounds` 段承担**（`promptplug/plugins/rounds.ts`，get 链 order 15）：

```
<nx-kv.rounds>
本轮是第 4 轮（由反馈派生）：正文只写了这一轮要改什么，原始需求与历轮总结不在正文里。
需要时自查：nx-kv localtask chain --id 4（整条链的轮次与来源），或 nx-kv localtask show --id <上一轮号> --key <队列 key>。
</nx-kv.rounds>
```

只在 `round > 1` 时出段——第 1 轮（原始任务）正文就是需求本身，没什么可指。

**为什么不用 md note 块把历轮显示在正文里**（三条理由，缺一不可）：
1. **它是副本，不是事实**。note 块一旦写进正文，就得每轮重写一遍，谁保证它与真实历史一致？
   结构化数据（任务行 / 边 / `roundSummary`）才是单一真相，正文序列化一份等于又造一个可漂移的副本。
2. **它是文本，不是索引**。序列化进正文的历史失去可查询性，agent 只能读、不能查；而
   「第 4 轮到底改了什么」这种问题，`chain` 一条命令就答了。
3. **它会抢注意力**。`[!WARNING]` 是醒目色块，用来看「现在要改什么」；历史不该用同一个视觉权重
   占同一个位置，否则最新一轮反而不显眼（这正是 #157 当初要在交付侧重排的原因）。

**取舍与代价**（明确记录）：
- agent 每次反馈都要多一次检索调用（`chain` 或 `show`）才能看到需求全文。这是「上下文预算 vs 一次工具调用」的
  交换，选的是预算。
- 页内「ack 定位轨」（`extractAckNodes`）在新正文上不再有节点（正文没有 callout 了）；跨轮导航靠链视图。
  正文本身短了，这条轨也就不必要了。
- 老正文（累积式 / callout 形态）不改写：`reorderRoundsForDelivery` 仍是交付侧的兼容层，
  遇到老数据照旧「倒序聚焦 + 历史精简」；新数据它是恒等变换。
- `comment`（划选评论）仍走追加：并行旁支、一次一跳，正文该带着父任务的完整上下文。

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

## 8. 正文字形：信封（2026-12-01 第二步）

判据：**反馈域只编排上下文，不产生新活**。所以一轮的正文该是「这一轮的执行者需要看到的东西」，
而不是把历轮整篇复制一遍。历史在库里本来就各有归属：

| 历史 | 唯一存储 |
|---|---|
| 第 k 轮完成总结 | 该任务行 `tasks.feedback`（`roundSummary`） |
| 第 k 轮验收反馈 | `task_links.note` |
| 第 k 轮完整正文 | 该任务行自己的 `tasks.text` |

正文再抄一份就是第三份副本。`FEEDBACK_TRAITS[kind].body = 'envelope'` 早就这么声明了，现在实现才跟上：

```
骨架（原始需求 / frontmatter / 手工补充）
<nxkv.reopen id="12" key="…" round="1" />     ← 每折叠一轮留一行，可 `localtask show --id 12 --key …`
<nxkv.reopen id="13" key="…" round="2" />
> [!NOTE] 第 3 轮 · 完成总结                      ← 上一轮做到哪（父行 roundSummary）
> [!WARNING] 第 3 轮 · 验收反馈                    ← 本轮要改什么
```

- 写入侧：`deriveFeedback` 用 `compactBodyForNextRound()` 生成底稿——丢历史轮次块、保留骨架与已有引用行、
  补一行父轮引用；轮次号显式取父行的 `round`，不再靠正文里数 callout 反推。
- 交付侧：`reorderRoundsForDelivery()` 不用改——正文里已只有一组轮次块，它顺手把「反馈在前、总结在后」摆好。
- 无损：被折叠的内容在父行的 `text` / `roundSummary` 和边的 `note` 里都还在；链视图照旧可回溯。
- 只折叠 callout 形态。`## 上一轮完成总结` 那批正文的段名与内容在切块后是两块，按块删会吃掉用户内容，宁可留着不压缩。

**已知后果**：页内「ack 定位轨」（`extractAckNodes`）在长任务页上不再有多轮节点——正文短了，
跨轮导航回到链视图。这是权衡，不是遗漏。

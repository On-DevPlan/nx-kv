# 轮次上下文按派生 kind 分策略

**日期**：2026-12-02
**范围**：`task_links` 四种派生边在**交付提示词**里的策略分家（`round.reopen` / `round.comment` / `round.fork`）
**前序**：`docs/decisions/2026-12-01-feedback-architecture.md`（派生边模型层）、`versions/2026-12-01-v25.md`（边不再存 note）

## 1. 问题

派生边有四种，正文形态却只有三种，且**原先只有一套文案**（`rounds` 段）：

| type | 正文形态 | 原 `rounds` 段说的话 | 对不对 |
|---|---|---|---|
| `reopen` | 只写这一轮要改什么 | 「正文只写这一轮要改什么，不是完整需求」 | 对 |
| `comment` | 父任务**完整正文** + 末尾「## 反馈修改」段 | 同上 | **错**：它是完整需求 |
| `fork` | 父任务正文的**逐字副本** | 同上 | **错**：它是完整副本 |
| `move` | 原正文不变（同一轮换队列） | 同上 | **错**：它不是新一轮 |

后果：评论旁支 / 分支副本的 agent 拿到「正文只是片段、要自己找原始需求」的误导，
且完全看不出「父任务还在并行推进、你只管这条批注」——**comment 最大的跑偏（重做父任务的活）没有任何一层提示拦它**。

## 2. 结论

**一个 kind 一段提示词**：段 id 即提示词管理的存储 key（设置页各自独立定制，互不影响）。

| 段 id | order | tag | 触发 | 策略 |
|---|---|---|---|---|
| `round.reopen` | 15 | `nx-kv.round.reopen` | 派生边 = reopen（第 1 轮不出段） | 本轮第几轮 + 上一轮标题/总结 + 根需求 + 更早轮次的自查命令 |
| `round.comment` | 16 | `nx-kv.round.comment` | 派生边 = comment | 旁支语义：父任务仍在推进、只处理这条批注、意见针对「> 锚定：」那段原文、总结不回写父任务 |
| `round.fork` | 17 | `nx-kv.round.fork` | 派生边 = fork | 分支副本：正文即完整需求、与父并行推进、互不取代 |
| （move） | — | — | 派生边 = move | 不出段：正文完整、轮次没变，轮次上下文没有新信息 |

数据来源一处：`chainBrief()` 的出站形状加 `kind`（=「直接来源」那条边的类型，
`chainOf` 的祖先节点已带边类型，**零新增查询**）；`claim/host.ts` 原样透传，
`assembleDelivery` 放进 seed 的 `rounds` 段，三段各自声明自己用到的字段。

## 3. 兼容

- **旧段 `rounds` 不再注册**（设置页不再列出）。
- 用户给旧段定制过的模板**不丢**：新段没有自定义时回落到旧段那一份
  （`factory.ts` 的 `LEGACY_SEGMENT`），比对基准是旧内置正文——
  「只是复制内置没改过」的仍跟随新内置（`#185` 的既有语义）。
- 每段模板只准引用自己声明的变量（`assertPluginList` 启动期校验），跨段引用直接红。

## 4. 验收

| 项 | 位置 |
|---|---|
| 三种 kind 各出各的段、互不串台；move 不出段；第 1 轮不出段 | `tests/unit/prompt-round-kinds.test.mjs`、`tests/unit/prompt-blocks.test.mjs` |
| 旧段自定义沿用 / 复制内置仍跟随新内置 | `tests/unit/prompt-round-kinds.test.mjs` |
| get 链段序（九段）与 id 唯一 | `tests/unit/prompt-blocks.test.mjs`、`tests/unit/prompt-registry.test.mjs` |

## 5. 边界

1. **数据缺失时的退化口径保留**：轮次上下文整块读不到（旧宿主 / 链读不出）时，
   `round.reopen` 仍给「第几轮 + 自查命令」——不能因为拿不到父轮就让 agent 失去坐标。
2. **`comment` 的正文形态不动**（父正文 + 反馈段）：正文是内容，结构语义放提示词；
   给正文加「评论旁支」标题行会污染 `titleOfBody` 与 doc 标题。
3. **评论的完成总结不回写父任务**（当前如此）：旁支的结论留在旁支行上，
   父任务看不到——这是语义决策，不是本段提示词能解决的，另议。

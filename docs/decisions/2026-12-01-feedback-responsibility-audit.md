# 反馈域职责审计（2026-12-01）

> 触发：`localtask.reopen` 名为「反馈入口」，但 `type='reopen'` 同时被搬队列写入；
> 顺查后发现同一份语义存在 2~6 处并行实现。
> 本文只做**职责归属**的审计，不改行为。落地方案见第 5 节。

## 1. 结论

反馈域目前**没有单一职责**，有八处职责重叠。其中三处已经产生错误结果，
两处是契约层的失真，其余是维护性风险。

判定标准（本次审计用的唯一尺子）：**同一份事实，是否只有一个写入方、一个判据、一个展示源。**
按此标准逐项检查，八项全不达标。

## 2. 违规清单

### V1 词汇表有 6 份，内容各不相同

| # | 位置 | 内容 | 缺陷 |
|---|---|---|---|
| 1 | `core/db/migrations/v14.sql:20` | `comment/reopen/feedback/fork` | 与代码无任何联动，改代码不报错 |
| 2 | `infra/repo/links.ts:20` `LINK_TYPES` | 同上四值 | 手工与 CHECK 保持一致（注释自称「同口径」） |
| 3 | `core/db/import-json/links.ts:39` | `comment/reopen/feedback` | **缺 `fork`** → 导入被压成 `reopen` |
| 4 | `ui/action-render.ts:82` `KIND_TAG` | `origin/reopen/comment/fork/feedback/current` | 混入 `origin`/`current` 两个**非边类型**的渲染态 |
| 5 | `page/progress/chain-view.tsx:18` `CHAIN_KIND` | `reopen/comment/feedback` | **缺 `fork`** → 链视图显示裸串 `fork` |
| 6 | `shared/feedback/kinds.ts:63` `LINK_KINDS`/`LINK_LABEL` | `reopen/comment/fork`（+反馈别名） | 注释自称「CLI 与面板的唯一词表」，**实际零消费方** |

第 6 项是最坏的形态：它写得最完整、注释最权威，但没有任何运行时代码引用它。
S1 建这张表时宣布了「唯一真相」，读取方一个都没迁。

### V2 轮次换算 8 处，且有两套公式

| 位置 | 公式 | 语义 |
|---|---|---|
| `infra/repo/rows.ts:108` | `round - 1` | DB → JSON 投影 |
| `infra/repo/rows.ts:215` | `reopenCount + 1` | JSON → DB 写入 |
| `lifecycle/task-view.ts:100` | `reopenCount + 1` | 搬队列（注释：round 不变） |
| `lifecycle/task-view.ts:265` | `max(1, reopenCount + 1)` | 出站形状 |
| `lifecycle/task-view.ts:503` | `reopenCount + 1` | 链根节点 |
| `core/db/import-json/tasks.ts:353` | `reopenCount + 1` | 旧 JSON 导入 |
| `lifecycle/feedback.ts:188` | `(reopenCount) + 1 + 1` | 派生新一轮 |
| `lifecycle/task-ops.ts:147` | `(prow.reopenCount) + 1 + 1` | fork 派生 |

前六处是 `round = reopenCount + 1` 的反复重写；后两处是 `父 round + 1`，
用 `reopenCount + 1 + 1` 表达，读者必须自己把第一个 `+1` 还原成 `父 round`。

### V3 「这条任务是否已有后续轮次」有三套判据

| 判据 | 计算位置 | 消费方 | 搬队列后 |
|---|---|---|---|
| `type='reopen'` 入边数 | `infra/repo/tasks.ts:124` → `childRoundCount` | 契约字段（`contract-views.ts:47`）、Dart 客户端 | **1（判为已取代）** |
| `ext_superseded_by` 是否非空 | 逐条读 `tasks` | `feedback.ts:105` 顺链走尖 | **空（判为链尖）** |
| 任意边数 | 同一 SQL 的 `count(*)` → `childCount` | 面板「是否显示反馈入口」 | 1 |

同一件事三个答案。V3 与 V4 是同一个根因的两面。

### V4 链边 `type='reopen'` 承载两种语义

- 反馈派生：`feedback.ts:207` `type: kind`（`reopen`/`comment`）
- **搬队列派生**：`task-view.ts:131` `type: 'reopen'`，`note: 'moved to <key>'`

搬队列的注释写着「搬队列是派生的特例」，但它与反馈的差别不只是特例：
它不设 `supersededBy`、不改 round、不拼正文。唯一区分手段是 `note` 这个自由文本。

后果：`childRoundCount` 把搬队列算成一轮反馈（V3 第一行），
`LINK_LABEL['reopen']='反馈'` 让搬队列节点在 UI 上标成「反馈」。

### V5 `forkKind` 出站有两个口径

| 位置 | 逻辑 | 结果 |
|---|---|---|
| `task-view.ts:418` `chainLite` | `t.forkKind === 'reopen' \|\| === 'comment' ? t.forkKind : ''` | **吞掉 `fork`** |
| `task-view.ts:451` `nodeOf` | `linkType \|\| lite.forkKind \|\| ''` | 保留原始 `fork` |

同一个 `taskChain` 返回体里，`ancestors[]`/`children[]` 与 `tree` 的节点
可能给出不同的 `forkKind`。前端 `CHAIN_KIND` 缺 `fork`（V1 #5），
所以走 `linkType` 那条路径的节点会渲染成裸串。

### V6 正文拼装两份实现

| 侧 | 入口 | 行为 |
|---|---|---|
| 服务端 | `shared/feedback/text.ts` 的 `appendAckFeedback` / `appendFeedback` | 在**服务端最新正文**上追加（防丢内容） |
| 前端 | `modules/board/reopen-text.ts` 的 `buildReopenText` | 整篇拼装，内部复用上面两个函数 |

分叉点在于 base：服务端取库里正文，前端取客户端手上的正文副本。
连续两次评论时，客户端副本不含第一次的结果 → 前一条被覆盖。
`feedback.ts:136` 的注释承认「与面板 buildReopenText 同一份口径」，但两者实现不同。

### V7 反馈入口两条路径

| 路径 | 位置 | 性质 |
|---|---|---|
| 正确 | `postReopen` → `localtask.reopen` → `deriveFeedback` | 顺链走尖、服务端拼正文、有回执 |
| 绕过 | `addTask({ forkOf, forkKind: 'reopen' })`：`page/dir/task-feedback.ts:110`、`components/task-panel/task-ops.ts:133` | 客户端拼正文、不顺链、无回执、不能改归属 |

因为这条绕过路径的存在，`addTask` 必须长期接受 `forkKind='reopen'` ——
提交入口在伪造反馈边（V4 的延伸）。

### V8 链渲染三套

| 实现 | 位置 | 词表来源 |
|---|---|---|
| CLI 文本树 | `ui/action-render.ts` `renderChain` | 本地 `KIND_TAG` |
| 进度页面板 | `page/progress/chain-view.tsx` | 本地 `CHAIN_KIND` |
| Markdown 独立图 | `components/md/standalone/task-chain-graph.tsx` | 只取 `n.forkKind` 原值当 `kind`（不翻译） |

同一个 `taskChain` 结果，三种渲染各自决定「节点标签叫什么」。

## 3. 影响分级

| 级别 | 项 | 后果 |
|---|---|---|
| **已出错** | V1 #3（导入缺 fork） | 数据丢失：fork 边的语义被永久改写 |
| **已出错** | V3 + V4（搬队列算一轮） | 契约字段 `childRoundCount` 失真，对外可见 |
| **已出错** | V1 #5（前端缺 fork） | 链视图显示裸串 `fork` |
| 契约失真 | V3、V5 | 同一响应体内 `forkKind` 不一致 |
| 维护风险 | V1 #1/#2/#6、V2、V8 | 新增一种类型要改 6~8 处，漏一处不报错 |
| 行为分叉 | V6、V7 | 连续评论丢内容；反馈落错节点（挂到已被取代的旧任务） |

## 4. 根因

不是「代码写得乱」，而是**四类职责被压在同一批字符串常量上**：

1. **词汇**（有哪些取值）—— 分散在 6 处，其中 3 处是 `Record<string,string>` 字面量；
2. **判据**（如何从边推出状态）—— `type` / `supersededBy` / `count(*)` 三种并存，没有一处是权威；
3. **换算**（轮次怎么算）—— 公式重复 8 次，每次都是就地手写；
4. **呈现**（标签叫什么）—— 3 个渲染器各写一份映射。

只要「词汇」没有一个可被强制引用的源，后面三项就会持续各自复制。

## 5. 收敛方案

按职责拆成四个单向依赖的层，依赖方向 `vocabulary ← judgment ← derivation ← presentation`。

### L1 词汇（一次定义，强制引用）

```ts
// shared/feedback/kinds.ts —— 唯一的取值源
export const LINK_KINDS = ['reopen', 'comment', 'fork'] as const;   // 现行
export const LEGACY_LINK_KINDS = ['feedback'] as const;             // 只读兼容
export const LINK_LABEL: Record<LinkKind | LegacyLinkKind, string> = { ... };
```

三个动作：
- `LINK_TYPES`（V1 #2）改为从 `LINK_KINDS` 派生，不写字面量；
- `KIND_TAG`（V1 #4）删掉 `origin`/`current`，这两个不是边类型，移到渲染层自己的常量；
- `CHAIN_KIND`（V1 #5）删除，改用 `LINK_LABEL`；
- `import-json` 白名单（V1 #3）改用 `LINK_KINDS.includes()`；
- 加一条测试：从 `v14.sql` 正则抽取 CHECK 的取值集，断言与 `LINK_KINDS` 相等（S1 已有类似钉子，扩到双向）。

### L2 判据（一个函数回答「这条任务被取代了吗」）

新增 `isSupersededBy(task, links)` 或等价的 SQL 谓词，`childRoundCount` 与
顺链走尖**共用**它。搬队列的边必须被排除，且排除依据不能是 `note` 文本，
用新任务的 `ext_move_from` 指向本任务这一事实。

### L3 换算（一个 `nextRound(parent)`）

```ts
export function nextRound(parent: { round: number }): number { return parent.round + 1; }
```

八处调用点全部改用它。搬队列用 `sameRound(parent)`。两个函数名就把「新一轮 / 同一轮」
的语义写在调用处，不再靠 `+1+1` 让读者反推。

### L4 呈现（渲染器只消费 `LINK_LABEL` + `childRoundCount`）

三个渲染器保留（载体不同：终端文本 / DOM / 图），但**标签与判据都必须外部注入**，
不允许在渲染层写 `Record<kind, label>`。

## 6. 落地顺序与风险

| 步 | 内容 | 风险 | 验证 |
|---|---|---|---|
| A | V1 #3/#5 两个单行缺陷 | 无 | 加「导入 fork 边」「链视图 fork 标签」两个钉子测试 |
| B | L1 词汇收口（4 处改引用 + 1 条 CHECK 对齐测试） | 低 | 现有单测应全绿，无需迁移 |
| C | L2 判据收口（`childRoundCount` 排除搬队列边） | 中：契约字段值会变 | 先查现网 `SELECT COUNT(*) FROM task_links WHERE type='reopen' AND note LIKE 'moved to %'` |
| D | L3 换算收口（8 处） | 低（纯重构） | 逐点核对 round 值不变 |
| E | V4 搬队列换边类型 `move` | **高**：要 12-step 重建 `task_links` 并 backfill | 需版本化决策文档，与 S3 合并做 |
| F | V6/V7 前端改走 `postReopen` | 中：面板路径单测覆盖不到，需真实探针 | `skill nx-kv-panel-probe` |

**A 与 B 可以立刻做**，零迁移、零行为变化。
**C 会改变契约字段的值**，属于行为修正，需要单独一次发布说明。
**E 与 `docs/decisions/2026-12-01-feedback-kernel-redesign.md` 的 S3 是同一件事**，合并处理。

## 7. 不做什么

- **不合并三个渲染器**：输出载体不同（ANSI 文本 / DOM / SVG），共享词表即可，共享实现只会长出条件分支。
- **不引入 `Derivation` 抽象基类**：V1~V8 没有一条能靠继承解决，全是「数据与判据没有唯一源」。
  参考分支的基类解决的是插件跨进程事务，本仓没有那个约束。
- **不在本次动 `task_links` 的表结构**：V4 的修法需要迁移，必须与 S3 一起做，单做会把风险翻倍。

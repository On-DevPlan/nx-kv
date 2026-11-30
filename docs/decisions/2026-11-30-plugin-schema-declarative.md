# 插件表结构改为声明式对账（ensureTable）

日期：2026-11-30
范围：`packages/plugin-sdk/src/schema.ts`、四个内置插件的 `migrateStorage`、
`scripts/check-plugin-isolation.mjs`、`docs/pretask-plugins.md`

## 问题

插件表结构变更靠 `migrateStorage` 里手写 `CREATE TABLE IF NOT EXISTS`。这个语句对**已存在**
的表是空操作，于是「改了 DDL、忘了写迁移」的结果是：老用户的库永远是旧结构，而且**零报错**
——直到某天一条 `SELECT` 报 `no such column`。

宿主侧有一模一样的坑，但表现不同：v14 为了给 `task_links.type` 的 CHECK 加一个 `fork` 值，
不得不做 12-step 表重建。宿主迁移至少有版本号驱动、有 `db verify` 兜底；插件表因为「建一次
就完事」的错觉，连这个兜底都没有。

真实事故：2026-11-30 反馈插件的 v1 表带了 `note` / `quote` 两列，代码里早就删干净了，
真实库却一直留着——因为 `IF NOT EXISTS` 不会重建。

## 决定

**插件只声明「当前结构」，不写历史迁移链。** SDK 提供 `ensureTable(db, spec)` 做对账：

1. 表不存在 → 按 spec 建表 + 建索引；
2. 实际 SQL 与 spec 生成的 SQL 归一化后相等 → 零操作（只补缺失索引）；
3. 不等 → `SAVEPOINT` 内重建：建 `<name>__nxkv_rebuild` → 按**列名交集**搬数据 →
   `DROP` 旧表 → `RENAME` → 重建索引 → `RELEASE`；失败整体回滚；
4. 重建后按结构化判据（列 / 类型 / NOT NULL / 主键 / 索引存在性）复验，不一致即抛错。

配套约定：

- **判据是实际结构，不是 `fromVersion`**。所以「改声明忘写迁移」不可能静默。
- `storageVersion` 从此只表达语义搬迁（数据换位置），不再守结构。
- 声明里没有的列在重建时丢弃，报 `dropped`；进不了新约束的旧行用 `keepWhere` 过滤，
  报 `droppedRows`——由插件打 warn，不静默吞数据。
- 纯格式差异（引号、缩进）不算结构差异，避免无谓搬数据；重建后文本稳定，不会每次启动都重建。
- **手写 DDL 由门禁拦住**：`check-plugin-isolation` 扫插件 `src`，出现
  `CREATE/ALTER/DROP TABLE|INDEX|VIEW|TRIGGER` 即失败（注释已剥离）。

## 为什么不是「插件侧加版本号 + 报错」

只报错不修复的话，用户库会直接打不开插件（激活失败），而修复动作对作者是机械的。
既然 spec 已经是全部真相，重建就是唯一合理的默认动作；真正的取舍只有「丢弃哪些行」，
那由 `keepWhere` 显式声明。反过来说，`IF NOT EXISTS` + 版本号的做法把「结构正确」押在
人记得写迁移上，这是本决策要消除的东西。

## 为什么放在 SDK

`PluginDb` 也在 SDK：它是「宿主给插件的存储形状」，而 `ensureTable` 是「在这个形状上
声明结构」的原语——同层抽象，且不连库、不依赖任何驱动。门禁的 SDK 文件白名单因此从
`index.ts / client.ts` 扩到 `schema.ts`，其余约束（不得 import `node:`、不得出现业务表）不变。

## 迁移完成情况

| 插件 | 改动 |
|---|---|
| feedback | 边表 spec（含 `keepWhere` 淘汰 `kind='move'`），删掉手写 `SAVEPOINT` 重建 |
| task-template | 2 表 + 1 部分索引 |
| skill-ref | 3 表 |
| dir-annotate | 设置表（含 v3 的 `prompt_head/prompt_tail`，原先靠 `ALTER ADD COLUMN` 且不可重入）+ 2 张要求表 |

## 验证

- `tests/unit/plugin-sdk-schema.test.mjs`：10 例（建表 / 幂等 / 加列 / 删列 / 改 CHECK /
  索引定义变更 / AUTOINCREMENT 续号 / 格式差异不重建 / 失败回滚 / `keepWhere` 过滤）。
- `plugin-feedback-store.test.mjs`：造 v1 形状表 → `migrate` 后列集合、id、索引、move 行丢弃全对。
- 真实库副本探针：把 `plugin_feedback_edge` 退回 v1 形状（3 行，含 `note`/`quote`/`move`）→
  跑 `dist/server/index.js` 的 `migrateStorage` → 列删净、只留 reopen/comment 两行、索引齐全、
  二次调用零动作。
- 门禁自检：临时放一个手写 `CREATE TABLE` 的文件 → `check-plugin-isolation` 失败；删掉后恢复。

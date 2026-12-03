-- schema v27：task_links.type 把 `reopen` 更名为 `feedback`
--
-- 由来：v24 刚把历史别名 `feedback` 并进 `reopen`（当时两词指同一件事，二选一）。
-- 实际使用中 `feedback` 才是自然名：边的语义就是「验收反馈」，动作层同步更名为
-- `localtask feedback` / `POST /api/localtasks/feedback`，动作名与数据词表一致，
-- 不留「动词叫 reopen、kind 却是 feedback」的错位。这是对 v24 二选一的一次翻案，
-- 不是恢复旧别名——v24 之前 feedback 是**另一个入口**写的第三种值；现在它是
-- reopen 的**继任名**，语义、行为、存量数据一一对应。
--
-- 口径：存量 reopen → feedback（不改时间 / 方向 / 父子）。归一发生在**复制阶段**
-- （CASE 表达式），绝不能先对旧表 UPDATE——旧表的 CHECK 还认 reopen 不认 feedback，
-- UPDATE 自己就会撞 CHECK（2026-12-03 真机迁移翻车实录）。
-- ux_task_links_parent 对 src_id 唯一，一条派生边只可能有一种 type，
-- 改写不会撞 (src_id, dst_id, type) 主键。
--
-- SQLite 不能 ALTER CHECK → 沿用 v14/v23/v24/v25 的 12-step 重建。关系表无子引用。
--
-- 另：对外 JSON 形态的 `reopenCount` 字段（round = reopenCount + 1）**不改名**——
-- 它是旧 store 的兼容字段，与边的 type 词表是两个层面。
--
-- @decision docs/decisions/versions/2026-12-03-v27.md
PRAGMA defer_foreign_keys = ON;

-- @decision docs/decisions/versions/2026-12-03-v27.md
CREATE TABLE task_links_new (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','feedback','fork','move')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)
);

-- 复制即归一：reopen 在这里变成 feedback，旧表全程不被写。
INSERT INTO task_links_new (src_id, dst_id, type, created_at)
  SELECT src_id, dst_id,
         CASE WHEN type = 'reopen' THEN 'feedback' ELSE type END,
         created_at
  FROM task_links;

-- @decision docs/decisions/versions/2026-12-03-v27.md
DROP TABLE task_links;

ALTER TABLE task_links_new RENAME TO task_links;

-- 与 v14/v23/v24/v25 同口径的索引（一父约束 + 反查子任务）
CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);
CREATE INDEX ix_task_links_children ON task_links (dst_id);

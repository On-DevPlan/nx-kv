-- schema v24：task_links.type 删除历史别名 'feedback'（并入 reopen）
--
-- 由来：v14 之前「完成回调的反馈」与「重开」是两个入口、各写一个 type（feedback /
-- reopen），语义从第一天起就是同一件事——都是「对着已交付的任务提意见，派生新一轮」。
-- 之后两路并成 `localtask.reopen`，feedback 再没有写入方，但 CHECK 里的这一格留了下来：
--   · 读取方要一直多带一句「feedback 也要显示成反馈」（词表 / CLI / 面板 / 特性查询）；
--   · 导入旧 JSON 的 forkKind 可能是 feedback，于是又被当成一种独立种类对待。
-- 存量实测 0 行（本机 331 reopen / 11 move / 8 comment / 4 fork），删除面为零。
--
-- 口径：feedback 与 reopen 是同一个语义，回填直接并入 reopen（不改 note / 时间 / 方向）。
-- 因为 ux_task_links_parent 对 src_id 唯一，一条派生边只可能有一种 type，
-- 改写不会撞 (src_id, dst_id, type) 主键。
--
-- SQLite 不能 ALTER CHECK → 沿用 v14/v23 的 12-step 重建。关系表无子引用。
--
-- @decision docs/decisions/versions/2026-12-01-v24.md
PRAGMA defer_foreign_keys = ON;

-- 先归一再重建：CHECK 收紧后，任何残留的 feedback 行都会被新表的约束拒收。
UPDATE task_links SET type = 'reopen' WHERE type = 'feedback';

-- @decision docs/decisions/versions/2026-12-01-v24.md
CREATE TABLE task_links_new (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','reopen','fork','move')),
  note       TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)
);

INSERT INTO task_links_new (src_id, dst_id, type, note, created_at)
  SELECT src_id, dst_id, type, note, created_at FROM task_links;

-- @decision docs/decisions/versions/2026-12-01-v24.md
DROP TABLE task_links;

ALTER TABLE task_links_new RENAME TO task_links;

-- 与 v14/v23 同口径的索引（一父约束 + 反查子任务）
CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);
CREATE INDEX ix_task_links_children ON task_links (dst_id);

-- schema v23：task_links.type 扩 'move'（搬队列不再冒充 reopen）
--
-- 由来：「reopen」这一个字符串被两件不相干的事写入——
--   1. 反馈派生（localtask.reopen → deriveFeedback）：新一轮，父任务被取代；
--   2. 搬队列派生（localtask update --project → relocateTask）：同一轮换队列，
--      父任务只定格（cancelled + ext_move_from），不被取代。
--
-- 共用 type 让三个判据给出互相矛盾的答案：
--   · childRoundCount（按 type='reopen' 的入边计数）把搬队列算成一轮反馈；
--   · ext_superseded_by 为空 → 顺链走尖不认它；
--   · 链渲染查 LINK_LABEL['reopen']='反馈' → 搬队列节点标成「反馈」。
--
-- 口径（与 v14 加 fork 同一思路）：搬队列 = 「同一条任务换队列」，不是新一轮。
-- round 不变、不处置父任务的交付语义、不计入 childRoundCount。给它自己的 type，
-- 三个判据自然分叉开，而不是靠 note 文本互相猜。
--
-- 历史数据由 v23-data.ts 回填：按「新旧任务双向都带 ext_move_from + 旧任务无
-- ext_superseded_by」识别，不依赖 note 文本（note 是自由文本，不可作判据）。
--
-- SQLite 不能 ALTER CHECK → 沿用 v14 的 12-step 重建。关系表无子引用。
--
-- @decision docs/decisions/versions/2026-12-01-v23.md
PRAGMA defer_foreign_keys = ON;

CREATE TABLE task_links_new (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','reopen','feedback','fork','move')),
  note       TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)
);

INSERT INTO task_links_new (src_id, dst_id, type, note, created_at)
  SELECT src_id, dst_id, type, note, created_at FROM task_links;

-- @decision docs/decisions/versions/2026-12-01-v23.md
DROP TABLE task_links;

ALTER TABLE task_links_new RENAME TO task_links;

-- 与 v14 同口径的索引（一父约束 + 反查子任务）
CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);
CREATE INDEX ix_task_links_children ON task_links (dst_id);

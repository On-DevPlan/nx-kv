-- schema v24：任务来源从「带业务类型的边」降为「纯结构谱系」。
--
-- task_links 同时装了两件事：谁派生谁（结构）+ 为什么派生（语义 reopen/comment/feedback/fork）。
-- 后者是反馈插件的词汇，宿主不该懂 —— v14 仅仅为了给 CHECK 加一个 `fork` 值，就把整张表
-- 按 12-step 重建了一遍，这是「枚举长在错误的宿主上」最直接的证据。
--
-- v24 之后：宿主只记结构（task_lineage），语义由插件自己的 plugin_feedback_edge 承担。
-- 一父约束从「额外唯一索引」变成主键本身（child_id），普通任务没有行。
--
-- 注意本文件**不删 task_links**：migrator 先 conn.exec(sql)、再 step.apply()（migrator.ts:154），
-- 语义快照必须在 apply 里读旧表，DROP 也放在那里（见 v24-data.ts）。若把 DROP 挪回这里，
-- v24-data 的存在性断言会直接抛错，不会静默写出一份空快照。
--
-- parent_id 可空 + ON DELETE SET NULL：父任务被 purge 时保留行、只把来源标记为已消失。
-- 若用 CASCADE，子任务还在但「我从哪来」会永久消失 —— 结构事实不该随父行一起被删。
-- NULL 只表示「父已删除」，「没有父」是没有行（查询一律用 EXISTS，不要判 parent_id IS NOT NULL）。
--
-- @decision docs/decisions/versions/2026-11-30-v24.md
PRAGMA defer_foreign_keys = ON;

CREATE TABLE task_lineage (
  child_id   INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
  parent_id  INTEGER          REFERENCES tasks(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

-- 脏边（指向已不存在的任务）在这里就被 JOIN 滤掉，与 v24-data 的 refOf 同口径。
INSERT INTO task_lineage (child_id, parent_id, created_at)
  SELECT l.src_id, l.dst_id, l.created_at
    FROM task_links l
    JOIN tasks c ON c.id = l.src_id
    JOIN tasks p ON p.id = l.dst_id;

CREATE INDEX ix_task_lineage_parent ON task_lineage (parent_id);

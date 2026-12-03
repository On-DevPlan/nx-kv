-- schema v28：`move` 退出 task_links 词表，搬队列改**原地换归属**（不再派生、不写边）。
--
-- 定案：task_links 的语义是**谱系**——只记「一件活儿派生出另一件活儿」的边
-- （feedback / comment / fork，各自产生新的正文与工作单元）。搬队列不满足：
-- 搬完还是那件活儿、同一轮、同一份正文，它是**属性变更**不是关系。
-- 把它塞进谱系表是 v23 之前「冒充 reopen + note 文本」的妥协，v23 给独立 type
-- 只是让排除成为可能（childRoundCount / round 模板 / chain 渲染全在为
-- 「谱系表混进非谱系成员」付分支成本），没有消除排除本身。
--
-- 实现层：relocateTask 改走 `advanceSeq`（整行 UPDATE 换 (repo_topic_id, seq)，
-- 行主键不变——这是 v1 触发器 `trg_tasks_identity` 一直预留的通道）。子记录
-- （deps / goals / 附件 / 正文块）与谱系边按 rowid 引用，自动跟行走；
-- 旧地址 tombstone 不再产生。ext_move_from 保留做来源审计。
--
-- 历史回填（重指）：每条 move 边 (src=M 活行, dst=T 墓碑行)——
--   1. 解析映射：沿 move 边走到最终活行（连环搬家 A→B→C 一步收敛）；
--   2. **先删 move 边**——墓碑行的出边改挂 M 时，M 自己的 move 出边还在会撞
--      ux_task_links_parent（一个 src 只允许一条出边），所以必须先退役再重指；
--   3. 墓碑行的出边（T→P，T 当年的派生来源）与入边（S→T，对 T 的派生）改挂 M。
-- 墓碑行 T 保留（软删、不可见，ext_move_from 双向审计原样在位——`show` 旧地址的
-- 「已搬到哪」指引不受影响）。重指不会撞主键：move 边删净后 M 没有任何出边；
-- 每个 src 本就只有一条出边，改挂后依然一行一条。
--
-- SQLite 不能 ALTER CHECK → 沿用 12-step 重建。重建前必须先清 move 边——
-- 新表 CHECK 只认三值，复制阶段残留 move 行会被拒收。
--
-- @decision docs/decisions/versions/2026-12-03-v28.md
PRAGMA defer_foreign_keys = ON;

-- 每个墓碑行最终落到哪个活行：沿 move 边（dst=墓碑 → src=继任）递归到头。
CREATE TEMP TABLE mv_src AS
  WITH RECURSIVE r(t, m) AS (
    SELECT dst_id, src_id FROM task_links WHERE type = 'move'
    UNION
    SELECT r.t, l.src_id FROM r
      JOIN task_links l ON l.dst_id = r.m AND l.type = 'move'
  )
  SELECT t, m FROM r
   WHERE NOT EXISTS (SELECT 1 FROM task_links l2 WHERE l2.dst_id = r.m AND l2.type = 'move');

-- 谱系归位第一步：move 边整体退役（映射已落 TEMP 表）。
DELETE FROM task_links WHERE type = 'move';

-- 第二步：墓碑行的出边 / 入边改挂最终活行。
UPDATE task_links SET src_id = (SELECT m FROM mv_src WHERE t = task_links.src_id)
 WHERE src_id IN (SELECT t FROM mv_src);
UPDATE task_links SET dst_id = (SELECT m FROM mv_src WHERE t = task_links.dst_id)
 WHERE dst_id IN (SELECT t FROM mv_src);

DROP TABLE mv_src;

-- @decision docs/decisions/versions/2026-12-03-v28.md
CREATE TABLE task_links_new (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','feedback','fork')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)
);

INSERT INTO task_links_new (src_id, dst_id, type, created_at)
  SELECT src_id, dst_id, type, created_at FROM task_links;

-- @decision docs/decisions/versions/2026-12-03-v28.md
DROP TABLE task_links;

ALTER TABLE task_links_new RENAME TO task_links;

-- 与 v14/v23/v25/v27 同口径的索引（一父约束 + 反查子任务）
CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);
CREATE INDEX ix_task_links_children ON task_links (dst_id);

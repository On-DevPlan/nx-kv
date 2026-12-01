-- schema v25：task_links 删除 note 列
--
-- 由来：note 是「第 N 轮验收反馈」的边级副本（reopen 写用户意见，move 写
-- 'moved to <key>'）。2026-12-01 定案「反馈域只编排上下文、正文只写本轮」后，
-- 同一份反馈在库里出现了三个位置：
--   ① 子任务正文（`# 标题 反馈第 N 轮` + 本轮反馈）——交付与阅读用的那份
--   ② 父行 `tasks.feedback`（该轮完成总结）——轮次语义
--   ③ 边上的 `note`——没有任何读取方
-- 实测读取面：CLI `chain` 不打印 note、面板链视图只读 type、交付侧 rounds 段不读它。
-- 唯一的历史消费者是 `reorderRoundsForDelivery` 的文本启发式，而那个正则读的是正文
-- 里的 callout，不是边。v23 时还特意在注释里写明「不依赖 note 文本（note 是自由
-- 文本，不可作判据）」——既然如此，就不该继续写入它。
-- 保留成本：每个写入口都要传一个没人读的字符串，且它天然会与正文漂移（用户改正文，
-- note 不变）。删列让「反馈文本只有一个位置」成为 schema 级事实。
--
-- 数据不丢：note 内容与子任务正文的反馈段落重复；move 的 'moved to <key>' 是诊断
-- 字符串，归属真相在 `ext_move_from` / 目标队列里。
--
-- SQLite 不能 DROP COLUMN 后保留 CHECK/索引约束语义（3.35+ 虽支持 DROP COLUMN，
-- 但本表带 CHECK 复合约束），沿用 v14/v23/v24 的 12-step 重建。
--
-- @decision docs/decisions/versions/2026-12-01-v25.md
PRAGMA defer_foreign_keys = ON;

-- @decision docs/decisions/versions/2026-12-01-v25.md
CREATE TABLE task_links_new (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','reopen','fork','move')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)
);

INSERT INTO task_links_new (src_id, dst_id, type, created_at)
  SELECT src_id, dst_id, type, created_at FROM task_links;

-- @decision docs/decisions/versions/2026-12-01-v25.md
DROP TABLE task_links;

ALTER TABLE task_links_new RENAME TO task_links;

-- 与 v14/v23/v24 同口径的索引（一父约束 + 反查子任务）
CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);
CREATE INDEX ix_task_links_children ON task_links (dst_id);

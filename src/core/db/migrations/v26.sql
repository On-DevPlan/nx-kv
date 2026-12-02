-- schema v26：块索引表 body_blocks（评论锚的块身份）
--
-- 由来：评论要能**持久定位**到正文里的一段话（当前只有引文文本，人工对位）。
-- 要定位就得有块的稳定身份——但正文真相**不变**（仍是 markdown TEXT），所以块
-- 身份不能写进正文（会像 ZWSP 那样污染落库文本，外部消费者看到脏字符）。
--
-- 于是块身份落**旁路索引**：body_blocks 是正文的**派生物**——随时可从正文重建，
-- 丢了只降级为「引文模糊锚」，不损坏真相。每次保存正文时，在同一事务里重算：
--   旧索引 + 新正文 → reconcile（LCS 精确配对 + 相似度携带）→ 覆盖写回。
--
-- 为什么两种 kind 一张表：任务正文（tasks.body）与自有文档正文（ref_bodies.body）
-- 用**同一套分段规则与同一份 reconcile**（src/shared/blocks/），两张表会让两份
-- 逻辑漂。body_id 分别是 tasks.id（十进制）与 refs.id（ref_<16hex>）。
--
-- 外部绑定文档（origin='external'）不入索引：正文在库外、只读、不可锚。
--
-- 无回填：库里还没有任何块 ID（索引从第一次保存起物化）。读路径必须容忍缺索引。
--
-- @decision docs/decisions/versions/2026-12-02-v26.md
CREATE TABLE body_blocks (
  body_kind  TEXT    NOT NULL CHECK (body_kind IN ('task','ref')),  -- task: tasks.id；ref: refs.id
  body_id    TEXT    NOT NULL,
  seq        INTEGER NOT NULL,             -- 块序（0 起，每次保存重排）
  block_id   TEXT    NOT NULL,             -- 块 ID（16 hex 小写）
  hash       TEXT    NOT NULL,             -- 规范化块文本指纹（16 hex）
  excerpt    TEXT    NOT NULL DEFAULT '',  -- 规范化文本摘要（前 120 字，相似度配对用）
  PRIMARY KEY (body_kind, body_id, seq)
);

-- 同一篇正文内块 ID 唯一（reconcile 的幂等与自检判据）
CREATE UNIQUE INDEX ux_body_blocks_id ON body_blocks (body_kind, body_id, block_id);

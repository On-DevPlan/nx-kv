// 块索引（body_blocks）的行读写——**core 层只做行 I/O**，不含判定。
//
// 分段 / hash / reconcile 三个纯函数住在 src/shared/blocks/（同构层，前端与服务端
// 同一份）。core 不能反向 import shared（lint 硬规），所以这里刻意**不**实现
// 任何判定：调用方（docs / localtask 模块层）拿 shared 的纯函数算出行，再交给
// 本文件落库。
//
// 表是**派生物**：丢了可从正文重建（最坏退化成引文模糊锚），不承载真相。
import type { DbApi } from '../db/driver.js';

/** 正文的两种来源：任务正文 / 自有文档正文。 */
export type BodyKind = 'task' | 'ref';

/** 索引的一行（与 shared/blocks 的 BlockIndexRow 同形——core 不 import shared）。 */
export interface BodyBlockRow {
  /** 块序（0 起） */
  seq: number;
  /** 块 ID（16 hex 小写） */
  blockId: string;
  /** 规范化块文本指纹 */
  hash: string;
  /** 规范化文本摘要（相似度配对用） */
  excerpt: string;
}

/** 取某篇正文的索引行（按 seq 升序）。没有则空数组。 */
export function listBodyBlocks(conn: DbApi, kind: BodyKind, bodyId: unknown): BodyBlockRow[] {
  const id = String(bodyId ?? '');
  if (!id) return [];
  const rows = conn.all(
    `SELECT seq, block_id, hash, excerpt
       FROM body_blocks
      WHERE body_kind = :kind AND body_id = :id
      ORDER BY seq`,
    { kind, id },
  );
  return (rows || []).map((r: any) => ({
    seq: Number(r.seq) || 0,
    blockId: String(r.block_id || ''),
    hash: String(r.hash || ''),
    excerpt: String(r.excerpt || ''),
  }));
}

/**
 * 覆盖写某篇正文的索引行（先删后插，整体替换）。
 *
 * 整体替换而不是增量 diff：索引是派生物，整体替换天然幂等，也不会留下
 * 「删掉的块还占着 seq」的残影。调用方需保证与正文写入**同一事务**。
 */
export function replaceBodyBlocks(
  conn: DbApi,
  kind: BodyKind,
  bodyId: unknown,
  rows: readonly BodyBlockRow[],
): void {
  const id = String(bodyId ?? '');
  if (!id) return;
  conn.run('DELETE FROM body_blocks WHERE body_kind = :kind AND body_id = :id', { kind, id });
  for (const r of rows || []) {
    conn.run(
      `INSERT INTO body_blocks (body_kind, body_id, seq, block_id, hash, excerpt)
       VALUES (:kind, :id, :seq, :blockId, :hash, :excerpt)`,
      {
        kind,
        id,
        seq: Number(r.seq) || 0,
        blockId: String(r.blockId || ''),
        hash: String(r.hash || ''),
        excerpt: String(r.excerpt || ''),
      },
    );
  }
}

/** 删掉某篇正文的全部索引行（正文被删 / 清空时用）。 */
export function clearBodyBlocks(conn: DbApi, kind: BodyKind, bodyId: unknown): void {
  const id = String(bodyId ?? '');
  if (!id) return;
  conn.run('DELETE FROM body_blocks WHERE body_kind = :kind AND body_id = :id', { kind, id });
}

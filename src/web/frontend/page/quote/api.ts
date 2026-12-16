// 引用原文面板的 API 收口：块索引 + 单条任务正文（两条 GET，均只读）。
import { api } from '../../api/client.js';

/** 正文块索引行（接口原样返回；面板只用 seq/blockId，hash/excerpt 供解析层对齐形状）。 */
export interface TaskBlockRow {
  seq: number;
  blockId: string;
  hash: string;
  excerpt: string;
}

/** GET /api/localtasks/blocks?<q> */
export function getTaskBlocks(query: string): Promise<{ key?: string; id: number; blocks?: TaskBlockRow[] }> {
  return api(`/api/localtasks/blocks?${query}`);
}

/** GET /api/localtasks/item?<q>；没有这条任务时给 null。 */
export function getTaskItem(query: string): Promise<{ id?: number; key?: string; text?: string } | null> {
  return api(`/api/localtasks/item?${query}`).catch(() => null);
}
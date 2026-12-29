// 任务时间口径：最近活动时刻 = updatedAtMs / createdAtMs / 可读时间戳里的最大值。
// 单独成文件：近期活跃视图的「纳行」与「行序」读同一份实现，又不让 model 与
// recent-rank 互相 import 成环。
import type { LocalTask } from '../../types.js';

const STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

/** `"YYYY-MM-DD HH:mm:ss"`（本地时区）→ epoch ms；解析不了返回 0。 */
export function stampMs(v: unknown): number {
  const m = STAMP_RE.exec(String(v ?? '').trim());
  if (!m) return 0;
  return new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime();
}

/** 一条任务的最近活动时间（epoch ms）；没有时间 → 0。 */
export function taskActiveMs(t: LocalTask | null | undefined): number {
  if (!t) return 0;
  const vals: unknown[] = [t.updatedAtMs, t.createdAtMs, t.updatedAt, t.completedAt, t.consumedAt, t.createdAt];
  let max = 0;
  for (const v of vals) {
    if (typeof v === 'string') max = Math.max(max, stampMs(v));
    else max = Math.max(max, Number(v) || 0);
  }
  return max;
}

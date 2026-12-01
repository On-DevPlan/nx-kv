// schema v22 → v23 的数据迁移（在 v23.sql 的同一个事务里执行）。
//
// 任务：把历史上「搬队列」写下的 `type='reopen'` 边改成 `type='move'`。
//
// 为什么需要回填：relocateTask 从 T04 起就写 `type='reopen'`（注释自述「搬队列
// 是派生的特例」），而同一时刻 `childRoundCount` 按 `type='reopen'` 的入边计数
// —— 搬一次队列，旧任务就被判成「已有下一轮」。v23 给搬队列独立 type 后，
// 旧数据必须跟着改，否则新判据在存量库上仍会算错。
//
// 识别判据（三重，不依赖 note 文本）：
//   1. 新任务（src）ext 带 ext_move_from —— 搬队列会给派生出的新任务写去向；
//   2. 旧任务（dst）ext 也带 ext_move_from —— relocateTask 是**双向**写；
//   3. 旧任务 ext 没有 ext_superseded_by —— 反馈即使带 moveTo 也走取代，不写 move_from。
// 只满足 1 的是「反馈 + 改归属」（新任务带 moveTo，旧任务带 supersededBy），必须排除。
//
// ext 键名与 src/modules/localtask/infra/repo/rows.ts 的 EXT 常量一一对应；
// 此文件属 core 层，不 import 业务模块，故写字面量并在此处标注对齐关系。
//
// ext 不是合法 JSON 的行一律跳过：宁可留旧形状，也不吞掉原始数据。

/** 回填结果：改了多少条边、跳过多少条（ext 不可解析）。 */
export interface BackfillMoveLinksResult {
  move: number;
  skipped: number;
}

/**
 * 把搬队列写下的 reopen 边改标为 move。
 *
 * @param conn 迁移事务里的连接（core/db/driver 的 DbApi）
 */
export function backfillMoveLinks(conn: any): BackfillMoveLinksResult {
  const out: BackfillMoveLinksResult = { move: 0, skipped: 0 };
  const rows = conn.all(
    `SELECT l.src_id AS src, l.dst_id AS dst, s.ext AS src_ext, d.ext AS dst_ext
       FROM task_links l
       JOIN tasks s ON s.id = l.src_id
       JOIN tasks d ON d.id = l.dst_id
      WHERE l.type = 'reopen'`
  );
  for (const row of rows) {
    const srcExt = parseExt(row && row.src_ext);
    const dstExt = parseExt(row && row.dst_ext);
    if (!srcExt || !dstExt) {
      out.skipped++;
      continue;
    }
    if (!srcExt.ext_move_from || !dstExt.ext_move_from) continue;
    const superseded = dstExt.ext_superseded_by;
    if (superseded !== undefined && superseded !== null && superseded !== '') continue;
    conn.run(
      `UPDATE task_links SET type = 'move'
        WHERE src_id = :src AND dst_id = :dst AND type = 'reopen'`,
      { src: Number(row.src), dst: Number(row.dst) }
    );
    out.move++;
  }
  return out;
}

/** 解析 tasks.ext；非对象或非法 JSON 返回 null（调用方跳过该行）。 */
function parseExt(raw: unknown): Record<string, any> | null {
  try {
    const parsed = JSON.parse(String(raw || '{}'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, any>;
  } catch {
    return null;
  }
}

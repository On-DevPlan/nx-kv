// schema v21 → v22 的数据迁移（在 v22.sql 的同一个事务里执行）。
//
// 口径：
//   · **每一条 repos 行都必须带本机主键**（ext.ext_legacy_id）：它是「这条登记
//     本来是谁」的取证依据（persistStore 靠它认出改 key 前的旧行），也是面板
//     「编辑 / 删除」请求路径里的 :id；
//   · 缺主键的只有一类来源：队列在没有登记仓库的目录上自动补的行（localtask 侧
//     直接 INSERT，ext 写的是 '{}'，见 infra/repo/topics.ts）。写入方已同步修好，
//     这里补历史行；
//   · 组行（type='group'）同样补，前缀按类型分（repo → r_ / group → b_）；
//   · repo 行顺手补 ext_legacy_type='dev'（列 type 只二分 repo/group，dev/ref 语义
//     在 ext 里；缺省读侧本来就按 dev 兜底，这里只是把形状补齐）；
//   · ext 不是合法 JSON 的行**跳过不动**：宁可留着旧形状，也不吞掉人家的原始数据。
import { newId } from '../../ids.js';

/** 回填结果：各补了多少行。 */
export interface BackfillRepoIdsResult {
  repos: number;
  groups: number;
  skipped: number;
}

/**
 * 给缺 ext_legacy_id 的 repos 行补主键。
 *
 * @param conn 迁移事务里的连接（core/db/driver 的 DbApi）
 */
export function backfillRepoIds(conn: any): BackfillRepoIdsResult {
  const out: BackfillRepoIdsResult = { repos: 0, groups: 0, skipped: 0 };
  for (const row of conn.all('SELECT key, type, ext FROM repos')) {
    let ext: Record<string, any>;
    try {
      const parsed = JSON.parse(String((row && row.ext) || '{}'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        out.skipped++;
        continue;
      }
      ext = parsed;
    } catch {
      out.skipped++;
      continue;
    }
    const isGroup = String((row && row.type) || '') === 'group';
    let changed = false;
    if (!ext.ext_legacy_id) {
      ext.ext_legacy_id = newId(isGroup ? 'b' : 'r');
      changed = true;
    }
    if (!isGroup && !ext.ext_legacy_type) {
      ext.ext_legacy_type = 'dev';
      changed = true;
    }
    if (!changed) continue;
    conn.run('UPDATE repos SET ext = :ext WHERE key = :key', {
      ext: JSON.stringify(ext),
      key: String(row.key),
    });
    if (isGroup) out.groups++;
    else out.repos++;
  }
  return out;
}

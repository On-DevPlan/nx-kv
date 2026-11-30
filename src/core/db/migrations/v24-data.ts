// v24 数据步：把旧边上的语义快照交给反馈插件，然后删旧表。
//
// 为什么快照必须在这里而不是 v24.sql：migrator 先 conn.exec(sql)、再 step.apply()
// （migrator.ts:154），所以到这一步旧表还在。DROP 也放这里，保证「读 → 写快照 → 删」
// 在同一个事务里连续完成。若有人把 DROP 挪回 SQL，下面的存在性断言会直接抛错，
// 不会静默写出一份空快照让插件 deleteLegacy 掉。
//
// fork 不进快照：它是宿主的派生方式，结构已由 task_lineage 承载，插件不该有这个词。
// feedback 并进 reopen：两者都是「对这轮提意见并重开」，只是入口不同。
import type { DbApi } from '../driver.js';

const PLUGIN_ID = 'feedback';
const LEGACY_KIND = 'task_links';

/** 快照里允许出现的历史语义（fork 已被主动排除）。 */
const KIND_MAP: Record<string, 'reopen' | 'comment'> = {
  reopen: 'reopen',
  comment: 'comment',
  feedback: 'reopen',
};

/** 脏边（任务已不存在）超过这个比例就中止升级：宁可让用户修数据，也不要静默丢语义。 */
const MAX_ORPHAN_RATIO = 0.05;

export interface LegacyEdgeRef {
  topicKey: string;
  seq: number;
}

export interface LegacyEdge {
  child: LegacyEdgeRef;
  parent: LegacyEdgeRef;
  kind: 'reopen' | 'comment';
  createdAt: number;
}

/** tasks.id → 用户可见地址（主题 key + 队列内编号）。解析不到说明任务已被硬删。 */
function refOf(conn: DbApi, taskId: number): LegacyEdgeRef | null {
  const r = conn.get(
    `SELECT t.seq AS seq, tp.key AS topicKey
       FROM tasks t JOIN topics tp ON tp.id = t.repo_topic_id
      WHERE t.id = :id`,
    { id: taskId },
  );
  if (!r) return null;
  const seq = Number(r.seq);
  const topicKey = String(r.topicKey || '');
  if (!Number.isFinite(seq) || !seq || !topicKey) return null;
  return { topicKey, seq };
}

export function migrateTaskLineage(conn: DbApi): void {
  const hasTable = conn.get(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'task_links'",
  );
  if (!hasTable) {
    throw new Error(
      'v24：task_links 已不存在。DROP 必须留在 v24-data.ts（apply 阶段）—— 语义快照要在删表前读旧表',
    );
  }

  const rows = conn.all(
    `SELECT src_id AS src, dst_id AS dst, type AS kind, created_at AS at
       FROM task_links
      ORDER BY created_at, src_id`,
  );

  const cache = new Map<number, LegacyEdgeRef | null>();
  const resolve = (id: number): LegacyEdgeRef | null => {
    if (!cache.has(id)) cache.set(id, refOf(conn, id));
    return cache.get(id) ?? null;
  };

  const edges: LegacyEdge[] = [];
  let semantic = 0;
  let dropped = 0;
  let resolvable = 0;

  for (const r of rows) {
    const child = resolve(Number(r.src));
    const parent = resolve(Number(r.dst));
    const ok = !!child && !!parent;
    if (ok) resolvable += 1;

    const kind = KIND_MAP[String(r.kind)];
    if (!kind) continue; // fork：宿主的结构，不进插件语义表
    semantic += 1;
    if (!ok || !child || !parent) {
      dropped += 1;
      continue;
    }
    edges.push({ child, parent, kind, createdAt: Number(r.at) || 0 });
  }

  if (semantic > 0 && dropped / semantic > MAX_ORPHAN_RATIO) {
    throw new Error(
      `v24：${dropped}/${semantic} 条派生边指向已不存在的任务，超过 ${Math.round(
        MAX_ORPHAN_RATIO * 100,
      )}% 阈值；请先修复数据再升级`,
    );
  }
  if (dropped > 0) {
    console.warn(`[v24] ${dropped} 条派生边指向已不存在的任务，已跳过（共 ${semantic} 条语义边）`);
  }

  // v24.sql 的 INSERT 用的是同一套 JOIN。两处口径漂移（比如有人改了过滤条件）会在这里暴露，
  // 而不是留一份「结构搬了、语义没搬全」的残缺库。
  const lineageRow = conn.get('SELECT count(*) AS c FROM task_lineage');
  const lineage = Number((lineageRow && lineageRow.c) || 0);
  if (lineage !== resolvable) {
    throw new Error(
      `v24：task_lineage 有 ${lineage} 行，但可解析的旧边是 ${resolvable} 条 —— 两处迁移口径不一致`,
    );
  }

  conn.run(
    `INSERT INTO plugin_legacy_data (plugin_id, kind, payload_json, created_at)
     VALUES (:p, :k, :body, :at)
     ON CONFLICT(plugin_id, kind) DO UPDATE SET payload_json = excluded.payload_json`,
    {
      p: PLUGIN_ID,
      k: LEGACY_KIND,
      body: JSON.stringify({ version: 1, edges }),
      at: Date.now(),
    },
  );

  conn.run('DROP TABLE task_links');
}

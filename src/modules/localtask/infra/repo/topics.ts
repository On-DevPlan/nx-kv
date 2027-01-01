// 主题仓储（topics + topic_presence 的窄方法）。

import { db, txw } from './open.js';
import { normRepoPath, autoRepoKey } from '../../../../core/db/repo-match.js';
import { nowMs, msToStamp } from '../../../../core/db/time.js';
import { newId } from '../../../../core/ids.js';
import { TOPIC_EXT, parseExt, jsonText } from './rows.js';
import { listTaskRowsByTopic, listAllTaskRows } from './tasks.js';
import type { DbApi } from '../../../../core/db/driver.js';
import type { TaskObject } from './rows.js';

// 统一列清单：assembleTopic 读 camelCase 别名（createdAtMs/updatedAtMs），
// SELECT * 只有蛇形列名 —— 时间戳恒为空、面板排序失效都是从这里来的。
const TOPIC_SELECT = `SELECT id, key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
       deleted_at AS deletedAtMs, created_at AS createdAtMs, updated_at AS updatedAtMs
  FROM topics`;

/** 主题内部行（getTopicRow / ensureTopic 的出站形状；行字段可 any）。 */
export type TopicRow = Record<string, any>;

/** JSON 形态的主题对象（assembleTopic 的出站形状；显式声明避免 ReturnType 循环引用）。 */
export interface TopicObject {
  key: string;
  id: number;
  cwd: string;
  name: string;
  summary: string;
  submitSummary: string;
  manual: boolean;
  workflowState: string;
  workflowPlugins: any[];
  workflowRevision: number;
  createdAt: string;
  updatedAt: string;
  waiting: boolean;
  waitingUntil: string;
  waitingUntilMs: number;
  waitingSince: string;
  cancelRequested: boolean;
  ext: Record<string, any>;
  tasks: TaskObject[];
}

/** 轻量主题行（不含任务）。软删的按不存在处理（restore 经 ensureTopic）。 */
export function getTopicRow(key: string): TopicRow | null {
  return db().get(`${TOPIC_SELECT} WHERE key = :key AND deleted_at IS NULL`, { key });
}

/** 全部主题行（稳定序；不含软删）。 */
export function listTopicRows(): TopicRow[] {
  // #198：**只列目录队列**（repo topic）。组也是一条 topic（key=group:<组key>）但它没有
  // 物理目录（cwd 空），组页走 boardtasks 的 SQL 关联，不该当普通队列列进侧栏/CLI 列表。
  return db().all(`${TOPIC_SELECT} WHERE deleted_at IS NULL AND cwd <> '' ORDER BY id`);
}

/** #197：队列归属仓库的解析（显式优先 → cwd 匹配 → 自动登记 → local/<key> 兜底）。 */
function resolveRepoKey(conn: DbApi, cwd: string, explicit: string, key: string, at: number): string {
  if (explicit) return explicit;
  const repos = conn
    .all("SELECT key, path FROM repos WHERE type = 'repo' AND path <> ''")
    .map((r: any) => ({ key: String(r.key), path: String(r.path) }));
  const nc = normRepoPath(cwd);
  const matched = repos.find((r) => r.path && normRepoPath(r.path) === nc);
  if (matched) return matched.key;
  const taken = new Set<string>(conn.all('SELECT key FROM repos').map((r: any) => String(r.key)));
  const rk = autoRepoKey(cwd || key, taken);
  // 自动登记也要写全 ext：**ext_legacy_id 是本机行主键**（r_xxx）——少了它面板拿到的
  // id 是空串，编辑/删除请求变成 /api/repos/（无主键段）→ 路由匹配不上，行永远删不掉。
  // ext_legacy_type 同理：列 type 只二分 repo/group，dev/ref 语义在 ext 里。
  conn.run(
    `INSERT INTO repos (key, type, name, description, path, remote, sort_order, ext, state, version,
                        deleted_at, created_at, updated_at)
     VALUES (:key, 'repo', :name, '', :path, '', 0, :ext, '', 0, NULL, :at, :at)`,
    {
      key: rk,
      name: rk.slice('local/'.length),
      path: String(cwd || ''),
      ext: jsonText({ ext_legacy_id: newId('r'), ext_legacy_type: 'dev' }),
      at,
    },
  );
  return rk;
}

/**
 * 取（必要时新建）主题，返回内部行。
 * cwd 语义：**第一个路径为准**（稳定），后到的调用不覆盖已有 cwd。
 */
export function ensureTopic(
  key: string,
  { cwd = '', name = '', repoKey = '' }: { cwd?: string; name?: string; repoKey?: string } = {},
): { id: number; cwd: string; name: string; ext: Record<string, any> } {
  return txw((conn) => {
    const at = nowMs();
    let row: any = conn.get('SELECT id, cwd, name, ext, deleted_at FROM topics WHERE key = :key', { key });
    if (!row) {
      const ext: Record<string, any> = {};
      const resolvedRepo = resolveRepoKey(conn, cwd, repoKey, key, at);
        conn.run(
          `INSERT INTO topics (key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
                               deleted_at, created_at, updated_at)
           VALUES (:key, :repo, :cwd, NULL, :name, 1, :ext, '', 0, NULL, :at, :at)`,
          {
            key,
            repo: resolvedRepo,
            cwd: String(cwd || ''),
            name: String(name || (cwd ? String(cwd).split(/[\\/]/).pop() : key) || key),
            ext: jsonText(ext),
            at,
          }
        );
      row = conn.get('SELECT id, cwd, name, ext FROM topics WHERE key = :key', { key });
    } else if (row.deleted_at) {
      // 软删后再建同名队列 = 恢复那条行（同一个 key 就是同一个队列，任务/顺序都还在）
      conn.run('UPDATE topics SET deleted_at = NULL, updated_at = :at WHERE id = :id', { at, id: row.id });
      row = conn.get('SELECT id, cwd, name, ext FROM topics WHERE key = :key', { key });
    }
    if (row && cwd && !row.cwd) {
      conn.run('UPDATE topics SET cwd = :cwd, updated_at = :at WHERE id = :id', {
        cwd: String(cwd),
        at,
        id: row.id,
      });
      row = conn.get('SELECT id, cwd, name, ext FROM topics WHERE key = :key', { key });
    }
    return { id: Number(row.id), cwd: row.cwd || '', name: row.name || '', ext: parseExt(row.ext) };
  });
}

/**
 * 找/建**组队列** topic（#197）：组本身也是一个 topic。
 * key = 'group:<组 key>'，repo_key 指向组的 repos 行，cwd 空（组没有物理目录）。
 * 组的文档/提示词上下文直接挂这条 topic，组页查询用 tasks.group_topic_id 一次取完。
 */
export function ensureGroupTopic(groupKey: string, groupName = ''): { id: number; key: string } {
  const gk = String(groupKey || '').trim();
  if (!gk) throw new Error('ensureGroupTopic: 需要组 key');
  const key = `group:${gk}`;
  return txw((conn) => {
    const at = nowMs();
    const hit = conn.get('SELECT id, name FROM topics WHERE key = :k', { k: key });
    if (hit) {
      const at2 = nowMs();
      conn.run('UPDATE topics SET deleted_at = NULL WHERE id = :id AND deleted_at IS NOT NULL', { id: Number(hit.id) });
      // #200：组改名后要跟进 name，否则侧栏/CLI 里的组队列名永远停在旧名
      const freshName = String(groupName || gk);
      if (groupName && String(hit.name || '') !== freshName) {
        conn.run('UPDATE topics SET name = :n, updated_at = :at WHERE id = :id', { n: freshName, at: at2, id: Number(hit.id) });
      }
      return { id: Number(hit.id), key };
    }
    conn.run(
      `INSERT INTO topics (key, repo_key, cwd, group_key, name, next_seq, ext, state, version,
                           deleted_at, created_at, updated_at)
       VALUES (:key, :repo, '', :group, :name, 1, '{}', '', 0, NULL, :at, :at)`,
      { key, repo: gk, group: gk, name: String(groupName || gk), at },
    );
    const row = conn.get('SELECT id FROM topics WHERE key = :k', { k: key });
    return { id: Number(row.id), key };
  });
}

/** 组装 JSON 形态的主题对象（含 tasks / presence）。不存在返回 null。 */
export function getTopic(key: string): TopicObject | null {
  const conn = db();
  const row = getTopicRow(key);
  if (!row) return null;
  return assembleTopic(conn, row);
}

/** 按内部 id 取主题（链节点归属用）。 */
export function getTopicById(id: number): TopicObject | null {
  const conn = db();
  const row = conn.get(`${TOPIC_SELECT} WHERE id = :id AND deleted_at IS NULL`, { id });
  if (!row) return null;
  return assembleTopic(conn, row);
}

/**
 * 按内部 id 取主题的**轻量身份**（key / name / cwd），**不装载任务**。
 *
 * 只要「这条链节点属于哪个队列」时用它：getTopicById 会把整条队列（几百条任务的
 * 全量正文）装一遍，而链节点是按节点数反复问的 —— 反馈链越长、队列越大，链查询
 * 越慢（O(节点数 × 队列规模)），这是 #413「反馈内容渲染很慢」的服务端主因。
 */
export function getTopicBriefById(id: number): { key: string; name: string; cwd: string } | null {
  const row = db().get('SELECT key, name, cwd FROM topics WHERE id = :id AND deleted_at IS NULL', { id });
  if (!row) return null;
  return { key: String(row.key ?? ''), name: String(row.name ?? ''), cwd: String(row.cwd ?? '') };
}

/** 全部主题（JSON 形态）。任务与 presence 一次批量取，避免逐主题 N+1。 */
export function listTopics(): TopicObject[] {
  const conn = db();
  const rows = listTopicRows();
  if (!rows.length) return [];
  const tasksByTopic = new Map<number, TaskObject[]>();
  for (const x of listAllTaskRows(conn)) {
    const list = tasksByTopic.get(x.topicId) || [];
    list.push(x.task);
    tasksByTopic.set(x.topicId, list);
  }
  const presenceByTopic = new Map(
    conn.all('SELECT * FROM topic_presence').map((p) => [Number(p.topic_id), p])
  );
  return rows.map((row) =>
    assembleTopic(conn, row, {
      tasks: tasksByTopic.get(Number(row.id)) || [],
      presence: presenceByTopic.get(Number(row.id)) || null,
    })
  );
}

/** 行 + presence + 任务 + ext → JSON 形态主题（与旧 store.topics[key] 同形状）。 */
function assembleTopic(conn: DbApi, row: TopicRow, preloaded: { tasks: TaskObject[]; presence: any } | null = null): TopicObject {
  const ext = parseExt(row.ext);
  const presence = preloaded
    ? preloaded.presence
    : conn.get('SELECT * FROM topic_presence WHERE topic_id = :id', { id: row.id });
  const tasks: TaskObject[] = preloaded
    ? preloaded.tasks
    : listTaskRowsByTopic(Number(row.id), conn).map((x) => x.task);
  const order = Array.isArray(ext[TOPIC_EXT.TASK_ORDER]) ? ext[TOPIC_EXT.TASK_ORDER].map(Number) : [];
  const bySeq = new Map(tasks.map((t) => [t.id, t]));
  // 队列顺序 = ext_task_order；没进单子的（新插入 / 迁移来的老数据）按 seq 补尾
  const ordered: TaskObject[] = [];
  const seen = new Set<number>();
  for (const seq of order) {
    const t = bySeq.get(seq);
    if (t) {
      ordered.push(t);
      seen.add(seq);
    }
  }
  for (const t of tasks) {
    if (!seen.has(t.id)) ordered.push(t);
  }
  return {
    key: String(row.key),
    id: Number(row.id),
    cwd: String(row.cwd || ''),
    name: String(row.name || ''),
    summary: String(ext[TOPIC_EXT.LAST_SUMMARY] || ''),
    submitSummary: String(ext[TOPIC_EXT.SUBMIT_SUMMARY] || ''),
    manual: !!ext[TOPIC_EXT.MANUAL],
    workflowState: String(ext[TOPIC_EXT.WORKFLOW_STATE] || ''),
    workflowPlugins: Array.isArray(ext[TOPIC_EXT.WORKFLOW_PLUGINS]) ? ext[TOPIC_EXT.WORKFLOW_PLUGINS] : [],
    workflowRevision: Number(row.version) || 0,
    // 0 / 缺省 = "没发生过" → 空串（epoch 0 会显示成 1970 年）
    createdAt: Number(row.createdAtMs) > 0 ? msToStamp(Number(row.createdAtMs)) : '',
    updatedAt: Number(row.updatedAtMs) > 0 ? msToStamp(Number(row.updatedAtMs)) : '',
    waiting: !!(presence && presence.waiting),
    waitingUntil: presence && Number(presence.until_ms) > 0 ? msToStamp(Number(presence.until_ms)) : '',
    waitingUntilMs: presence ? Number(presence.until_ms || 0) : 0,
    waitingSince: presence && Number(presence.since_ms) > 0 ? msToStamp(Number(presence.since_ms)) : '',
    // cwds（见过的路径）保持 JSON 形状：库里只有主 cwd，历史路径不再有地方放
    cancelRequested: !!(presence && presence.cancel_requested),
    ext,
    tasks: ordered,
  };
}

/** updateTopic 的 patch 形状。 */
export interface TopicPatch {
  summary?: string;
  submitSummary?: string;
  manual?: boolean;
  workflowState?: string;
  workflowPlugins?: unknown[];
  revision?: number;
  bumpRevision?: boolean;
  taskOrder?: Array<number | string>;
  name?: string;
  cwd?: string;
}

/**
 * 更新主题级字段（轻量 patch，不触碰任务行）。
 * @param {object} patch
 *   { summary?, submitSummary?, manual?, workflowState?, workflowPlugins?,
 *     revision?(直接写 version), bumpRevision?:boolean, taskOrder?, name?, cwd? }
 */
export function updateTopic(key: string, patch: TopicPatch = {}): { id: number; version: number } | null {
  return txw((conn) => {
    const row = conn.get('SELECT id, ext, version FROM topics WHERE key = :key AND deleted_at IS NULL', { key });
    if (!row) return null;
    const ext = parseExt(row.ext);
    const sets: string[] = [];
    const params: Record<string, any> = { id: row.id, at: nowMs() };
    if (patch.summary !== undefined) ext[TOPIC_EXT.LAST_SUMMARY] = String(patch.summary ?? '');
    if (patch.submitSummary !== undefined) {
      ext[TOPIC_EXT.SUBMIT_SUMMARY] = String(patch.submitSummary ?? '');
    }
    if (patch.manual !== undefined) ext[TOPIC_EXT.MANUAL] = patch.manual ? 1 : 0;
    if (patch.workflowState !== undefined) {
      ext[TOPIC_EXT.WORKFLOW_STATE] = String(patch.workflowState || 'active');
    }
    if (patch.workflowPlugins !== undefined) {
      ext[TOPIC_EXT.WORKFLOW_PLUGINS] = Array.isArray(patch.workflowPlugins) ? patch.workflowPlugins : [];
    }
    if (patch.taskOrder !== undefined) {
      ext[TOPIC_EXT.TASK_ORDER] = (Array.isArray(patch.taskOrder) ? patch.taskOrder : []).map(Number);
    }
    sets.push('ext = :ext');
    params.ext = jsonText(ext);
    if (patch.bumpRevision) {
      sets.push('version = version + 1');
    } else if (patch.revision !== undefined) {
      sets.push('version = :version');
      params.version = Math.max(0, Number(patch.revision) || 0);
    }
    if (patch.name !== undefined) {
      sets.push('name = :name');
      params.name = String(patch.name ?? '');
    }
    if (patch.cwd !== undefined) {
      sets.push('cwd = :cwd');
      params.cwd = String(patch.cwd ?? '');
    }
    sets.push('updated_at = :at');
    conn.run(`UPDATE topics SET ${sets.join(', ')} WHERE id = :id`, params);
    const after = conn.get('SELECT version FROM topics WHERE id = :id', { id: row.id });
    return { id: Number(row.id), version: Number(after.version) };
  });
}

/**
 * 在事务里改队列顺序：`fn(order)` 收到当前 seq 数组，返回新数组（或原地改后返回）。
 * 典型用法：addTask 追加（push）、插队首（unshift）、拖动排序（splice）。
 * 必须与任务行的写入包在**同一个外层事务**里（调用方用 repo.tx 包裹），
 * 否则「行写成功、顺序没跟上」会破坏队列序。
 */
export function mutateOrder(key: string, fn: (order: number[]) => Array<number | string> | undefined): number[] {
  return txw((conn) => {
    const row = conn.get('SELECT id, ext FROM topics WHERE key = :key', { key });
    const ext = parseExt(row ? row.ext : '{}');
    const order: number[] = Array.isArray(ext[TOPIC_EXT.TASK_ORDER]) ? ext[TOPIC_EXT.TASK_ORDER].map(Number) : [];
    const next = fn(order) || order;
    ext[TOPIC_EXT.TASK_ORDER] = next.map(Number);
    conn.run('UPDATE topics SET ext = :ext, updated_at = :at WHERE key = :key', {
      ext: jsonText(ext),
      at: nowMs(),
      key,
    });
    return ext[TOPIC_EXT.TASK_ORDER];
  });
}

/**
 * 删主题：
 *   · 默认软删（deleted_at 打标，任务/依赖/presence 原样保留，ensureTopic 同名即恢复）；
 *   · purge=true 真删（FK 级联清任务/presence/goals）—— 只用于「全局池清空」这种
 *     同一个 key 永远会再出现的场景，否则下次 ensureTopic 会把旧任务复活。
 * @returns {boolean} 是否命中
 */
/** 把仓库名下全部未删 topic 的 name 对齐到仓库名（#297）。返回改动条数。 */
export function alignRepoTopicsName(repoKey: string, name: string): number {
  const rk = String(repoKey || '').trim();
  const fresh = String(name || '').trim();
  if (!rk || !fresh) return 0;
  return txw((conn) => {
    const r = conn.run(
      `UPDATE topics SET name = :name, updated_at = :at
        WHERE repo_key = :repoKey AND deleted_at IS NULL AND COALESCE(name, '') <> :name`,
      { name: fresh, repoKey: rk, at: nowMs() },
    );
    return Number(r.changes) || 0;
  });
}

export function deleteTopic(key: string, { purge = false }: { purge?: boolean } = {}): boolean {
  return txw((conn) => {
    if (purge) {
      const r = conn.run('DELETE FROM topics WHERE key = :key', { key });
      return Number(r.changes) > 0;
    }
    const at = nowMs();
    const r = conn.run(
      'UPDATE topics SET deleted_at = :at, updated_at = :at WHERE key = :key AND deleted_at IS NULL',
      { key, at }
    );
    return Number(r.changes) > 0;
  });
}


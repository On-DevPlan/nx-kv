// 主题任务的**关键字搜索**（@ 引用面板用）：SQL 侧过滤 + 最新排序 + 取前 N 条。
//
// 与 localtask.tasks 的区别：这里只回轻量行（seq / rowId / 标题 / 状态 / 时间），
// 不构造完整 task view、不算 ready（ready 需要整张依赖图，搜索面板不需要）。
// WHERE 走 repo_topic_id 索引；关键字用 LIKE 在库内过滤，不把整主题正文拉进浏览器。
import { db } from '../infra/repo/index.js';
import { resolveTopicKey } from '../paths.js';
import { badInput, notFound } from '../../../core/errors.js';
import { msToStamp } from '../../../core/db/time.js';
import { taskHeadingOf } from '../../../shared/task-title.js';

export interface SearchTopicTasksInput {
  key?: string;
  cwd?: string;
  q?: string;
  status?: string;
  sort?: 'latest' | 'queue';
  limit?: number;
}

export interface SearchTopicTaskRow {
  id: number;
  rowId: number;
  status: string;
  title: string;
  round: number;
  board: string;
  createdAt: string;
}

export interface SearchTopicTasksResult {
  key: string;
  name: string;
  cwd: string;
  total: number;
  limit: number;
  sort: 'latest' | 'queue';
  tasks: SearchTopicTaskRow[];
}

/** LIKE 通配符转义，再把用户显式的 `*` 折成 `%`（与前端搜索的 `a*b` 口径一致）。 */
function likeOf(token: string): string {
  const esc = token.replace(/[\\%_]/g, (m) => '\\' + m).replace(/\*/g, '%');
  return `%${esc}%`;
}

/** 关键词 → 一组 AND 条件（每个 token 命中正文或编号）。 */
function keywordWhere(q: string, params: unknown[]): string[] {
  const tokens = String(q || '').trim().split(/\s+/).filter(Boolean);
  return tokens.map((tok) => {
    const bare = tok.startsWith('#') ? tok.slice(1) : tok;
    const parts = ['t.body LIKE ? ESCAPE \'\\\''];
    params.push(likeOf(tok));
    if (/^\d+$/.test(bare)) {
      parts.push('t.seq = ?', "CAST(t.seq AS TEXT) LIKE ? ESCAPE '\\'");
      params.push(Number(bare), `${bare}%`);
    }
    return '(' + parts.join(' OR ') + ')';
  });
}

/**
 * 搜索一个主题的任务（不跨主题）。`sort=latest` 按创建时间倒序（同刻再按 seq 倒序），
 * 只取前 `limit` 条。
 */
export function searchTopicTasks({
  key: rawKey, cwd: rawCwd, q = '', status = '', sort = 'latest', limit = 20,
}: SearchTopicTasksInput = {}): SearchTopicTasksResult {
  const key = resolveTopicKey({ key: rawKey, cwd: rawCwd });
  const conn = db();
  const topic = conn.get('SELECT id, key, name, cwd FROM topics WHERE key = ? AND deleted_at IS NULL', [key]);
  if (!topic) throw notFound('主题不存在: ' + key);

  const where: string[] = ['t.repo_topic_id = ?', 't.deleted_at IS NULL'];
  const params: unknown[] = [Number(topic.id)];
  if (status) {
    if (!['pending', 'claimed', 'done', 'cancelled', 'plan'].includes(status)) {
      throw badInput(`status 不合法: ${status}`);
    }
    where.push('t.status = ?');
    params.push(status);
  }
  where.push(...keywordWhere(q, params));

  const whereSql = where.join(' AND ');
  const total = Number(conn.get(`SELECT COUNT(*) AS n FROM tasks t WHERE ${whereSql}`, params)?.n) || 0;

  const cap = Math.min(100, Math.max(1, Math.floor(Number(limit) || 20)));
  const order = sort === 'queue' ? 't.seq ASC' : 't.created_at DESC, t.seq DESC';
  const rows = conn.all(
    `SELECT t.id AS rowId, t.seq, t.status, t.body, t.round, t.created_at AS createdAtMs,
            gtp.group_key AS boardKey
       FROM tasks t
       LEFT JOIN topics gtp ON gtp.id = t.group_topic_id
      WHERE ${whereSql}
      ORDER BY ${order}
      LIMIT ?`,
    [...params, cap],
  );

  return {
    key: String(topic.key),
    name: String(topic.name || ''),
    cwd: String(topic.cwd || ''),
    total,
    limit: cap,
    sort,
    tasks: rows.map((r: any) => ({
      id: Number(r.seq),
      rowId: Number(r.rowId),
      status: String(r.status || ''),
      title: taskHeadingOf(r.body),
      round: Number(r.round) || 1,
      board: String(r.boardKey || ''),
      createdAt: msToStamp(Number(r.createdAtMs) || 0),
    })),
  };
}
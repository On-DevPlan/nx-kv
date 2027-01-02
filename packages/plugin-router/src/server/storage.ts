// router 插件自有存储：连接配置（策略 / baseUrl / model / apiKey）+ 决策流水。
//
// 表名前缀 plugin_router_；宿主只记 storageVersion。
// 路由节点（repo 级可增删改）在 nodes.ts——本文件只管连接与流水。
// apiKey 明文落本机插件库（与 nx-sk 的 key 纪律一致：都是本机自己用的凭据；不上传、不进日志）。
//
// v3 起每条决策额外存**完整输入上下文**（task/goal/check/evidence/params + 候选节点 +
// 策略与耗时 + 模型失败原因），下一轮开始时再把「这一轮实际发生了什么」回写到上一行的
// outcome_json——这样决策可以按上下文做量化对比，而不是只剩一句 route。
import type { PluginDb } from '@nx-kv/plugin-sdk';

export const STORAGE_VERSION = 3;

export type RouterStrategy = 'rule' | 'jev' | 'openai';
export const STRATEGIES: readonly RouterStrategy[] = ['rule', 'jev', 'openai'];

export interface RouterSettings {
  /** 决策策略：rule = 纯确定性规则；jev / openai = 调模型选节点 */
  strategy: RouterStrategy;
  /** Jev: https://jevmodel.org；OpenAI 兼容: https://api.openai.com/v1 */
  baseUrl: string;
  model: string;
  /** 明文；只在本机插件库里，settingsGet 不返回原文（只给 apiKeySet） */
  apiKey: string;
  /** 模型超时（毫秒，300~4000；hook 总线单 provider 预算 5s） */
  timeoutMs: number;
}

export const DEFAULT_SETTINGS: RouterSettings = {
  strategy: 'rule',
  baseUrl: '',
  model: '',
  apiKey: '',
  // 与 nx-sk 的 Jev 默认超时对齐（8000ms）：真机 jev-latest 一次 1.4~6.9s，3s 经常被掐。
  timeoutMs: 8000,
};

export interface RouterDecisionRow {
  id: number;
  taskId: number;
  at: number;
  checkCount: number;
  route: string;
  reason: string;
  source: string;
  directive: string;
  forbid: string[];
  prompt: string;
  evidenceHead: string;
  evidenceChanged: number;
  /** v3：决策时的仓库 / 主题定位（便于按仓库过滤与量化） */
  repoKey: string;
  topicKey: string;
  taskText: string;
  strategy: string;
  nodesSource: string;
  /** v3：本轮候选节点 key（按库内顺序） */
  candidates: string[];
  /** v3：完整输入上下文（JSON：phase/task/goal/check/evidence/params/prevRoute） */
  contextJson: string;
  /** v3：模型调用耗时（规则策略为 0） */
  latencyMs: number;
  /** v3：模型失败原因（空 = 没失败 / 没走模型） */
  modelError: string;
  /** v3：下一轮回写的实际结果（JSON；空 = 还没到下一轮） */
  outcomeJson: string;
}

export function migrateStorage(db: PluginDb, fromVersion: number): number {
  if (fromVersion < 1) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS plugin_router_settings (
         id          INTEGER PRIMARY KEY CHECK (id = 1),
         model_url   TEXT    NOT NULL DEFAULT '',
         timeout_ms  INTEGER NOT NULL DEFAULT 3000,
         updated_at  INTEGER NOT NULL
       )`,
    );
    db.exec(
      `CREATE TABLE IF NOT EXISTS plugin_router_decisions (
         id               INTEGER PRIMARY KEY AUTOINCREMENT,
         task_id          INTEGER NOT NULL,
         at               INTEGER NOT NULL,
         check_count      INTEGER NOT NULL DEFAULT 0,
         route            TEXT    NOT NULL,
         reason           TEXT    NOT NULL DEFAULT '',
         source           TEXT    NOT NULL DEFAULT 'rule',
         directive        TEXT    NOT NULL DEFAULT '',
         forbid           TEXT    NOT NULL DEFAULT '[]',
         prompt           TEXT    NOT NULL DEFAULT '',
         evidence_head    TEXT    NOT NULL DEFAULT '',
         evidence_changed INTEGER NOT NULL DEFAULT 0
       )`,
    );
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_plugin_router_decisions_task
         ON plugin_router_decisions (task_id, at DESC)`,
    );
  }
  if (fromVersion < 2) {
    // v2：连接配置拆成标准 baseUrl / model / apiKey + 策略；节点表按仓库存路由节点。
    // 旧的 model_url 是「整条自定义路由端点」，迁移时当作 baseUrl（用户可再改）。
    db.exec(`ALTER TABLE plugin_router_settings ADD COLUMN strategy TEXT NOT NULL DEFAULT 'rule'`);
    db.exec(`ALTER TABLE plugin_router_settings ADD COLUMN base_url TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_settings ADD COLUMN model TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_settings ADD COLUMN api_key TEXT NOT NULL DEFAULT ''`);
    db.exec(`UPDATE plugin_router_settings SET base_url = model_url WHERE base_url = '' AND model_url <> ''`);
    db.exec(
      `CREATE TABLE IF NOT EXISTS plugin_router_nodes (
         id          INTEGER PRIMARY KEY AUTOINCREMENT,
         repo_key    TEXT    NOT NULL DEFAULT '',
         node_key    TEXT    NOT NULL,
         label       TEXT    NOT NULL,
         description TEXT    NOT NULL DEFAULT '',
         directive   TEXT    NOT NULL DEFAULT '',
         forbid      TEXT    NOT NULL DEFAULT '[]',
         prompt      TEXT    NOT NULL DEFAULT '',
         kind        TEXT    NOT NULL DEFAULT 'auto',
         enabled     INTEGER NOT NULL DEFAULT 1,
         position    INTEGER NOT NULL DEFAULT 0,
         updated_at  INTEGER NOT NULL
       )`,
    );
    db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_plugin_router_nodes_key
         ON plugin_router_nodes (repo_key, node_key)`,
    );
  }
  if (fromVersion < 3) {
    // v3：决策流水补「输入上下文 + 策略元信息 + 下一轮回写的结果」。
    // 全部带默认值——老行照常可读，只是没有上下文可回溯。
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN repo_key TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN topic_key TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN task_text TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN strategy TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN nodes_source TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN candidates TEXT NOT NULL DEFAULT '[]'`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN context_json TEXT NOT NULL DEFAULT '{}'`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN latency_ms INTEGER NOT NULL DEFAULT 0`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN model_error TEXT NOT NULL DEFAULT ''`);
    db.exec(`ALTER TABLE plugin_router_decisions ADD COLUMN outcome_json TEXT NOT NULL DEFAULT ''`);
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_plugin_router_decisions_repo
         ON plugin_router_decisions (repo_key, at DESC)`,
    );
  }
  return STORAGE_VERSION;
}

function normalizeStrategy(raw: unknown): RouterStrategy {
  const s = String(raw || '').trim();
  return (STRATEGIES as readonly string[]).includes(s) ? (s as RouterStrategy) : DEFAULT_SETTINGS.strategy;
}

export function readSettings(db: PluginDb): RouterSettings {
  const row = db.get('SELECT * FROM plugin_router_settings WHERE id = 1') as Record<string, unknown> | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  const timeoutMs = Number(row.timeout_ms);
  // legacy：v1 的 model_url 在 v2 里已回填到 base_url；这里再兜一次未迁移的库。
  const baseUrl = String(row.base_url || row.model_url || '');
  return {
    strategy: normalizeStrategy(row.strategy),
    baseUrl,
    model: String(row.model || ''),
    apiKey: String(row.api_key || ''),
    timeoutMs: Number.isFinite(timeoutMs)
      ? Math.min(Math.max(Math.floor(timeoutMs), 300), 4000)
      : DEFAULT_SETTINGS.timeoutMs,
  };
}

/** settingsGet 的对外形状：key 只给「是否已设」，绝不回显原文。 */
export interface PublicRouterSettings {
  strategy: RouterStrategy;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKeySet: boolean;
}

export function publicSettingsOf(s: RouterSettings): PublicRouterSettings {
  return {
    strategy: s.strategy,
    baseUrl: s.baseUrl,
    model: s.model,
    timeoutMs: s.timeoutMs,
    apiKeySet: !!s.apiKey,
  };
}

export interface SettingsPatch {
  strategy?: unknown;
  baseUrl?: unknown;
  model?: unknown;
  apiKey?: unknown;
  timeoutMs?: unknown;
}

/** 合并 + 归一设置补丁（写路径与「测试连通」共用，保证校验口径一致）。 */
export function mergeSettings(cur: RouterSettings, patch: SettingsPatch): RouterSettings {
  const strategy = patch.strategy === undefined ? cur.strategy : normalizeStrategy(patch.strategy);
  const baseUrlRaw = patch.baseUrl === undefined ? cur.baseUrl : String(patch.baseUrl || '').trim();
  const baseUrl = baseUrlRaw.replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) throw new Error('baseUrl 必须是 http(s) 地址');
  if (baseUrl.length > 500) throw new Error('baseUrl 过长（≤500）');
  const model = patch.model === undefined ? cur.model : String(patch.model || '').trim().slice(0, 120);
  const apiKey = patch.apiKey === undefined ? cur.apiKey : String(patch.apiKey || '').trim().slice(0, 400);
  const rawTimeout = patch.timeoutMs === undefined ? cur.timeoutMs : Number(patch.timeoutMs);
  // 上限 15000：prompt-plug-hook 的总线预算已放到 20s（npm/goals prompt-hook），插件自己的
  // 超时不超过它就不会被总线提前掐掉；真机 jev-latest 1.4~6.9s，默认 8000 与 nx-sk 一致。
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(Math.max(Math.floor(rawTimeout), 300), 15000)
    : DEFAULT_SETTINGS.timeoutMs;
  return { strategy, baseUrl, model, apiKey, timeoutMs };
}

/**
 * 写设置。apiKey 三态：undefined = 保持不变；'' = 清空；其它 = 覆盖。
 * 策略由用户显式选，不因为 key 空了就自动改回 rule。
 */
export function writeSettings(db: PluginDb, patch: SettingsPatch): RouterSettings {
  const next = mergeSettings(readSettings(db), patch);
  db.run(
    `INSERT INTO plugin_router_settings (id, model_url, timeout_ms, strategy, base_url, model, api_key, updated_at)
     VALUES (1, '', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       timeout_ms = excluded.timeout_ms,
       strategy   = excluded.strategy,
       base_url   = excluded.base_url,
       model      = excluded.model,
       api_key    = excluded.api_key,
       updated_at = excluded.updated_at`,
    [next.timeoutMs, next.strategy, next.baseUrl, next.model, next.apiKey, Date.now()],
  );
  return next;
}

// ─── 决策流水 ─────────────────────────────────────────────────────────────

export type DecisionInput = Omit<RouterDecisionRow, 'id' | 'outcomeJson'>;

/** 写一条决策，返回新行 id（下一轮用它回写结果）。 */
export function appendDecision(db: PluginDb, d: DecisionInput): number {
  const res = db.run(
    `INSERT INTO plugin_router_decisions
       (task_id, at, check_count, route, reason, source, directive, forbid, prompt,
        evidence_head, evidence_changed, repo_key, topic_key, task_text, strategy,
        nodes_source, candidates, context_json, latency_ms, model_error, outcome_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')`,
    [
      d.taskId,
      d.at,
      d.checkCount,
      d.route,
      d.reason,
      d.source,
      d.directive,
      JSON.stringify(d.forbid || []),
      d.prompt,
      d.evidenceHead,
      d.evidenceChanged,
      d.repoKey,
      d.topicKey,
      d.taskText,
      d.strategy,
      d.nodesSource,
      JSON.stringify(d.candidates || []),
      d.contextJson,
      d.latencyMs,
      d.modelError,
    ],
  );
  const id = Number(res?.lastInsertRowid) || 0;
  // 每任务只留最近 50 条（量化看最近的就够，避免库无限长大）
  db.run(
    `DELETE FROM plugin_router_decisions
      WHERE task_id = ?
        AND id NOT IN (SELECT id FROM plugin_router_decisions WHERE task_id = ? ORDER BY id DESC LIMIT 50)`,
    [d.taskId, d.taskId],
  );
  return id;
}

/** 下一轮开始时，把「上一轮之后实际发生了什么」回写到上一行（决策 → 结果的闭环）。 */
export function updateDecisionOutcome(db: PluginDb, id: number, outcomeJson: string): void {
  if (!Number.isFinite(id) || id <= 0) return;
  db.run('UPDATE plugin_router_decisions SET outcome_json = ? WHERE id = ?', [String(outcomeJson || ''), Number(id)]);
}

function jsonArrayOf(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

function rowToDecision(row: Record<string, unknown>): RouterDecisionRow {
  return {
    id: Number(row.id) || 0,
    taskId: Number(row.task_id) || 0,
    at: Number(row.at) || 0,
    checkCount: Number(row.check_count) || 0,
    route: String(row.route || ''),
    reason: String(row.reason || ''),
    source: String(row.source || 'rule'),
    directive: String(row.directive || ''),
    forbid: jsonArrayOf(row.forbid),
    prompt: String(row.prompt || ''),
    evidenceHead: String(row.evidence_head || ''),
    evidenceChanged: Number(row.evidence_changed) || 0,
    repoKey: String(row.repo_key || ''),
    topicKey: String(row.topic_key || ''),
    taskText: String(row.task_text || ''),
    strategy: String(row.strategy || ''),
    nodesSource: String(row.nodes_source || ''),
    candidates: jsonArrayOf(row.candidates),
    contextJson: String(row.context_json || '{}'),
    latencyMs: Number(row.latency_ms) || 0,
    modelError: String(row.model_error || ''),
    outcomeJson: String(row.outcome_json || ''),
  };
}

export function listDecisions(db: PluginDb, taskId: number, limit = 20): RouterDecisionRow[] {
  const n = Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 50) : 20;
  const rows = db.all('SELECT * FROM plugin_router_decisions WHERE task_id = ? ORDER BY id DESC LIMIT ?', [taskId, n]);
  return (Array.isArray(rows) ? rows : []).map(rowToDecision);
}

export function lastDecision(db: PluginDb, taskId: number): RouterDecisionRow | null {
  const row = db.get('SELECT * FROM plugin_router_decisions WHERE task_id = ? ORDER BY id DESC LIMIT 1', [taskId]);
  return row ? rowToDecision(row as Record<string, unknown>) : null;
}

/** 设置页的「决策日志」：跨任务最近 N 条，可按仓库过滤。 */
export function listRecentDecisions(db: PluginDb, limit = 50, repoKey = ''): RouterDecisionRow[] {
  const n = Number.isFinite(limit) ? Math.min(Math.max(Math.floor(limit), 1), 200) : 50;
  const repo = String(repoKey || '');
  const rows = repo
    ? db.all('SELECT * FROM plugin_router_decisions WHERE repo_key = ? ORDER BY id DESC LIMIT ?', [repo, n])
    : db.all('SELECT * FROM plugin_router_decisions ORDER BY id DESC LIMIT ?', [n]);
  return (Array.isArray(rows) ? rows : []).map(rowToDecision);
}

/** 决策概览（设置页顶部的小数字）：总数 / 按节点 / 按来源 / 模型失败数 / 有结果回写的比例。 */
export interface DecisionStats {
  total: number;
  byRoute: Array<{ route: string; count: number }>;
  bySource: Array<{ source: string; count: number }>;
  modelErrors: number;
  withOutcome: number;
  outcomeImproved: number;
}

export function decisionStats(db: PluginDb, repoKey = ''): DecisionStats {
  const repo = String(repoKey || '');
  const where = repo ? 'WHERE repo_key = ?' : '';
  const params = repo ? [repo] : [];
  const total = Number((db.get(`SELECT COUNT(*) AS n FROM plugin_router_decisions ${where}`, params) as { n?: number })?.n) || 0;
  const byRoute = (db.all(
    `SELECT route, COUNT(*) AS n FROM plugin_router_decisions ${where} GROUP BY route ORDER BY n DESC`,
    params,
  ) || []).map((r) => ({ route: String(r.route || ''), count: Number(r.n) || 0 }));
  const bySource = (db.all(
    `SELECT source, COUNT(*) AS n FROM plugin_router_decisions ${where} GROUP BY source ORDER BY n DESC`,
    params,
  ) || []).map((r) => ({ source: String(r.source || ''), count: Number(r.n) || 0 }));
  const modelErrors =
    Number((db.get(`SELECT COUNT(*) AS n FROM plugin_router_decisions ${where ? `${where} AND` : 'WHERE'} model_error <> ''`, params) as { n?: number })?.n) || 0;
  const withOutcome =
    Number((db.get(`SELECT COUNT(*) AS n FROM plugin_router_decisions ${where ? `${where} AND` : 'WHERE'} outcome_json <> ''`, params) as { n?: number })?.n) || 0;
  const outcomeImproved =
    Number((db.get(
      `SELECT COUNT(*) AS n FROM plugin_router_decisions ${where ? `${where} AND` : 'WHERE'} outcome_json LIKE '%"progressed":true%'`,
      params,
    ) as { n?: number })?.n) || 0;
  return { total, byRoute, bySource, modelErrors, withOutcome, outcomeImproved };
}

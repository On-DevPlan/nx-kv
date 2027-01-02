// router 插件自有存储：连接配置（策略 / baseUrl / model / apiKey）+ 决策流水。
//
// 表名前缀 plugin_router_；宿主只记 storageVersion。
// 路由节点（repo 级可增删改）在 nodes.ts——本文件只管连接与流水。
// apiKey 明文落本机插件库（与 nx-sk 的 key 纪律一致：都是本机自己用的凭据；不上传、不进日志）。
import type { PluginDb } from '@nx-kv/plugin-sdk';

export const STORAGE_VERSION = 2;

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
  timeoutMs: 3000,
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

/**
 * 写设置。apiKey 三态：undefined = 保持不变；'' = 清空；其它 = 覆盖。
 * 策略由用户显式选，不因为 key 空了就自动改回 rule。
 */
export function writeSettings(db: PluginDb, patch: SettingsPatch): RouterSettings {
  const cur = readSettings(db);
  const strategy = patch.strategy === undefined ? cur.strategy : normalizeStrategy(patch.strategy);
  const baseUrlRaw = patch.baseUrl === undefined ? cur.baseUrl : String(patch.baseUrl || '').trim();
  const baseUrl = baseUrlRaw.replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) throw new Error('baseUrl 必须是 http(s) 地址');
  if (baseUrl.length > 500) throw new Error('baseUrl 过长（≤500）');
  const model = patch.model === undefined ? cur.model : String(patch.model || '').trim().slice(0, 120);
  const apiKey = patch.apiKey === undefined ? cur.apiKey : String(patch.apiKey || '').trim().slice(0, 400);
  const rawTimeout = patch.timeoutMs === undefined ? cur.timeoutMs : Number(patch.timeoutMs);
  // 上限 4000：hook 总线的单 provider 预算是 5s——模型更慢时会被总线掐掉、整段 rt 丢失。
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.min(Math.max(Math.floor(rawTimeout), 300), 4000)
    : DEFAULT_SETTINGS.timeoutMs;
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
    [timeoutMs, strategy, baseUrl, model, apiKey, Date.now()],
  );
  return { strategy, baseUrl, model, apiKey, timeoutMs };
}

// ─── 决策流水 ─────────────────────────────────────────────────────────────

export function appendDecision(db: PluginDb, d: Omit<RouterDecisionRow, 'id'>): void {
  db.run(
    `INSERT INTO plugin_router_decisions
       (task_id, at, check_count, route, reason, source, directive, forbid, prompt, evidence_head, evidence_changed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    ],
  );
  // 每任务只留最近 50 条
  db.run(
    `DELETE FROM plugin_router_decisions
      WHERE task_id = ?
        AND id NOT IN (SELECT id FROM plugin_router_decisions WHERE task_id = ? ORDER BY id DESC LIMIT 50)`,
    [d.taskId, d.taskId],
  );
}

function rowToDecision(row: Record<string, unknown>): RouterDecisionRow {
  let forbid: string[] = [];
  try {
    const parsed = JSON.parse(String(row.forbid || '[]'));
    if (Array.isArray(parsed)) forbid = parsed.map((x) => String(x));
  } catch {
    forbid = [];
  }
  return {
    id: Number(row.id) || 0,
    taskId: Number(row.task_id) || 0,
    at: Number(row.at) || 0,
    checkCount: Number(row.check_count) || 0,
    route: String(row.route || ''),
    reason: String(row.reason || ''),
    source: String(row.source || 'rule'),
    directive: String(row.directive || ''),
    forbid,
    prompt: String(row.prompt || ''),
    evidenceHead: String(row.evidence_head || ''),
    evidenceChanged: Number(row.evidence_changed) || 0,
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

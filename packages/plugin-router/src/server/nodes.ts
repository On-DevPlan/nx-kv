// router 插件的路由节点：repo 级可增删改的「本轮该做什么」条目。
//
// 与 storage.ts 分工：本文件只管节点（类型 / CRUD / 出厂默认），storage.ts 管连接配置与决策流水。
// 节点是**数据**不是代码枚举——用户按仓库维护，决策时从节点里挑一个。
import type { PluginDb } from '@nx-kv/plugin-sdk';

export const MAX_NODES = 50;

/** 节点性质：规则策略靠它识别「外部证据 / 内部打磨 / 收口」；auto = 按 key 推断。 */
export type NodeKind = 'auto' | 'external' | 'internal' | 'consolidate';
export const NODE_KINDS: readonly NodeKind[] = ['auto', 'external', 'internal', 'consolidate'];

export interface RouterNode {
  id: number;
  repoKey: string;
  key: string;
  label: string;
  description: string;
  directive: string;
  forbid: string[];
  /** 节点附加提示词正文（可省；选了该节点时追加在指令后） */
  prompt: string;
  kind: NodeKind;
  enabled: boolean;
  position: number;
}

export interface RouterNodeInput {
  id?: number;
  key: string;
  label: string;
  description?: string;
  directive?: string;
  forbid?: unknown;
  prompt?: string;
  kind?: unknown;
  enabled?: boolean;
}

const NODE_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/;

function normalizeKind(raw: unknown): NodeKind {
  const k = String(raw || '').trim();
  return (NODE_KINDS as readonly string[]).includes(k) ? (k as NodeKind) : 'auto';
}

function normalizeForbid(raw: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string') list = raw.split('\n');
  const out: string[] = [];
  for (const item of list) {
    const text = String(item ?? '').trim();
    if (!text) continue;
    out.push(text.slice(0, 200));
    if (out.length >= 10) break;
  }
  return out;
}

function rowToNode(row: Record<string, unknown>): RouterNode {
  let forbid: string[] = [];
  try {
    const parsed = JSON.parse(String(row.forbid || '[]'));
    if (Array.isArray(parsed)) forbid = parsed.map((x) => String(x));
  } catch {
    forbid = [];
  }
  return {
    id: Number(row.id) || 0,
    repoKey: String(row.repo_key || ''),
    key: String(row.node_key || ''),
    label: String(row.label || ''),
    description: String(row.description || ''),
    directive: String(row.directive || ''),
    forbid,
    prompt: String(row.prompt || ''),
    kind: normalizeKind(row.kind),
    enabled: Number(row.enabled) !== 0,
    position: Number(row.position) || 0,
  };
}

export function listNodes(db: PluginDb, repoKey: string): RouterNode[] {
  const rows = db.all(
    'SELECT * FROM plugin_router_nodes WHERE repo_key = ? ORDER BY position ASC, id ASC',
    [String(repoKey || '')],
  );
  return (Array.isArray(rows) ? rows : []).map(rowToNode);
}

function enabledOf(rows: RouterNode[]): RouterNode[] {
  return rows.filter((n) => n.enabled);
}

/**
 * 决策用的节点（读路径，不写盘）：
 *   ① 本仓库有行：只用本仓库的启用节点；**有行但全禁用 = 用户的显式关闭**，不补默认、不回落全局；
 *   ② 本仓库没有行：用全局节点的启用项；
 *   ③ 全局也没有行：用内存里的出厂默认（不写库——一次 check 不该往用户库里灌 7 行数据）。
 */
export function decisionNodes(
  db: PluginDb,
  repoKey: string,
): { nodes: RouterNode[]; source: 'db' | 'global' | 'default' } {
  const ownRows = listNodes(db, repoKey);
  if (ownRows.length) return { nodes: enabledOf(ownRows), source: 'db' };
  if (repoKey) {
    const globalRows = listNodes(db, '');
    if (globalRows.length) return { nodes: enabledOf(globalRows), source: 'global' };
  }
  return { nodes: defaultNodes(repoKey), source: 'default' };
}

/** UI 用的节点：本仓库自己的行（含禁用项，否则界面上没法重新启用）；没有行 → 出厂默认占位。 */
export function nodesForUi(db: PluginDb, repoKey: string): { nodes: RouterNode[]; source: 'db' | 'default' } {
  const rows = listNodes(db, repoKey);
  if (rows.length) return { nodes: rows, source: 'db' };
  return { nodes: defaultNodes(repoKey), source: 'default' };
}

export function saveNode(db: PluginDb, repoKey: string, input: RouterNodeInput): RouterNode {
  const repo = String(repoKey || '');
  const key = String(input.key || '').trim().toLowerCase();
  if (!NODE_KEY_RE.test(key)) throw new Error('节点 key 只能是小写字母/数字/下划线/短横线（≤40，字母数字开头）');
  const label = String(input.label || '').trim().slice(0, 120);
  if (!label) throw new Error('节点需要一个名称（label）');
  const description = String(input.description || '').trim().slice(0, 500);
  const directive = String(input.directive || '').trim().slice(0, 2000);
  const prompt = String(input.prompt || '').trim().slice(0, 4000);
  const forbid = normalizeForbid(input.forbid);
  const kind = normalizeKind(input.kind);
  const enabled = input.enabled === undefined ? true : !!input.enabled;
  const at = Date.now();
  const existing = db.get('SELECT id FROM plugin_router_nodes WHERE repo_key = ? AND node_key = ?', [repo, key]) as
    | { id?: number }
    | undefined;
  const id = Number(input.id) || 0;
  if (id > 0) {
    const row = db.get('SELECT id FROM plugin_router_nodes WHERE id = ? AND repo_key = ?', [id, repo]) as
      | { id?: number }
      | undefined;
    if (!row) throw new Error(`节点不存在：${id}`);
    if (existing && Number(existing.id) !== id) throw new Error(`节点 key 已被占用：${key}`);
    db.run(
      `UPDATE plugin_router_nodes
          SET node_key = ?, label = ?, description = ?, directive = ?, forbid = ?, prompt = ?, kind = ?, enabled = ?, updated_at = ?
        WHERE id = ? AND repo_key = ?`,
      [key, label, description, directive, JSON.stringify(forbid), prompt, kind, enabled ? 1 : 0, at, id, repo],
    );
    return rowToNode(db.get('SELECT * FROM plugin_router_nodes WHERE id = ?', [id]) as Record<string, unknown>);
  }
  if (existing) throw new Error(`节点 key 已存在：${key}`);
  const count =
    Number((db.get('SELECT COUNT(*) AS n FROM plugin_router_nodes WHERE repo_key = ?', [repo]) as { n?: number })?.n) || 0;
  if (count >= MAX_NODES) throw new Error(`每个仓库最多 ${MAX_NODES} 个节点`);
  const maxPos =
    Number((db.get('SELECT MAX(position) AS p FROM plugin_router_nodes WHERE repo_key = ?', [repo]) as { p?: number })?.p) ||
    0;
  db.run(
    `INSERT INTO plugin_router_nodes
       (repo_key, node_key, label, description, directive, forbid, prompt, kind, enabled, position, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [repo, key, label, description, directive, JSON.stringify(forbid), prompt, kind, enabled ? 1 : 0, maxPos + 1, at],
  );
  const row = db.get('SELECT * FROM plugin_router_nodes WHERE repo_key = ? AND node_key = ?', [repo, key]) as Record<
    string,
    unknown
  >;
  return rowToNode(row);
}

export function deleteNode(db: PluginDb, repoKey: string, id: number): boolean {
  const before = db.get('SELECT id FROM plugin_router_nodes WHERE id = ? AND repo_key = ?', [
    Number(id),
    String(repoKey || ''),
  ]);
  if (!before) return false;
  db.run('DELETE FROM plugin_router_nodes WHERE id = ? AND repo_key = ?', [Number(id), String(repoKey || '')]);
  return true;
}

/** 出厂默认节点（只在库里没有行时作为占位；nodesSeed 或首次编辑/切换启用时才写库）。 */
export const DEFAULT_NODES: ReadonlyArray<Omit<RouterNode, 'id' | 'repoKey' | 'position'>> = [
  {
    key: 'web_research',
    label: '外部调研',
    description: '联网查清一个具体外部事实/做法，给结论与来源',
    directive:
      '用联网搜索查清一个具体的外部事实/做法（项目依赖的库、协议、同类实现或官方文档），给出结论 + 来源链接，并据此落一处具体改动或明确的下一步。',
    forbid: ['不要再用新增/修改测试或跑门禁当作本轮唯一产出', '不要把搜索结果原样贴一遍而不落结论'],
    prompt: '',
    kind: 'external',
    enabled: true,
  },
  {
    key: 'browser_walkthrough',
    label: '浏览器走查',
    description: '浏览器自动化真实走一遍页面/文档，留截图证据',
    directive:
      '用浏览器自动化真实打开并走一遍目标页面或文档，截图或摘录证据写进本轮 summary；把发现的问题写成可复现步骤。',
    forbid: ['不要只读代码想象页面行为', '不要再用自测结果代替真实走查'],
    prompt: '',
    kind: 'external',
    enabled: true,
  },
  {
    key: 'real_data_probe',
    label: '真实数据探针',
    description: '真实输入走主路径，记录实际输出与预期差异',
    directive:
      '用真实数据/真实输入走一遍主路径（真实文件、真实命令、真实用户路径），记录实际输出与预期差异并写进 summary。',
    forbid: ['不要只跑构造出来的小样例'],
    prompt: '',
    kind: 'external',
    enabled: true,
  },
  {
    key: 'independent_review',
    label: '独立评审',
    description: '派独立评审 sub agent，按 10 分制打分并给扣分项',
    directive:
      '派一个独立评审 sub agent，只给它任务原文 + 本轮产出（diff/测试输出/截图）+ 验收标准；按 10 分制打分并把扣分项当作本轮路线图。',
    forbid: ['不要只凭自己的判断宣布完成'],
    prompt: '',
    kind: 'external',
    enabled: true,
  },
  {
    key: 'perf_bench',
    label: '性能测量',
    description: '针对一个可度量点做前后对比测量',
    directive: '针对一个可度量点做测量（前后数字、数据量、耗时），把数字与改法写进 summary。',
    forbid: [],
    prompt: '',
    kind: 'internal',
    enabled: true,
  },
  {
    key: 'refactor_cleanup',
    label: '清理与重构',
    description: '清理死代码/重复实现/命名/边界，保持用例全绿',
    directive: '清理一处死代码/重复实现/命名/边界处理，给出 diff 与理由并保证既有用例全绿。',
    forbid: [],
    prompt: '',
    kind: 'internal',
    enabled: true,
  },
  {
    key: 'consolidate',
    label: '收口',
    description: '最终评审 + 收敛到可交付，写清遗留后 done',
    directive: '时间到了：做最终独立评审，把改动收敛到可交付、可复现、可交接，写清遗留后 localtask done。',
    forbid: ['不要在这时开新功能'],
    prompt: '',
    kind: 'consolidate',
    enabled: true,
  },
];

function defaultNodes(repoKey: string): RouterNode[] {
  return DEFAULT_NODES.map((n, i) => ({
    id: 0,
    repoKey,
    key: n.key,
    label: n.label,
    description: n.description,
    directive: n.directive,
    forbid: [...n.forbid],
    prompt: n.prompt,
    kind: n.kind,
    enabled: n.enabled,
    position: i + 1,
  }));
}

/** 铺默认节点：只补缺失的 key，不动用户改过的节点。 */
export function seedDefaultNodes(db: PluginDb, repoKey: string): { added: number; total: number } {
  const repo = String(repoKey || '');
  const existing = new Set(listNodes(db, repo).map((n) => n.key));
  let added = 0;
  for (const node of DEFAULT_NODES) {
    if (existing.has(node.key)) continue;
    saveNode(db, repo, { ...node, forbid: node.forbid });
    added += 1;
  }
  return { added, total: existing.size + added };
}

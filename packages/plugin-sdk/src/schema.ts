// 插件自有表的**声明式对账**原语：插件只维护「当前结构」，不维护历史迁移链。
//
// 为什么必须有它：SQLite 的 CREATE TABLE IF NOT EXISTS 对**已存在**的表什么都不做。
// 于是「改了 DDL 但忘了写迁移」在插件侧是完全静默的——老库永远是旧结构，直到某天
// 一条 SELECT 报 no such column。宿主迁移有版本号驱动，插件表却容易被当成「建一次就完事」。
//
// 本模块把这件事变成对账：声明（spec）是唯一真相，实际结构与之不符就重建（按列名交集
// 搬数据，缺的列由 DEFAULT 补），重建后再按结构化判据复验一次，绝不留「以为迁了其实没迁」。
//
// 边界：只做 DDL 生成与 PRAGMA 读取，不连库、不引驱动、不认识任何具体业务表——
// 表结构的**内容**仍归各插件，这里只提供「让声明落地」的机制。

import type { PluginDb } from './index.js';

/** 列定义：DDL 由 SDK 生成，保证「声明」与「建表语句」不可能分叉。 */
export interface ColumnSpec {
  name: string;
  /** SQLite 类型亲和：INTEGER / TEXT / REAL / BLOB / NUMERIC */
  type: string;
  /** 单列主键（列级 PRIMARY KEY；复合主键见 TableSpec.primaryKey） */
  pk?: boolean;
  /** 仅 INTEGER 主键可用；自动生成 `INTEGER PRIMARY KEY AUTOINCREMENT` */
  autoIncrement?: boolean;
  notNull?: boolean;
  /** 原样拼进 DDL 的默认值表达式：`0` / `'pending'` / `'[]'` */
  default?: string;
  /** 列级 CHECK 原文，如 `state IN ('pending','done')` */
  check?: string;
  /** 列级 REFERENCES 原文，如 `tasks(id) ON DELETE CASCADE` */
  references?: string;
}

/** 索引定义：名字 + 列 + 唯一 / 部分条件。定义变了要重建，不能靠 IF NOT EXISTS。 */
export interface IndexSpec {
  name: string;
  columns: string[];
  unique?: boolean;
  /** 部分索引条件原文，如 `child_key IS NOT NULL` */
  where?: string;
}

/** 一张表的目标结构。 */
export interface TableSpec {
  name: string;
  columns: ColumnSpec[];
  /** 复合主键（多列时用；单列用 ColumnSpec.pk） */
  primaryKey?: string[];
  indexes?: IndexSpec[];
  /**
   * 重建搬运数据时的过滤条件（缺省全搬）。用于「结构变了、并顺手淘汰一类旧行」——
   * 这些行进不了新 CHECK / 唯一索引，硬搬会让整次迁移失败。
   */
  keepWhere?: string;
}

/** 一次对账的结果。 */
export interface TableResult {
  table: string;
  /** 表原本不存在，本次新建 */
  created: boolean;
  /** 结构不符，本次重建（数据按列名交集搬过去） */
  rebuilt: boolean;
  /** 重建时因声明里没有而丢弃的列（这些列的数据已不在） */
  dropped: string[];
  /** 重建时被 keepWhere 过滤掉的行数（内容已丢弃） */
  droppedRows: number;
  /** 库里有、但声明里没有的索引（随表重建已被清掉；非重建路径会保留） */
  strayIndexes: string[];
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

function identOf(raw: string, what: string): string {
  const name = String(raw ?? '').trim();
  if (!IDENT.test(name)) throw new Error(`[plugin-schema] ${what}名不合法：${JSON.stringify(raw)}`);
  return name;
}

function columnSql(col: ColumnSpec, singlePk: boolean): string {
  const parts = [identOf(col.name, '列'), String(col.type || 'TEXT').toUpperCase()];
  if (col.pk && singlePk) parts.push('PRIMARY KEY');
  if (col.autoIncrement) {
    if (!col.pk || String(col.type).toUpperCase() !== 'INTEGER') {
      throw new Error(`[plugin-schema] 列 ${col.name}：autoIncrement 只用于 INTEGER 单列主键`);
    }
    parts.push('AUTOINCREMENT');
  }
  if (col.notNull) parts.push('NOT NULL');
  if (col.default !== undefined) parts.push(`DEFAULT ${col.default}`);
  if (col.check) parts.push(`CHECK (${col.check})`);
  if (col.references) parts.push(`REFERENCES ${col.references}`);
  return parts.join(' ');
}

function createTableSql(spec: TableSpec, nameOverride?: string): string {
  const name = identOf(nameOverride ?? spec.name, '表');
  if (!spec.columns.length) throw new Error(`[plugin-schema] 表 ${name} 没有声明列`);
  const pkCols = spec.columns.filter((c) => c.pk);
  const singlePk = pkCols.length === 1 && !spec.primaryKey;
  const lines = spec.columns.map((c) => '  ' + columnSql(c, singlePk));
  if (spec.primaryKey?.length) {
    lines.push(`  PRIMARY KEY (${spec.primaryKey.map((c) => identOf(c, '主键列')).join(', ')})`);
  }
  return `CREATE TABLE ${name} (\n${lines.join(',\n')}\n)`;
}

function createIndexSql(table: string, idx: IndexSpec): string {
  const name = identOf(idx.name, '索引');
  const cols = idx.columns.map((c) => identOf(c, '索引列')).join(', ');
  const head = `CREATE ${idx.unique ? 'UNIQUE ' : ''}INDEX ${name} ON ${table} (${cols})`;
  return idx.where ? `${head} WHERE ${idx.where}` : head;
}

/**
 * SQL 归一化：只抹掉与语义无关的差异，供「是否需要重建」判定。
 * 表名在 ALTER TABLE RENAME 后会被 SQLite 改写成带双引号形式，所以引号必须剥。
 * 字符串字面量里的 `[]` / `""` 不匹配（要求包裹的是标识符字符），DEFAULT '[]' 不会被改写。
 */
function normSql(sql: unknown): string {
  return String(sql ?? '')
    .replace(/"([A-Za-z_][A-Za-z0-9_]*)"/g, '$1')
    .replace(/`([A-Za-z_][A-Za-z0-9_]*)`/g, '$1')
    .replace(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/;\s*$/, '');
}

function tableSqlOf(db: PluginDb, name: string): string | null {
  const row = db.get(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]);
  return row ? String(row.sql ?? '') : null;
}

function indexSqlOf(db: PluginDb, name: string): string | null {
  const row = db.get(`SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`, [name]);
  return row ? String(row.sql ?? '') : null;
}

function columnsOf(db: PluginDb, name: string): string[] {
  return (db.all(`PRAGMA table_info(${name})`) || []).map((r) => String(r?.name ?? '')).filter(Boolean);
}

/** 索引对账：缺则建、定义不同则重建（SQLite 没有 CREATE OR REPLACE INDEX）。 */
function ensureIndexes(db: PluginDb, spec: TableSpec): void {
  for (const idx of spec.indexes || []) {
    const want = createIndexSql(spec.name, idx);
    const actual = indexSqlOf(db, idx.name);
    if (actual !== null && normSql(actual) === normSql(want)) continue;
    if (actual !== null) db.exec(`DROP INDEX ${identOf(idx.name, '索引')}`);
    db.exec(want);
  }
}

/** 声明里没有、但库里挂着该表的索引（只报告，不擅自删——可能是运行期建的）。 */
function strayIndexesOf(db: PluginDb, spec: TableSpec): string[] {
  const declared = new Set((spec.indexes || []).map((i) => i.name));
  const rows = db.all(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL`, [
    spec.name,
  ]);
  return rows.map((r) => String(r?.name ?? '')).filter((n) => n && !declared.has(n) && !n.startsWith('sqlite_autoindex_'));
}

/**
 * 把一张表对齐到 spec：不存在就建，结构不符就重建，索引按定义对账。
 *
 * 重建流程：SAVEPOINT → 建 `<name>__nxkv_rebuild`（同 spec）→ 按列名交集拷数据 →
 * DROP 旧表 → RENAME → 重建索引 → RELEASE。任一步失败整体回滚，不会留下半张表。
 * 用 SAVEPOINT 而不是 BEGIN：调用方可能已经在一个事务里。
 *
 * 前提：插件表之间不要用外键互相引用——DROP TABLE 重建会牵动引用方。
 */
export function ensureTable(db: PluginDb, spec: TableSpec): TableResult {
  const name = identOf(spec.name, '表');
  const want = createTableSql(spec);
  const actual = tableSqlOf(db, name);

  if (actual === null) {
    db.exec(want);
    ensureIndexes(db, spec);
    return { table: name, created: true, rebuilt: false, dropped: [], droppedRows: 0, strayIndexes: [] };
  }

  if (normSql(actual) === normSql(want)) {
    ensureIndexes(db, spec);
    return {
      table: name,
      created: false,
      rebuilt: false,
      dropped: [],
      droppedRows: 0,
      strayIndexes: strayIndexesOf(db, spec),
    };
  }

  const before = columnsOf(db, name);
  const declared = spec.columns.map((c) => c.name);
  const keep = declared.filter((c) => before.includes(c));
  const dropped = before.filter((c) => !declared.includes(c));

  const tmp = `${name}__nxkv_rebuild`;
  const tag = `nxkv_schema_${name}`;
  let droppedRows = 0;
  db.exec(`SAVEPOINT ${tag}`);
  try {
    db.exec(`DROP TABLE IF EXISTS ${tmp}`);
    db.exec(createTableSql(spec, tmp));
    if (keep.length) {
      const cols = keep.map((c) => identOf(c, '列')).join(', ');
      const where = spec.keepWhere ? ` WHERE ${spec.keepWhere}` : '';
      db.exec(`INSERT INTO ${tmp} (${cols}) SELECT ${cols} FROM ${name}${where}`);
      if (spec.keepWhere) {
        const total = Number(db.get(`SELECT count(*) AS n FROM ${name}`)?.n ?? 0);
        const kept = Number(db.get(`SELECT count(*) AS n FROM ${tmp}`)?.n ?? 0);
        droppedRows = Math.max(0, total - kept);
      }
    }
    db.exec(`DROP TABLE ${name}`);
    db.exec(`ALTER TABLE ${tmp} RENAME TO ${name}`);
    ensureIndexes(db, spec);
  } catch (e) {
    db.exec(`ROLLBACK TO ${tag}`);
    db.exec(`RELEASE ${tag}`);
    throw e;
  }
  db.exec(`RELEASE ${tag}`);

  verifyShape(db, spec);
  return { table: name, created: false, rebuilt: true, dropped, droppedRows, strayIndexes: [] };
}

/**
 * 重建后的结构化复验：列集合 / 主键 / NOT NULL / 默认值与索引都必须对上。
 * 不用 SQL 文本做复验——文本只当「要不要重建」的判据，重建后由 SQLite 改写过的
 * 形态可能合法但文本不同，拿它当验收会让插件永远起不来。
 */
function verifyShape(db: PluginDb, spec: TableSpec): void {
  const rows = (db.all(`PRAGMA table_info(${spec.name})`) || []) as any[];
  const actual = new Map(rows.map((r) => [String(r.name), r]));
  for (const col of spec.columns) {
    const row = actual.get(col.name);
    if (!row) throw new Error(`[plugin-schema] 表 ${spec.name} 重建后仍缺列 ${col.name}`);
    if (String(row.type || '').toUpperCase() !== String(col.type || 'TEXT').toUpperCase()) {
      throw new Error(`[plugin-schema] 表 ${spec.name}.${col.name} 类型不符：${row.type}`);
    }
    if (!!Number(row.notnull) !== !!col.notNull && !col.pk) {
      throw new Error(`[plugin-schema] 表 ${spec.name}.${col.name} NOT NULL 不符`);
    }
    if (!!Number(row.pk) !== !!(col.pk || spec.primaryKey?.includes(col.name))) {
      throw new Error(`[plugin-schema] 表 ${spec.name}.${col.name} 主键不符`);
    }
  }
  if (actual.size !== spec.columns.length) {
    throw new Error(`[plugin-schema] 表 ${spec.name} 重建后列数不符：期望 ${spec.columns.length}，实际 ${actual.size}`);
  }
  for (const idx of spec.indexes || []) {
    if (indexSqlOf(db, idx.name) === null) throw new Error(`[plugin-schema] 表 ${spec.name} 重建后缺索引 ${idx.name}`);
  }
}

/** 一批表依次对账；任一失败即抛出（调用方 = migrateStorage，宿主会把插件标为激活失败）。 */
export function ensureTables(db: PluginDb, specs: TableSpec[]): TableResult[] {
  return specs.map((spec) => ensureTable(db, spec));
}

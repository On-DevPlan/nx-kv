// 目录批注插件的自有设置表（插件包自己的结构，宿主只记版本号）。
// 结构在 TABLES 里声明一次，改列由 ensureTable 对账重建（见 SDK schema.ts 的说明）。
import { ensureTables, type TableSpec } from '@nx-kv/plugin-sdk';
import type { PluginDb } from '@nx-kv/plugin-sdk';
import { DEFAULT_PROMPT_HEAD, DEFAULT_PROMPT_TAIL, REQUIREMENT_TABLES } from './requirements.js';

export interface DirAnnotateSettings {
  /** 文件树是否显示以 . 开头的隐藏项 */
  showHidden: boolean;
  /** 生成任务正文时是否带「当前目录」 */
  includeDir: boolean;
  /** 生成任务标题前缀（如「【批注】」），空 = 不加 */
  titlePrefix: string;
  /** 目录要求提示词开头（支持 {{repoName}} / {{entryCount}}） */
  promptHead: string;
  /** 目录要求提示词结尾 */
  promptTail: string;
}

export const STORAGE_VERSION = 3;

const SETTINGS_TABLE: TableSpec = {
  name: 'dir_annotate_settings',
  columns: [
    { name: 'id', type: 'INTEGER', pk: true, check: 'id = 1' },
    { name: 'show_hidden', type: 'INTEGER', notNull: true, default: '0', check: 'show_hidden IN (0, 1)' },
    { name: 'include_dir', type: 'INTEGER', notNull: true, default: '1', check: 'include_dir IN (0, 1)' },
    { name: 'title_prefix', type: 'TEXT', notNull: true, default: "''" },
    { name: 'prompt_head', type: 'TEXT', notNull: true, default: "''" },
    { name: 'prompt_tail', type: 'TEXT', notNull: true, default: "''" },
    { name: 'updated_at', type: 'INTEGER', notNull: true },
  ],
};

const DEFAULTS: DirAnnotateSettings = {
  showHidden: false,
  includeDir: true,
  titlePrefix: '',
  promptHead: DEFAULT_PROMPT_HEAD,
  promptTail: DEFAULT_PROMPT_TAIL,
};

export function migrateStorage(db: PluginDb, _fromVersion: number): number {
  ensureTables(db, [SETTINGS_TABLE, ...REQUIREMENT_TABLES]);
  return STORAGE_VERSION;
}

function truthy(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const s = String(value).toLowerCase();
  return !(s === 'false' || s === '0' || s === 'no' || s === 'off');
}

export function readSettings(db: PluginDb): DirAnnotateSettings {
  const row = db.get(
    'SELECT show_hidden, include_dir, title_prefix, prompt_head, prompt_tail FROM dir_annotate_settings WHERE id = 1',
  );
  if (!row) return { ...DEFAULTS };
  return {
    showHidden: !!Number(row.show_hidden),
    includeDir: !!Number(row.include_dir),
    titlePrefix: String(row.title_prefix || ''),
    promptHead: String(row.prompt_head || '') || DEFAULT_PROMPT_HEAD,
    promptTail: String(row.prompt_tail || '') || DEFAULT_PROMPT_TAIL,
  };
}

const MAX_PROMPT_LEN = 4000;

/** 合并写入；只认这些字段，titlePrefix 截到 40 字，提示词头尾截到 4000 字。 */
export function writeSettings(db: PluginDb, patch: Record<string, unknown>): DirAnnotateSettings {
  const cur = readSettings(db);
  const next: DirAnnotateSettings = {
    showHidden: truthy(patch.showHidden, cur.showHidden),
    includeDir: truthy(patch.includeDir, cur.includeDir),
    titlePrefix: patch.titlePrefix === undefined
      ? cur.titlePrefix
      : String(patch.titlePrefix || '').trim().slice(0, 40),
    promptHead: patch.promptHead === undefined
      ? cur.promptHead
      : String(patch.promptHead || '').trim().slice(0, MAX_PROMPT_LEN),
    promptTail: patch.promptTail === undefined
      ? cur.promptTail
      : String(patch.promptTail || '').trim().slice(0, MAX_PROMPT_LEN),
  };
  db.run(
    `INSERT INTO dir_annotate_settings (id, show_hidden, include_dir, title_prefix, prompt_head, prompt_tail, updated_at)
     VALUES (1, :hide, :dir, :prefix, :head, :tail, :at)
     ON CONFLICT(id) DO UPDATE SET
       show_hidden = excluded.show_hidden,
       include_dir = excluded.include_dir,
       title_prefix = excluded.title_prefix,
       prompt_head = excluded.prompt_head,
       prompt_tail = excluded.prompt_tail,
       updated_at = excluded.updated_at`,
    {
      hide: next.showHidden ? 1 : 0,
      dir: next.includeDir ? 1 : 0,
      prefix: next.titlePrefix,
      head: next.promptHead,
      tail: next.promptTail,
      at: Date.now(),
    },
  );
  return next;
}

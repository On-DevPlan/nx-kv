// 任务模板插件自己的表结构（宿主只记版本号，不认识这些列）。
//
// 结构只声明一次：改列就改 spec，ensureTable 会把老库对账重建过去。
// 别再写 `CREATE TABLE IF NOT EXISTS`——它对已存在的表是空操作，改 DDL 等于没改。
import { ensureTables, type TableSpec } from '@nx-kv/plugin-sdk';
import type { PluginDb } from '@nx-kv/plugin-sdk';

export const STORAGE_VERSION = 1;

const TABLES: TableSpec[] = [
  {
    name: 'plugin_task_templates',
    columns: [
      { name: 'id', type: 'TEXT', pk: true },
      { name: 'name', type: 'TEXT', notNull: true },
      { name: 'body', type: 'TEXT', notNull: true },
      { name: 'vars_schema', type: 'TEXT', notNull: true, default: "'[]'" },
      { name: 'vars', type: 'TEXT', notNull: true, default: "'{}'" },
      { name: 'sort_order', type: 'INTEGER', notNull: true, default: '0' },
      { name: 'scope', type: 'TEXT', notNull: true, default: "'[]'" },
      { name: 'origin_topic', type: 'TEXT', notNull: true, default: "''" },
      { name: 'created_at', type: 'INTEGER', notNull: true },
      { name: 'updated_at', type: 'INTEGER', notNull: true },
      { name: 'deleted_at', type: 'INTEGER' },
    ],
    indexes: [
      {
        name: 'ix_plugin_task_templates_order',
        columns: ['sort_order', 'id'],
        where: 'deleted_at IS NULL',
      },
    ],
  },
  {
    name: 'plugin_task_template_settings',
    columns: [
      { name: 'key', type: 'TEXT', pk: true },
      { name: 'value_json', type: 'TEXT', notNull: true },
      { name: 'updated_at', type: 'INTEGER', notNull: true },
    ],
  },
];

export function migrateStorage(db: PluginDb, _fromVersion: number): number {
  ensureTables(db, TABLES);
  return STORAGE_VERSION;
}

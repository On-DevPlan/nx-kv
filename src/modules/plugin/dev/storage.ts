// plugin dev：隔离 SQLite 与插件上下文。
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { NxkvPlugin, PluginContext, PluginDb } from '@nx-kv/plugin-sdk';

export interface DevStorage {
  db: DatabaseSync;
  storage: PluginDb;
}

export function openDevStorage(dbPath: string): DevStorage {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 2000; PRAGMA foreign_keys = ON;');
  const bind = (params?: unknown): unknown[] => {
    if (params === undefined || params === null) return [];
    if (Array.isArray(params)) return params;
    return [params];
  };
  const storage: PluginDb = {
    path: dbPath,
    readOnly: false,
    exec: (sql) => db.exec(sql),
    get: (sql, params) => db.prepare(sql).get(...(bind(params) as any[])) as any,
    all: (sql, params) => db.prepare(sql).all(...(bind(params) as any[])) as any[],
    run: (sql, params) => db.prepare(sql).run(...(bind(params) as any[])) as any,
  };
  return { db, storage };
}

export function migrateOf(plugin: NxkvPlugin, storage: PluginDb, from: number): number {
  const migrated = plugin.migrateStorage?.(storage, from);
  return typeof migrated === 'number' ? migrated : Number(plugin.storageVersion) || from;
}

export function contextOf(plugin: NxkvPlugin, storage: PluginDb, storageVersion: number): PluginContext {
  return {
    topicKey: 'dev',
    repoKey: '',
    cwd: process.cwd(),
    dirKey: 'dev',
    location: { dirKey: 'dev' },
    storage,
    storageVersion,
    log: (level, message) => console.log(`[plugin:${plugin.id}] ${level}: ${message}`),
    // dev host 不承接旧宿主数据：给空袋，插件按空数据启动。
    legacy: { take: async () => null },
  };
}

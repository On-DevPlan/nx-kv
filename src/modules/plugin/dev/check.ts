// plugin dev --check：只做插件契约检查，不启动 HTTP。
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { PluginContext } from '@nx-kv/plugin-sdk';
import { loadPluginServer, readDevManifest } from './manifest.js';
import { contextOf, migrateOf, openDevStorage } from './storage.js';

export interface PluginDevCheck {
  ok: boolean;
  lines: string[];
  pluginId: string;
}

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

/**
 * 清单 / 产物 / 加载 / migrateStorage / entries·gettask·candidates / RPC 清单。
 * 失败不抛栈：逐项写入 lines，由调用方决定退出码。
 */
export async function checkPluginDir(rawDir: string): Promise<PluginDevCheck> {
  const lines: string[] = [];
  const add = (ok: boolean, text: string): void => {
    lines.push(`${ok ? '✓' : '✗'} ${text}`);
  };
  let pluginId = '';
  let home = '';
  let closeDb: (() => void) | null = null;
  try {
    const manifest = readDevManifest(rawDir);
    add(true, `清单 nxkv.api ${manifest.api}`);
    for (const [name, file] of [
      ['server', manifest.server],
      ['client', manifest.client],
      ['style', manifest.style],
    ] as const) {
      if (!file) {
        add(false, `${name} 未声明`);
        continue;
      }
      add(existsSync(file), `${name} ${relative(manifest.dir, file).replace(/\\/g, '/')}`);
    }
    if (!existsSync(manifest.server)) return { ok: false, lines, pluginId };

    const plugin = await loadPluginServer(manifest);
    pluginId = plugin.id;
    add(true, `加载 ${plugin.id}（${plugin.name} ${plugin.version}）`);
    add(true, `RPC ${Object.keys(plugin.rpc || {}).join(', ') || '（无）'}`);

    home = mkdtempSync(join(tmpdir(), 'nx-kv-plugin-check-'));
    const opened = openDevStorage(join(home, 'dev.db'));
    closeDb = () => opened.db.close();
    let from = 0;
    try {
      from = migrateOf(plugin, opened.storage, from);
      add(true, `migrateStorage -> v${from}`);
    } catch (e) {
      add(false, `migrateStorage 失败：${msgOf(e)}`);
    }
    const ctx = contextOf(plugin, opened.storage, from);
    const lifecycles: Array<'entries' | 'gettask' | 'candidates'> = ['entries', 'gettask', 'candidates'];
    for (const lifecycle of lifecycles) {
      const fn = plugin[lifecycle] as ((c: PluginContext) => unknown) | undefined;
      if (typeof fn !== 'function') continue;
      try {
        const list = await Promise.resolve(fn(ctx));
        add(true, `${lifecycle} ${Array.isArray(list) ? list.length : 0} 个`);
      } catch (e) {
        add(false, `${lifecycle} 失败：${msgOf(e)}`);
      }
    }
    return { ok: !lines.some((line) => line.startsWith('✗')), lines, pluginId };
  } catch (e) {
    add(false, msgOf(e));
    return { ok: false, lines, pluginId };
  } finally {
    try {
      closeDb?.();
    } catch {
      /* ignore */
    }
    if (home) rmSync(home, { recursive: true, force: true });
  }
}

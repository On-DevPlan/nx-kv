// 插件图标一致性（#214）：插件在 server 入口声明的 icon 必须是宿主 svghub 里登记过的资产名。
//
// 为什么要有这条：设置 → 插件的卡片图标由插件自己提供（plugin.icon），而 svghub 的规则是
// 「没有登记的名字不画」——名字拼错/忘了登记时，卡片左侧会静默落回通用图标，很难发现。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SVG_ASSETS } from '../../src/web/frontend/svghub/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const names = new Set(SVG_ASSETS.map((a) => a.name));

test('内置插件声明的 icon 都在 svghub 登记过（设置页卡片能画出各自的图标）', () => {
  const pkgs = join(root, 'packages');
  const dirs = readdirSync(pkgs).filter((d) => d.startsWith('plugin-'));
  assert.ok(dirs.length >= 3, '至少应有内置插件包');
  const declared = [];
  for (const d of dirs) {
    const src = join(pkgs, d, 'src', 'server', 'index.ts');
    if (!existsSync(src)) continue;
    const text = readFileSync(src, 'utf8');
    for (const m of text.matchAll(/\bicon:\s*'([^']+)'/g)) declared.push({ pkg: d, icon: m[1] });
  }
  assert.ok(declared.length > 0, '插件应声明 icon（#214 起卡片用它，不再统一画通用图标）');
  const missing = declared.filter((x) => !names.has(x.icon));
  assert.deepEqual(missing, [], `这些插件图标没在 svghub 登记：${JSON.stringify(missing)}`);
});

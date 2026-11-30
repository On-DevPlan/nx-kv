// 插件图标归属（#214）：图标是**插件包自己的 SVG 文件**，不是一个宿主 svghub 资产名。
//
// 约定（build-plugins 与宿主共同遵守）：
//   · package.json 的 nxkv.icon = 包内相对路径，只收 assets/*.svg；
//   · 构建时原样复制到 dist/client/assets/*.svg（稳定文件名，不参与哈希）；
//   · 宿主 listPlugins 把它拼成 /plugins/<plugin.id>/assets/.. 的 URL，设置页 <img> 直出。
// 这条测试钉住「声明 → 文件存在 → 是 SVG」三件事，名字拼错或忘了放文件都会红。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('内置插件自带的 icon 是包内 SVG 文件（assets/*.svg），路径与清单一致', () => {
  const pkgs = join(root, 'packages');
  const dirs = readdirSync(pkgs).filter((d) => d.startsWith('plugin-'));
  assert.ok(dirs.length >= 3, '至少应有内置插件包');
  const declared = [];
  for (const d of dirs) {
    const pkgPath = join(pkgs, d, 'package.json');
    if (!existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    const icon = String(pkg?.nxkv?.icon || '');
    if (!icon) continue;
    declared.push({ pkg: d, icon });
    assert.match(icon, /^assets\/[\w.-]+\.svg$/i, `${d} 的 nxkv.icon 必须是包内 SVG 相对路径`);
    const file = join(pkgs, d, icon);
    assert.ok(existsSync(file), `${d} 声明了 ${icon}，但包内没有这个文件`);
    assert.match(readFileSync(file, 'utf8'), /<svg[\s>]/, `${d} 的图标不是 SVG 文档`);
  }
  assert.ok(declared.length >= 3, '内置插件都应自带图标（设置页按它渲染，不再统一通用图标）');
});

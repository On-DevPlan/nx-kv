// 段改名迁移：旧段键 prompt.tpl.timegoal / timecheck / doneguard →
// 新段键 prompt.tpl.timecheck-onget / -oncheck / -ondone。用户自定义模板保留，旧键删除。
//
// 单独一个文件：迁移按库路径记账只跑一次，不能和别的迁移用例共库。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'nx-kv-prompttpl-rename-'));
process.env.NX_KV_HOME = join(root, 'home');

const { openStore, closeDb } = await import('../../src/core/db/index.js');
const { writeSettingRaw } = await import('../../src/core/db/settings.js');

const oldSeg = (text) => ({ activeId: 'u_old', items: [{ id: 'u_old', name: '旧版', text, createdAt: 1 }] });
writeSettingRaw(openStore(), 'prompt.tpl.timegoal', oldSeg('领取介绍 {{goal.goalKey}}'));
writeSettingRaw(openStore(), 'prompt.tpl.timecheck', oldSeg('检查提醒 {{task.id}}'));
writeSettingRaw(openStore(), 'prompt.tpl.doneguard', oldSeg('门禁提示 {{goal.deadline}}'));

const { segmentTemplatesOf, activeTemplateTextOf, segmentKey } = await import(
  '../../src/modules/promptplug/template-store.js'
);

test('首次读新段：三个旧段键的用户模板搬到新键，旧键全部删除', () => {
  const db = openStore();
  assert.equal(activeTemplateTextOf('timecheck-onget'), '领取介绍 {{goal.goalKey}}');
  assert.equal(activeTemplateTextOf('timecheck-oncheck'), '检查提醒 {{task.id}}');
  assert.equal(activeTemplateTextOf('timecheck-ondone'), '门禁提示 {{goal.deadline}}');

  for (const [from, to] of [
    ['timegoal', 'timecheck-onget'],
    ['timecheck', 'timecheck-oncheck'],
    ['doneguard', 'timecheck-ondone'],
  ]) {
    assert.equal(segmentTemplatesOf(to).activeId, 'u_old', `${to} 启用了迁移过来的模板`);
    assert.equal(db.get('SELECT value FROM settings WHERE key = :k', { k: segmentKey(from) }), null, `${from} 旧键应已删除`);
    assert.ok(db.get('SELECT value FROM settings WHERE key = :k', { k: segmentKey(to) }), `${to} 新键应已落库`);
  }
});

test('清理临时目录（先关连接）', () => {
  closeDb();
  rmSync(root, { recursive: true, force: true });
  assert.ok(true);
});

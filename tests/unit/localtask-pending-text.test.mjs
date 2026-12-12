// localtask.pending 的出参 `text`：与 CLI 输出逐字一致的一段文本。
//
// 为什么要它（任务 #261）：外部消费方（调度插件）要把 `nx-kv localtask pending` 的
// 输出原文交给 bot。插件自己再拼一套行格式就会跟宿主漂——所以宿主把原文一并给出。
// 这里钉住两件事：① text == CLI 的 render 输出（逐字）；② --no-claimed 时不带上正在跑那段。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'nx-kv-pending-text-'));
process.env.NX_KV_HOME = join(dir, 'home');
process.env.NX_KV_DB = join(dir, 'nxkv.db');
process.env.NX_KV_LOCALTASK_STORE = join(dir, 'localtasks.json');
process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');
process.env.NX_KV_DOCS_DIR = join(dir, 'docs');
process.env.NX_KV_WORKFLOW_STORE = join(dir, 'workflows');

const svc = await import('../../src/modules/localtask/service.js');
const { closeDb } = await import('../../src/core/db/index.js');
const mod = (await import('../../src/modules/localtask/index.js')).default;
const pendingAction = mod.actions.find((a) => a.id === 'localtask.pending');

const projA = join(dir, 'proj-a');
const projB = join(dir, 'proj-b');
mkdirSync(projA, { recursive: true });
mkdirSync(projB, { recursive: true });

after(() => {
  try { closeDb(); } catch { /* 已关 */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

test('text 与 CLI 的 render 输出逐字一致，且逐行带编号', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# 甲任务\n\n正文' });
  await svc.addTask({ cwd: projB, text: '# 乙任务\n\n正文' });

  const d = await pendingAction.run({}, { transport: 'cli' });
  assert.equal(typeof d.text, 'string');
  assert.equal(d.text, pendingAction.render(d), 'text 就是 CLI 打印的那段');

  const lines = d.text.split('\n');
  assert.equal(lines.length, 2, '两条任务两行');
  assert.match(lines[0], /^可领 proj-a（/);
  assert.match(lines[0], /#1 第1轮 .* · 甲任务$/);
  assert.match(lines[1], /#1 第1轮 .* · 乙任务$/);
});

test('正在跑的任务进 text；--no-claimed 时那段不出现', async () => {
  svc.resetLocaltaskStore();
  await svc.addTask({ cwd: projA, text: '# 领走的\n\n正文' });
  await svc.addTask({ cwd: projA, text: '# 还在排的\n\n正文' });
  await svc.claimFirstPending(svc.normalizeCwd(projA).key, '领走', {
    key: svc.normalizeCwd(projA).key,
    name: 'proj-a',
  });

  const withClaimed = await pendingAction.run({}, { transport: 'cli' });
  assert.match(withClaimed.text, /正在跑 1 条/);
  assert.match(withClaimed.text, /进行中 proj-a（.*#1 第1轮 领于 .* 由 proj-a · 领走的/);

  const off = await pendingAction.run({ 'no-claimed': true }, { transport: 'cli' });
  assert.doesNotMatch(off.text, /正在跑/);
  assert.equal(off.claimedTotal, 0);
  assert.equal(off.text, pendingAction.render(off), 'text 仍与 CLI 输出逐字一致');
});

// chainBrief：交付轮次上下文取**整条祖先链**（root → parent 正序，不含本轮）的正文全文，
// root 另出**整棵谱系树**（含所有旁支、● 标本轮）。老实现只给一跳，第 3 轮起原始需求丢失。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb } from '../../src/core/db/index.js';

let dir = '';
test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nx-kv-chainbrief-'));
  process.env.NX_KV_LOCALTASK_STORE = join(dir, 'localtasks.json');
  process.env.NX_KV_REPOS_STORE = join(dir, 'repos.json');
  process.env.NX_KV_DOCS_DIR = join(dir, 'docs');
});
test.after(() => {
  try { closeDb(); } catch { /* 尚未打开 */ }
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
});

test('chainBrief 返回 root → parent 每轮正文全文，顺序正序，不含本轮', async () => {
  const cwd = join(dir, 'p');
  mkdirSync(cwd, { recursive: true });
  const localtask = await import('../../src/modules/localtask/service.js');
  const { waitForTask } = await import('../../src/modules/claim/wait.js');

  await localtask.addTask({ text: 'ROOT：原始需求 A', cwd });
  const r1 = await waitForTask({ cwd, summary: 'R1', timeoutSec: 1, open: false });
  assert.equal(r1.status, 'ok');
  await localtask.completeTask({ cwd, id: r1.task.id, summary: 'R1 完成' });

  const r2 = await localtask.feedbackTask({ cwd, id: r1.task.id, text: 'P2：第二轮改 B' });
  assert.equal(r2.status, 'ok');
  // 第 2 轮也走完一遍：ack 总结要落进该行，chain[] 才有非空 summary 可给 <round.ack> 块
  const c2 = await waitForTask({ cwd, summary: 'R2', timeoutSec: 1, open: false });
  assert.equal(c2.status, 'ok');
  await localtask.completeTask({ cwd, id: c2.task.id, summary: 'R2 完成' });
  const r3 = await localtask.feedbackTask({ cwd, id: r2.id, text: '本轮：第三轮改 C' });
  assert.equal(r3.status, 'ok');

  const brief = await localtask.chainBrief({ id: r3.id, key: localtask.repo.topics.getTopic(localtask.normalizeCwd(cwd).key).key });
  assert.ok(brief, '第 3 轮有轮次上下文');
  assert.equal(brief.round, 3, 'round 是本轮轮次');
  assert.equal(brief.kind, 'feedback', 'kind 取直接来源边类型');
  assert.equal(brief.chain.length, 2, '整链 = 两个祖先（root + parent），不含本轮');
  assert.deepEqual(
    brief.chain.map((n) => n.text),
    ['ROOT：原始需求 A', 'P2：第二轮改 B'],
    'chain 按 root → parent 正序，每轮正文全文',
  );
  assert.deepEqual(brief.chain.map((n) => n.turnNo), [1, 2], '每轮 turnNo（轮次）齐备，避开 helper round 撞名');
  assert.deepEqual(
    brief.chain.map((n) => n.summary),
    ['R1 完成', 'R2 完成'],
    '每轮带该轮做完后的总结（ack），供 round 段在每轮末尾出 <round.ack> 块',
  );
  assert.equal(brief.parent.id, r2.id, 'parent 仍是直接来源（chain 末位）');
  assert.equal(brief.root.id, r1.task.id, 'root 仍是首轮（chain 首位）');
  assert.ok(!brief.chain.some((n) => n.text.includes('第三轮改 C')), '本轮正文不在原文链里');

  // root 是整棵谱系树：本测试线性链 ⇒ 每层恰好一个孩子，末位是本轮
  assert.equal(brief.root.current, false, 'root 节点不是本轮');
  assert.equal(brief.root.children.length, 1, 'root 一个孩子（第二轮）');
  assert.equal(brief.root.children[0].id, r2.id, 'root → parent');
  assert.equal(brief.root.children[0].children[0].id, r3.id, 'parent → 本轮');
  assert.equal(brief.root.children[0].children[0].current, true, '本轮标 current');
  assert.ok(brief.rootText.includes('任务树（完整的任务关系'), 'rootText 有引导语');
  assert.ok(brief.rootText.includes('● #' + r3.id), 'rootText 用 ● 标本轮');
  assert.ok(brief.rootText.includes('└─'), 'rootText 有树形缩进');
});

test('chainBrief.root 含旁支：comment 派生也挂在树上，不压成单链', async () => {
  const cwd = join(dir, 'branch');
  mkdirSync(cwd, { recursive: true });
  const localtask = await import('../../src/modules/localtask/service.js');
  const { waitForTask } = await import('../../src/modules/claim/wait.js');

  await localtask.addTask({ text: 'ROOT：原始需求', cwd });
  const r1 = await waitForTask({ cwd, summary: 'R1', timeoutSec: 1, open: false });
  await localtask.completeTask({ cwd, id: r1.task.id, summary: 'R1 完成' });
  const r2 = await localtask.feedbackTask({ cwd, id: r1.task.id, text: 'R2：下一轮' });
  // 从同一个 root 派生一条 comment 旁支（与本轮不在同一路径上）
  const side = await localtask.feedbackTask({ cwd, id: r1.task.id, kind: 'comment', feedback: '旁支意见' });

  const brief = await localtask.chainBrief({
    id: r2.id,
    key: localtask.repo.topics.getTopic(localtask.normalizeCwd(cwd).key).key,
  });
  assert.ok(brief, '第 2 轮有轮次上下文');
  const rootKids = brief.root.children.map((n) => n.id);
  assert.equal(rootKids.length, 2, 'root 下挂两条：主链 + 旁支');
  assert.ok(rootKids.includes(r2.id), '主链第二轮在树上');
  assert.ok(rootKids.includes(side.id), 'comment 旁支也在树上——不是只沿本轮祖先路径');
  const sideNode = brief.root.children.find((n) => n.id === side.id);
  assert.equal(sideNode.kind, 'comment', '旁支节点带派生边类型');
  assert.equal(sideNode.current, false, '旁支不是本轮');
  const mainNode = brief.root.children.find((n) => n.id === r2.id);
  assert.equal(mainNode.current, true, '本轮标 current');
  assert.ok(brief.rootText.includes('（评论）'), 'rootText 带旁支类型标签');
  assert.ok(!brief.rootText.includes('第三轮改 C'), '旁支文本不混进无关轮次');
});

test('chainBrief 第 1 轮返回 null（正文就是需求本身，无需上下文）', async () => {
  const cwd = join(dir, 'first');
  mkdirSync(cwd, { recursive: true });
  const localtask = await import('../../src/modules/localtask/service.js');
  await localtask.addTask({ text: '唯一的原始需求', cwd });
  const key = localtask.repo.topics.getTopic(localtask.normalizeCwd(cwd).key).key;
  const brief = await localtask.chainBrief({ id: 1, key });
  assert.equal(brief, null);
});

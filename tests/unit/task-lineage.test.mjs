// task_lineage 单测：宿主只存结构 —— 单父约束、父删留痕、树查询、搬家跟随。
//
// 这些不变量不是「实现细节」：一父约束靠主键、父删靠 SET NULL、搬家靠 rewireLineage，
// 三条都可能被一次看似无害的 SQL 改动破坏，而且破坏时不会报错（只会静默丢边）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as svc from '../../src/modules/localtask/service.js';

const tmp = mkdtempSync(join(tmpdir(), 'nx-kv-lineage-'));
process.env.NX_KV_LOCALTASK_STORE = join(tmp, 'localtasks.json');

process.on('exit', () => {
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {
    /* 清理失败不影响结果 */
  }
});

const repo = svc.repo;

function rowIdOf(cwd, seq) {
  const topicId = repo.topics.getTopic(svc.normalizeCwd(cwd).key).id;
  return repo.tasks.getTaskRow(topicId, seq).row.id;
}

test('appendLineage：自派生 / 父不存在 / 重复来源都给出可读报错', async () => {
  const cwd = join(tmp, 'guard');
  const a = await svc.addTask({ cwd, text: '# A' });
  const b = await svc.addTask({ cwd, text: '# B' });
  const rowA = rowIdOf(cwd, a.task.id);
  const rowB = rowIdOf(cwd, b.task.id);

  assert.throws(() => repo.lineage.appendLineage(rowA, rowA), /不能从自己派生/);
  assert.throws(() => repo.lineage.appendLineage(rowB, 999999), /来源任务不存在/);

  assert.equal(repo.lineage.appendLineage(rowB, rowA), true);
  assert.throws(() => repo.lineage.appendLineage(rowB, rowA), /已有一个来源/, '主键 = 一父约束');
});

test('父任务被 purge 后：子任务的来源行保留，parentId 变 null（不是级联删行）', async () => {
  const cwd = join(tmp, 'purge');
  const topicId = repo.topics.ensureTopic(svc.normalizeCwd(cwd).key, { cwd }).id;
  const parent = await svc.addTask({ cwd, text: '# 父' });
  const child = await svc.addTask({ cwd, text: '# 子', forkOf: `${svc.normalizeCwd(cwd).key}:${parent.task.id}` });
  const childRow = rowIdOf(cwd, child.task.id);

  assert.equal(repo.tasks.purgeTask(topicId, parent.task.id), true);

  const edge = repo.lineage.parentOf(childRow);
  assert.ok(edge, '父被硬删不能连带删掉「我从哪来」这行');
  assert.equal(edge.parentId, null, 'SET NULL：父已消失，事实保留');
  assert.equal(repo.lineage.hasParent(childRow), true, '有过来源（判 EXISTS，不判 parent_id）');
  assert.equal(repo.lineage.treeOf(childRow).ancestors.length, 0, '祖先链自然中断');
});

test('treeOf：祖先按远近排序、后代按广度展开', async () => {
  const cwd = join(tmp, 'tree');
  const key = svc.normalizeCwd(cwd).key;
  const r1 = await svc.addTask({ cwd, text: '# R1' });
  const r2 = await svc.reopenTask({ cwd, id: r1.task.id, text: '# R2' });
  const r3 = await svc.reopenTask({ cwd, id: r2.id, text: '# R3' });
  const sideA = await svc.addTask({ cwd, text: '# 旁支A', forkOf: `${key}:${r2.id}` });
  const sideB = await svc.addTask({ cwd, text: '# 旁支B', forkOf: `${key}:${r2.id}` });

  const r2Row = rowIdOf(cwd, r2.id);
  const tree = repo.lineage.treeOf(r2Row);
  assert.deepEqual(
    tree.ancestors.map((n) => n.id),
    [rowIdOf(cwd, r1.task.id)],
    '祖先从直接父开始'
  );
  assert.equal(tree.descendants.length, 3, 'R3 + 两个旁支');
  assert.deepEqual(
    tree.descendants.map((n) => n.seq).sort((x, y) => x - y),
    [r3.id, sideA.task.id, sideB.task.id].sort((x, y) => x - y)
  );

  assert.deepEqual(
    repo.lineage.childrenOf(r2Row).map((c) => c.seq).sort((x, y) => x - y),
    [r3.id, sideA.task.id, sideB.task.id].sort((x, y) => x - y),
    'childrenOf 按创建序给出直接子'
  );
  assert.equal(repo.lineage.childCountOf(r2Row), 3);
});

test('搬家：被搬任务仍能追溯祖先，子任务改指新行，旧行来源行消失', async () => {
  const dirA = join(tmp, 'mv-a');
  const dirB = join(tmp, 'mv-b');
  const key = svc.normalizeCwd(dirA).key;
  // 用 fork 而不是 reopen 建链：reopen 会把上一轮定格成终态，而终态任务不允许改归属。
  const r1 = await svc.addTask({ cwd: dirA, text: '# R1' });
  const r2 = await svc.addTask({ cwd: dirA, text: '# R2', forkOf: `${key}:${r1.task.id}` });
  const r3 = await svc.addTask({ cwd: dirA, text: '# R3', forkOf: `${key}:${r2.task.id}` });

  const oldRow = rowIdOf(dirA, r2.task.id);
  const upd = await svc.updateTask({ cwd: dirA, id: r2.task.id, moveTo: { cwd: dirB } });
  assert.equal(upd.moved, true);
  const newRow = rowIdOf(dirB, upd.task.id);
  const r1Row = rowIdOf(dirA, r1.task.id);
  const r3Row = rowIdOf(dirA, r3.task.id);

  assert.equal(repo.lineage.parentOf(newRow).parentId, r1Row, '被搬的任务仍认原父');
  assert.equal(repo.lineage.parentOf(r3Row).parentId, newRow, '子任务改指搬迁后的新行');
  assert.equal(repo.lineage.parentOf(oldRow), null, '旧行的来源行已删（旧 id 仍在库里）');

  const tree = repo.lineage.treeOf(newRow);
  assert.equal(tree.ancestors.length, 1, '祖先不断链');
  assert.equal(tree.descendants.length, 1, '子树跟着走');
  assert.equal(tree.descendants[0].id, r3Row);
});

test('脏数据造环：递归查询靠深度上限收敛，不无限展开', async () => {
  const cwd = join(tmp, 'cycle');
  const a = await svc.addTask({ cwd, text: '# A' });
  const b = await svc.addTask({ cwd, text: '# B' });
  const c = await svc.addTask({ cwd, text: '# C' });
  const rowA = rowIdOf(cwd, a.task.id);
  const rowB = rowIdOf(cwd, b.task.id);
  const rowC = rowIdOf(cwd, c.task.id);

  const { db } = repo;
  db().run('INSERT INTO task_lineage (child_id, parent_id, created_at) VALUES (:c, :p, 0)', { c: rowB, p: rowA });
  db().run('INSERT INTO task_lineage (child_id, parent_id, created_at) VALUES (:c, :p, 0)', { c: rowC, p: rowB });
  db().run('INSERT INTO task_lineage (child_id, parent_id, created_at) VALUES (:c, :p, 0)', { c: rowA, p: rowC });

  const tree = repo.lineage.treeOf(rowA);
  assert.ok(tree.ancestors.length > 0 && tree.ancestors.length <= 64, `环被挡住在 64 层内（实际 ${tree.ancestors.length}）`);
});

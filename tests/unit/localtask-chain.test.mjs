import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as svc from '../../src/modules/localtask/service.js';

const tmp = mkdtempSync(join(tmpdir(), 'nx-kv-chain-'));
process.env.NX_KV_LOCALTASK_STORE = join(tmp, 'localtasks.json');

process.on('exit', () => {
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {
    /* 清理失败不影响结果 */
  }
});

const dirA = join(tmp, 'projA');
const dirB = join(tmp, 'projB');
const keyA = svc.normalizeCwd(dirA).key;

test('feedback 派生新任务：链 = task_links（R1→R2），节点 seq 做 key', async () => {
  const added = await svc.addTask({ cwd: dirA, text: '# 原任务\n\n做某事' });
  const re = await svc.feedbackTask({
    cwd: dirA,
    id: added.task.id,
    text: '# 原任务\n\n+用户反馈：这里不对',
    feedback: '这里不对',
  });
  assert.notEqual(re.id, added.task.id, '派生 = 新编号');
  assert.equal(re.kind, 'feedback');
  assert.equal(re.parentId, added.task.id);
  assert.equal(re.task.status, 'pending', '新任务立即可领');
  assert.match(re.task.text, /这里不对/, '反馈段跟正文走');

  const chain = await svc.taskChain({ cwd: dirA, id: re.id });
  assert.equal(chain.status, 'ok');
  assert.equal(chain.round, 2, 'R2');
  assert.equal(chain.derivedFrom && chain.derivedFrom.includes(added.task.id), true, '派生自 R1');
  assert.equal(chain.nodes.length, 2, '每轮一条任务');
  assert.equal(chain.nodes[0].id, added.task.id);
  assert.equal(chain.nodes.at(-1).id, re.id);
  assert.equal(chain.nodes.at(-1).current, true, '当前尖 = 查询的那条');
  assert.equal(chain.task.id, re.id);
  // 父是 pending 被重开 → cancelled + superseded 标记（done 父则保持 done）
  const parent = await svc.getTask({ cwd: dirA, id: added.task.id });
  assert.equal(parent.status, 'cancelled');
  assert.equal(parent.supersededBy, re.id, 'ext_superseded_by 指向派生的新任务');
});

test('addTask：裸数字 forkOf=同主题；跨主题用 "key:id"（派生链写入 task_links）', async () => {
  const b = await svc.addTask({ cwd: dirB, text: '# B 的任务', forkOf: 'nosuchkey:1' }).catch(() => null);
  assert.equal(b, null, '父任务不存在 → 报错');
});

test('addTask：forkOf 跨主题用 "key:id"；父任务不存在直接报错', async () => {
  const repo = svc.repo;
  const parent = await svc.addTask({ cwd: dirA, text: '# 跨主题父任务' });
  const child = await svc.addTask({ cwd: dirB, text: '# 别的目录的子任务', forkOf: `${keyA}:${parent.task.id}` });
  // T04：forkOf 落 task_links（视图不再暴露 forkOf 字段）
  const parentLink = repo.links.parentLink(
    repo.tasks.getTaskRow(repo.topics.getTopic(svc.normalizeCwd(dirB).key).id, child.task.id).row.id
  );
  assert.equal(parentLink.dst_id, parent.task.id, '链指向父任务');
  assert.equal(parentLink.type, 'comment', 'forkKind 缺省 comment');
  assert.equal(child.task.key || child.key, svc.normalizeCwd(dirB).key, '子任务落在自己的主题');

  await assert.rejects(
    () => svc.addTask({ cwd: dirA, text: '# 虚链', forkOf: 99999 }),
    /forkOf 指向的任务不存在/,
  );
  await assert.rejects(
    () => svc.addTask({ cwd: dirA, text: '# 虚链2', forkOf: 'nosuchkey:1' }),
    /forkOf 指向的任务不存在/,
  );
});

test('旧数据兼容：normalizeTask 不再暴露 forkOf/forkKind/history（T04 下线）', async () => {
  const t = svc.normalizeTask({ id: 1, text: '# 旧任务', status: 'pending', forkOf: 'abc:9' });
  assert.equal(t.forkOf, undefined, 'forkOf 字段已下线');
  assert.equal(t.forkKind, undefined);
  assert.equal(t.history, undefined);
  const chain = await svc.taskChain({ key: '0000000000000000', id: 1 }).catch(() => null);
  assert.equal(chain, null, '主题/任务不存在 → notFound');
});

test('clone：内容逐字复制，不带派生链、不继承约束，源任务不动（#70）', async () => {
  const src = await svc.addTask({
    cwd: dirA,
    text: '# 模板任务\n\n正文原样',
    timegoal: { duration: '2h', prompt: '别漂' },
  });
  const c = await svc.cloneTask({ cwd: dirA, id: src.task.id });
  assert.equal(c.cloned, true);
  assert.equal(c.from.id, src.task.id);
  assert.ok(c.task.id !== src.task.id, '新编号');
  assert.equal(c.task.text, '# 模板任务\n\n正文原样', '正文逐字复制');
  assert.equal(c.task.timegoal, null, '不继承 timegoal');
  const srcAfter = await svc.getTask({ cwd: dirA, id: src.task.id });
  assert.equal(srcAfter.status, 'pending');
  assert.equal(srcAfter.text, '# 模板任务\n\n正文原样');
});


test('fork：正文逐字复制，同时挂到源任务链下（#67）', async () => {
  const src = await svc.addTask({ cwd: dirA, text: '# 模板任务\n\n正文原样' });
  const f = await svc.forkTask({ cwd: dirA, id: src.task.id });
  assert.equal(f.forked, true);
  assert.equal(f.from.id, src.task.id);
  assert.equal(f.task.text, '# 模板任务\n\n正文原样', '照样是原文复制');
  const chain = await svc.taskChain({ cwd: dirA, id: f.task.id });
  assert.equal(chain.nodes.length, 2, 'fork 之后链上有源 + 新任务');
  assert.equal(chain.nodes[0].id, src.task.id, '源任务在链上');
  assert.equal(chain.nodes.at(-1).id, f.task.id);
  assert.equal(chain.nodes.at(-1).current, true);
  assert.equal((await svc.getTask({ cwd: dirA, id: src.task.id })).status, 'pending');
});

test('addTask --fork-of：楼数跟随链（派生 = 父 round + 1，#122）', async () => {
  const root = await svc.addTask({ cwd: dirA, text: '# 楼数根' });
  assert.equal(root.task.round, 1, '根任务 = 1楼');
  const r2 = await svc.addTask({ cwd: dirA, text: '# 二轮', forkOf: root.task.id, forkKind: 'feedback' });
  assert.equal(r2.task.round, 2, '派生 = 父 + 1（以前 add 路径落盘默认 1，与 feedback 口径不一致，#122 修正）');
  const r3 = await svc.addTask({ cwd: dirA, text: '# 三轮', forkOf: r2.task.id });
  assert.equal(r3.task.round, 3, '链继续 + 1');
  // 链查询的 round 与任务行一致（taskChain 自己也算一份，两处不能漂）
  const chain = await svc.taskChain({ cwd: dirA, id: r3.task.id });
  assert.equal(chain.round, 3);
});

test('childRoundCount：feedback 边算「下一轮」，comment 边不算（#172 链尖判据）', async () => {
  const root = await svc.addTask({ cwd: dirA, text: '# 反馈链根' });
  const r2 = await svc.feedbackTask({ cwd: dirA, id: root.task.id, text: '# 反馈链根\n\n+第二轮' });
  const r3 = await svc.feedbackTask({ cwd: dirA, id: r2.id, text: '# 反馈链根\n\n+第三轮' });
  // comment 边 = 旁支新活（评论派生），**不**取代父任务
  const side = await svc.addTask({ cwd: dirA, text: '# 旁支新活', forkOf: `${keyA}:${r3.id}` });

  const list = await svc.listTasks();
  const topic = list.topics.find((t) => t.key === keyA);
  const byId = new Map(topic.tasks.map((x) => [x.id, x]));

  assert.equal(byId.get(root.task.id).childRoundCount, 1, 'R1 有下一轮 → 不是链尖');
  assert.equal(byId.get(r2.id).childRoundCount, 1, 'R2 有下一轮 → 不是链尖');
  assert.equal(byId.get(r3.id).childRoundCount, 0, 'R3 是链尖');
  assert.equal(byId.get(r3.id).childCount, 1, 'R3 有一个评论派生子任务');
  assert.equal(byId.get(side.task.id).childRoundCount, 0, '旁支任务自己是链尖');
  assert.equal(byId.get(root.task.id).childCount, 1, 'childCount 仍统计全部派生边');
});

test('chain 节点带链边类型（#172：面板链上区分「反馈」轮次与「评论」旁支）', async () => {
  const root = await svc.addTask({ cwd: dirA, text: '# 带类型的链' });
  const r2 = await svc.feedbackTask({ cwd: dirA, id: root.task.id, text: '# 带类型的链\n\n+反馈' });
  const side = await svc.addTask({ cwd: dirA, text: '# 评论旁支', forkOf: `${keyA}:${r2.id}` });

  const chain = await svc.taskChain({ cwd: dirA, id: r2.id });
  assert.equal(chain.ancestors.length, 1);
  assert.equal(chain.ancestors[0].id, root.task.id);
  assert.equal(chain.ancestors[0].forkKind, 'feedback', '反馈轮次 = feedback 边');
  assert.equal(chain.children.length, 1);
  assert.equal(chain.children[0].id, side.task.id);
  assert.equal(chain.children[0].forkKind, 'comment', '评论旁支 = comment 边');
});

test('#245：chain.tree 树状结构——祖先路径 + 后代子树，分叉成树（不是链）', async () => {
  const root = await svc.addTask({ cwd: dirA, text: '# 树根' });
  const r2 = await svc.feedbackTask({ cwd: dirA, id: root.task.id, text: '# 树根\n\n+二轮' });
  const sideA = await svc.addTask({ cwd: dirA, text: '# 旁支A', forkOf: `${keyA}:${r2.id}` });
  const sideB = await svc.addTask({ cwd: dirA, text: '# 旁支B', forkOf: `${keyA}:${r2.id}` });
  const deep = await svc.addTask({ cwd: dirA, text: '# 旁支A的二轮', forkOf: `${keyA}:${sideA.task.id}`, forkKind: 'feedback' });

  const chain = await svc.taskChain({ cwd: dirA, id: r2.id });
  const tree = chain.tree;
  assert.ok(tree, 'tree 字段存在');
  assert.equal(tree.id, root.task.id, '根 = 最深祖先');
  assert.equal(tree.children.length, 1, '祖先路径线性');
  const self = tree.children[0];
  assert.equal(self.id, r2.id);
  assert.equal(self.current, true, '查询的那条是当前尖');
  assert.equal(self.children.length, 2, '同一父下两个旁支 = 分叉');
  const kidIds = self.children.map((c) => c.id).sort((a, b) => a - b);
  assert.deepEqual(kidIds, [sideA.task.id, sideB.task.id].sort((a, b) => a - b));
  const kidA = self.children.find((c) => c.id === sideA.task.id);
  assert.equal(kidA.children.length, 1, '旁支的下一轮挂在旁支下');
  assert.equal(kidA.children[0].id, deep.task.id);
  assert.equal(kidA.children[0].forkKind, 'feedback');
  // 树含整棵谱系（#385）：平铺 nodes 的每条都得在树里（此场景无旁支祖先，两种形状等长）
  const countTree = (n) => 1 + (n.children || []).reduce((s, c) => s + countTree(c), 0);
  assert.equal(countTree(tree), chain.nodes.length);
});

test('#385：看旁支任务，兄弟分支也在树里（整棵谱系，不是单路径）', async () => {
  const root = await svc.addTask({ cwd: dirA, text: '# 谱系根' });
  const r2 = await svc.feedbackTask({ cwd: dirA, id: root.task.id, text: '# 谱系根\n\n+二轮' });
  const sideA = await svc.addTask({ cwd: dirA, text: '# 旁支A', forkOf: `${keyA}:${r2.id}` });
  const sideB = await svc.addTask({ cwd: dirA, text: '# 旁支B', forkOf: `${keyA}:${r2.id}` });
  const deep = await svc.addTask({ cwd: dirA, text: '# 旁支A的下一轮', forkOf: `${keyA}:${sideA.task.id}`, forkKind: 'feedback' });

  // 看旁支 B：旧形状树里只有 root→r2→B 单路径，A 与 A 的后代被藏掉
  const chain = await svc.taskChain({ cwd: dirA, id: sideB.task.id });
  const tree = chain.tree;
  assert.ok(tree, 'tree 字段存在');
  assert.equal(tree.id, root.task.id, '根 = 谱系根');
  assert.equal(tree.current, false, '当前不在根上');
  const mid = tree.children[0];
  assert.equal(mid.id, r2.id, '祖先路径在线');
  const kidIds = mid.children.map((c) => c.id).sort((a, b) => a - b);
  assert.deepEqual(kidIds, [sideA.task.id, sideB.task.id].sort((a, b) => a - b), '兄弟旁支同图');
  const self = mid.children.find((c) => c.id === sideB.task.id);
  assert.equal(self.current, true, '当前任务在自己节点上高亮');
  const kidA = mid.children.find((c) => c.id === sideA.task.id);
  assert.equal(kidA.children[0].id, deep.task.id, '兄弟旁支的后代也在树里');
});

test('#385：树限深 64——到顶截断并在节点标 truncated', async () => {
  let prev = await svc.addTask({ cwd: dirA, text: '# 深链根' });
  for (let i = 0; i < 66; i++) {
    prev = await svc.addTask({ cwd: dirA, text: `# 深链第 ${i + 2} 层`, forkOf: `${keyA}:${prev.task.id}`, forkKind: 'feedback' });
  }
  const chain = await svc.taskChain({ cwd: dirA, id: prev.task.id });
  assert.ok(chain.tree, 'tree 字段存在');
  let n = chain.tree;
  let nodes = 1;
  while (n.children.length) {
    n = n.children[0];
    nodes++;
  }
  assert.equal(nodes, 65, '树展开到第 64 层为止（含），更深的不再下钻');
  assert.equal(n.truncated, true, '到顶节点带 truncated 标记');
});

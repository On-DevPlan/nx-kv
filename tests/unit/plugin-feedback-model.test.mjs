// 反馈插件模型层：派生基类的模板方法 + 三类派生。
//
// 锁的是「归属方式的稳定性」——子类改不了顺序，只能改内容：
//   ① 先落意图（pending）→ ② 建任务 → ③ 回填边 → ④ 处置父 → ⑤ 结案
// 任何一步失败都必须留下可恢复的边行，而不是「任务建了树里没边」。
//
// 对象形态（2026-11-30 改）：一次派生 = 一个对象。
//   new DerivationRequest(origin, body, quote)  输入值对象，构造期校验
//   derivationOf(kind, { tasks, edges }, request).run()  执行，run() 无参
import { test } from 'node:test';
import assert from 'node:assert/strict';

const MODEL = '../../packages/plugin-feedback/src/server/derivation/index.ts';

/** 假边表：记录调用顺序与最终状态。 */
function fakeEdges(log = []) {
  const calls = log;
  let seq = 0;
  const rows = new Map();
  return {
    calls,
    rows,
    insertIntent(edge) {
      const id = ++seq;
      rows.set(id, { ...edge, id, child: null, state: 'pending' });
      calls.push(['insertIntent', edge.kind, id]);
      return id;
    },
    bindChild(id, child) {
      const r = rows.get(id);
      if (r) r.child = child;
      calls.push(['bindChild', id, child.topicKey + ':' + child.seq]);
    },
    settle(id, state) {
      const r = rows.get(id);
      if (r && r.state === 'pending') r.state = state;
      calls.push(['settle', id, state]);
    },
  };
}

/** 假宿主：记录建任务 / 取代动作。 */
function fakeGateway(opts = {}, log = []) {
  const calls = log;
  return {
    calls,
    async create(input) {
      calls.push(['create', input.topicKey, input.text]);
      if (opts.failCreate) throw new Error('磁盘满了');
      return { topicKey: input.topicKey, seq: 42 };
    },
    async supersede(input) {
      calls.push(['supersede', input.origin.seq, input.by.seq]);
    },
    async read() {
      return null;
    },
  };
}

const ORIGIN = {
  ref: { topicKey: 'repo:demo', seq: 7 },
  title: '加个导出按钮',
  body: '# 加个导出按钮\n\n支持 CSV。\n',
  status: 'done',
  round: 1,
};

/** 一次派生的便捷构造：只关心 kind / 正文 / 划选。 */
async function derive(kind, { origin = ORIGIN, body, quote, tasks, edges, extraDeps } = {}) {
  const { derivationOf, DerivationRequest } = await import(MODEL);
  return derivationOf(kind, { tasks, edges, ...extraDeps }, new DerivationRequest(origin, body, quote)).run();
}

test('模板方法：先落意图再建任务，最后结案（顺序不可变）', async () => {
  const log = [];
  const edges = fakeEdges(log);
  const tasks = fakeGateway({}, log);

  const res = await derive('reopen', { body: '导出要支持中文文件名', quote: '支持 CSV。', tasks, edges });

  assert.equal(res.kind, 'reopen');
  assert.deepEqual(res.child, { topicKey: 'repo:demo', seq: 42 });

  // 完整调用序（边表与宿主共用一个时间线）
  const flat = log.map((c) => c[0]);
  assert.deepEqual(flat, ['insertIntent', 'create', 'bindChild', 'supersede', 'settle']);
  assert.equal(edges.rows.get(res.edgeId).state, 'done');
  assert.deepEqual(edges.rows.get(res.edgeId).child, { topicKey: 'repo:demo', seq: 42 });

  // 关键相对顺序：意图 < create < bind < supersede < settle
  assert.ok(flat.indexOf('insertIntent') < flat.indexOf('create'), '意图先于建任务');
  assert.ok(flat.indexOf('create') < flat.indexOf('bindChild'), '建任务先于回填边');
  assert.ok(flat.indexOf('bindChild') < flat.indexOf('supersede'), '回填边先于处置父任务');
  assert.equal(edges.calls.at(-1)[2], 'done');
});

test('reopen：正文是信封形态（首句标题 + 划选 + 反馈 + 引用行），并取代父任务', async () => {
  const edges = fakeEdges();
  const tasks = fakeGateway();

  await derive('reopen', { body: '导出要支持中文文件名\n\n顺便补个测试', quote: '支持 CSV。', tasks, edges });

  const text = tasks.calls[0][2];
  const lines = text.split('\n');
  assert.equal(lines[0], '# 导出要支持中文文件名', '首句作标题');
  assert.ok(text.includes('> 支持 CSV。'), '划选原文进锚定块');
  assert.ok(text.includes('顺便补个测试'), '本轮正文完整保留');
  assert.ok(
    text.trimEnd().endsWith('<nxkv.plugin.feedback task="7" round="2" kind="reopen"/>'),
    '末尾是自闭合引用行，round = 父轮次 + 1',
  );
  // 历史不拷进正文
  assert.ok(!text.includes('加个导出按钮\n\n支持 CSV'), '不复制父任务正文');

  assert.deepEqual(
    tasks.calls.find((c) => c[0] === 'supersede'),
    ['supersede', 7, 42],
  );
});

test('comment：并行旁支——不取代父任务，kind 写 comment', async () => {
  const edges = fakeEdges();
  const tasks = fakeGateway();

  await derive('comment', { body: '这里文案改成「下载」', quote: '导出', tasks, edges });

  assert.equal(tasks.calls.filter((c) => c[0] === 'supersede').length, 0, '评论不动父任务');
  assert.ok(tasks.calls[0][2].includes('kind="comment"'));
});

test('fork：正文逐字复制、轮次继承、不取代', async () => {
  const edges = fakeEdges();
  const tasks = fakeGateway();

  await derive('fork', { origin: { ...ORIGIN, round: 3 }, tasks, edges });

  assert.equal(tasks.calls[0][2], ORIGIN.body, '逐字复制');
  assert.equal(tasks.calls.filter((c) => c[0] === 'supersede').length, 0);
  assert.equal(edges.rows.values().next().value.round, 3, 'fork 继承父轮次而不是 +1');
});

test('建任务失败：边行结案为 failed，异常带 edgeId 便于恢复', async () => {
  const { DerivationError } = await import(MODEL);
  const edges = fakeEdges();
  const tasks = fakeGateway({ failCreate: true });

  await assert.rejects(
    () => derive('reopen', { body: '改一下', tasks, edges }),
    (e) => {
      assert.ok(e instanceof DerivationError);
      assert.equal(e.kind, 'reopen');
      assert.ok(e.edgeId > 0);
      return true;
    },
  );
  assert.equal(edges.rows.get(1).state, 'failed');
  assert.equal(edges.calls.some((c) => c[0] === 'bindChild'), false, '失败不产生边');
});

test('正文为空：不建任务（先校验再 create）', async () => {
  const edges = fakeEdges();
  const tasks = fakeGateway();

  // fork 复制空正文 → 直接失败，且 create 一次都没调
  await assert.rejects(() => derive('fork', { origin: { ...ORIGIN, body: '   ' }, tasks, edges }));
  assert.equal(tasks.calls.length, 0);
  assert.equal(edges.rows.get(1).state, 'failed');
});

test('输入值对象：非法 origin 在构造期就抛，不会走到落意图', async () => {
  const { DerivationRequest } = await import(MODEL);
  assert.throws(() => new DerivationRequest({ ref: { topicKey: '', seq: 0 } }), /origin/);
  assert.throws(() => new DerivationRequest(/** @type {any} */ (null)), /origin/);
});

test('多态扩展点：新派生只需继承并覆写 compose / afterBind，顺序仍由基类锁死', async () => {
  const { Derivation, DerivationRequest, SelectionQuote } = await import(MODEL);

  /** 假想的第四种派生（不注册进 CTORS）：验收任务。 */
  class AcceptanceDerivation extends Derivation {
    kind = 'reopen'; // 表是封闭的，扩展时要同时登记 kind
    label = '验收';
    compose() {
      return `# 验收\n\n${this.request.text}\n`;
    }
    async afterBind(child) {
      assert.ok(this.request.quote instanceof SelectionQuote, '输入值对象在钩子里可直接取用');
      await this.replaceParent(child);
    }
  }

  const log = [];
  const edges = fakeEdges(log);
  const tasks = fakeGateway({}, log);
  const res = await new AcceptanceDerivation({ tasks, edges }, new DerivationRequest(ORIGIN, '看完没问题')).run();

  assert.deepEqual(log.map((c) => c[0]), ['insertIntent', 'create', 'bindChild', 'supersede', 'settle']);
  assert.equal(res.child.seq, 42);
});

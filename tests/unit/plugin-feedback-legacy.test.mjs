// 插件侧的语义接管：v24 把 task_links 拆成「宿主结构 + 插件语义」，
// 旧边的 kind 以快照形式交接进来，这里把它变成注解表里的行。
//
// 这一步不做的话，语义只活在 plugin_legacy_data 里 —— 宿主已经 DROP 了旧表，
// 那份快照就是唯一副本，而没有任何人读它。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const TREE = '../../packages/plugin-feedback/src/server/tree/index.ts';
const PLUGIN = '../../packages/plugin-feedback/src/server/index.ts';

async function withPlugin(fn) {
  const s = await createTestStore();
  try {
    const { db } = await import('../../src/modules/localtask/infra/repo/open.ts');
    const model = await import(TREE);
    const { default: plugin } = await import(PLUGIN);
    model.migrate(db(), 0);
    await fn({ conn: db(), model, plugin, ctx: { storage: db(), log: () => {} } });
  } finally {
    s.reset?.();
  }
}

test('restore：历史边一次落 done，重复导入幂等（激活失败重跑不会重复）', async () => {
  await withPlugin(({ conn, model }) => {
    const edges = model.feedbackEdges(conn);
    const edge = {
      kind: 'reopen',
      parent: { topicKey: 'r:a', seq: 1 },
      child: { topicKey: 'r:a', seq: 2 },
      round: 2,
      createdAt: 100,
    };
    edges.restore(edge);
    edges.restore(edge);
    const rows = conn.all('SELECT round, state FROM plugin_feedback_edge');
    assert.equal(rows.length, 1, '一父约束让重复导入被忽略');
    assert.equal(rows[0].state, 'done');
    assert.equal(rows[0].round, 2);
  });
});

test('migrateLegacy：按 createdAt 升序推轮次，跳过无效地址与 fork', async () => {
  await withPlugin(async ({ conn, plugin, ctx }) => {
    await plugin.migrateLegacy(ctx, 'task_links', {
      version: 1,
      edges: [
        { child: { topicKey: 'r:a', seq: 2 }, parent: { topicKey: 'r:a', seq: 1 }, kind: 'reopen', createdAt: 10 },
        { child: { topicKey: 'r:a', seq: 3 }, parent: { topicKey: 'r:a', seq: 2 }, kind: 'reopen', createdAt: 20 },
        { child: { topicKey: 'r:a', seq: 4 }, parent: { topicKey: 'r:a', seq: 3 }, kind: 'comment', createdAt: 30 },
        { child: { topicKey: '', seq: 5 }, parent: { topicKey: 'r:a', seq: 4 }, kind: 'reopen', createdAt: 40 },
        { child: { topicKey: 'r:a', seq: 6 }, parent: { topicKey: 'r:a', seq: 5 }, kind: 'fork', createdAt: 50 },
      ],
    });
    const rows = conn.all('SELECT child_seq AS seq, round FROM plugin_feedback_edge ORDER BY child_seq');
    assert.deepEqual(
      rows.map((r) => [Number(r.seq), Number(r.round)]),
      [
        [2, 2],
        [3, 3],
        [4, 4],
      ],
      '根任务算第 1 轮，子边逐级 +1；无效地址与 fork 不入表'
    );
  });
});

test('migrateLegacy：重复激活幂等，行数与内容不漂', async () => {
  await withPlugin(async ({ conn, plugin, ctx }) => {
    const payload = {
      version: 1,
      edges: [
        { child: { topicKey: 'r:a', seq: 2 }, parent: { topicKey: 'r:a', seq: 1 }, kind: 'reopen', createdAt: 10 },
        { child: { topicKey: 'r:a', seq: 3 }, parent: { topicKey: 'r:a', seq: 2 }, kind: 'reopen', createdAt: 20 },
      ],
    };
    await plugin.migrateLegacy(ctx, 'task_links', payload);
    await plugin.migrateLegacy(ctx, 'task_links', payload);
    const rows = conn.all('SELECT child_seq AS seq, round FROM plugin_feedback_edge ORDER BY child_seq');
    assert.deepEqual(
      rows.map((r) => [Number(r.seq), Number(r.round)]),
      [
        [2, 2],
        [3, 3],
      ]
    );
  });
});

test('migrateLegacy：其他 kind 的快照不归本插件管', async () => {
  await withPlugin(async ({ conn, plugin, ctx }) => {
    await plugin.migrateLegacy(ctx, 'templates', { rows: [] });
    assert.equal(conn.get('SELECT count(*) AS c FROM plugin_feedback_edge').c, 0);
  });
});

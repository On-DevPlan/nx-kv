// 集成测试（vitest 车道 · .int.test.tsx）：localtask repo 全链路（建主题 → 领取 → 完成）
// 与 blocks 索引读写共用同一临时库。
//
// 隔离：createTestStore 把 NX_KV_HOME / NX_KV_DB 指进系统临时目录，绝不碰真实 ~/.nx-kv；
// src 模块全部动态 import——必须在夹具设好环境**之后**加载（core/paths 在 import 时读 env）。
import { afterAll, describe, expect, it } from 'vitest';
import { createTestStore } from '../support/test-store.mjs';

const store = await createTestStore();

const { ensureTopic } = await import('../../src/modules/localtask/infra/repo/topics.js');
const { insertTask, claimTask, completeTask, getTaskRow } = await import(
  '../../src/modules/localtask/infra/repo/tasks.js'
);
const { replaceBodyBlocks, listBodyBlocks, clearBodyBlocks } = await import(
  '../../src/core/attachmentdb/blocks.js'
);
const { getDb } = await import('../../src/core/db/index.js');
const { isClaimed, isDone, isPending } = await import('../../src/shared/task-status.js');

afterAll(() => {
  store.reset();
});

describe('localtask 生命周期（repo 集成）', () => {
  it('pending → claimed → done 全链路；终态守卫拒绝重复领取 / 重复完成', () => {
    const topic = ensureTopic('vitest-lifecycle', { cwd: 'D:/tmp/vitest-lifecycle' });
    const t = insertTask(topic.id, { text: '# 集成测试任务\n\n领完即毕' });

    // getTaskRow 返回 { row, task }——状态谓词吃的是 JSON 形态的 task
    let row = getTaskRow(topic.id, t.id);
    expect(isPending(row!.task)).toBe(true);

    const claimed = claimTask(topic.id, t.id, { byKey: 'vitest', byName: 'vitest-worker' });
    expect(claimed).not.toBeNull();
    row = getTaskRow(topic.id, t.id);
    expect(isClaimed(row!.task)).toBe(true);

    expect(completeTask(topic.id, t.id, { feedback: '完成了' })).toBe(true);
    row = getTaskRow(topic.id, t.id);
    expect(isDone(row!.task)).toBe(true);

    // 守卫：done 不可再领（claim 只认 pending）、不可再完成（complete 只认 claimed）
    expect(claimTask(topic.id, t.id)).toBeNull();
    expect(completeTask(topic.id, t.id, { feedback: '再完成' })).toBe(false);
  });

  it('blocks 索引：整体替换幂等，clearBodyBlocks 清场', () => {
    const db = getDb();
    const bodyId = 'vitest-body-1';
    replaceBodyBlocks(db, 'task', bodyId, [
      { seq: 0, blockId: 'b0', hash: 'h0', excerpt: '第一段' },
      { seq: 1, blockId: 'b1', hash: 'h1', excerpt: '第二段' },
    ]);
    expect(listBodyBlocks(db, 'task', bodyId).map((b) => b.blockId)).toEqual(['b0', 'b1']);

    // 整体替换而非增量：同 id 重写不叠行
    replaceBodyBlocks(db, 'task', bodyId, [{ seq: 0, blockId: 'b0', hash: 'h0', excerpt: '第一段' }]);
    expect(listBodyBlocks(db, 'task', bodyId)).toHaveLength(1);

    clearBodyBlocks(db, 'task', bodyId);
    expect(listBodyBlocks(db, 'task', bodyId)).toEqual([]);
  });
});

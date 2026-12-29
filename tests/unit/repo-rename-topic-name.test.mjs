// #297：仓库改名后，名下队列 topic 名跟着对齐（读侧 topicView + syncQueues 落库）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

test('#297 仓库改名：topic 名读侧对齐，syncQueues 同步落库', async () => {
  const s = await createTestStore();
  try {
    const repos = await import('../../src/modules/repos/service.ts');
    const lt = await import('../../src/modules/localtask/service.ts');
    const repoLayer = (await import('../../src/modules/localtask/infra/repo/index.ts')).default;

    const path = join(s.dir, 'repo-dir');
    const added = await repos.addRepo({ path, name: '旧仓库名', key: 'probe/rename' });
    await lt.syncQueues();
    const key = lt.normalizeCwd(path).key;
    assert.equal((await lt.getTopicView(key)).name, '旧仓库名');

    // 只改登记名：读侧立刻对齐（存量的过期 topic 名也能马上纠正）
    await repos.updateRepo(added.id, { name: '新仓库名' });
    assert.equal((await lt.getTopicView(key)).name, '新仓库名');

    // syncQueues（repo.update 动作的收口）：DB 里的 topic 名也同步
    await lt.syncQueues();
    assert.equal(repoLayer.topics.getTopic(key).name, '新仓库名');
  } finally {
    s.reset();
  }
});

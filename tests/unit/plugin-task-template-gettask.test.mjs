// task-template gettask：任意任务绑定多条模板 + 全局 / 仓库作用域 + 领取提示词区块。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const REPO = 'local/tpl-demo';
const OTHER_REPO = 'local/tpl-other';
const TOPIC = 'topic-tpl-demo';

test('task-template gettask：多模板绑定、作用域过滤、未绑定不出区块', async () => {
  const s = await createTestStore();
  try {
    const repos = await import('../../src/modules/repos/service.js');
    await repos.addRepo({ path: s.appDir, key: REPO, name: 'tpl-demo', type: 'dev' });
    const host = await import('../../src/modules/plugin/host.ts');
    const { listGetTaskEntries } = await import('../../src/modules/plugin/gettask.ts');

    const decl = await listGetTaskEntries({});
    const hit = decl.entries.find((e) => e.segment === 'plugin:task-template:templates');
    assert.ok(hit, 'task-template 声明了任务模板 dock 区块');
    assert.equal(hit.ui?.panel, 'task-templates');
    assert.equal(hit.tag, 'nxkv.plugin.task-template.templates');

    const global = await host.callRpc('task-template', 'addTemplate', {
      name: '全局补充要求',
      body: '## 全局\n\n所有仓库都要遵守。',
      scope: ['*'],
    });
    const scoped = await host.callRpc('task-template', 'addTemplate', {
      name: '仓库补充要求',
      body: '## 仓库\n\n只在当前仓库生效。',
      scope: [`repo:${REPO}`],
    });
    const other = await host.callRpc('task-template', 'addTemplate', {
      name: '别的仓库要求',
      body: '## 其他\n\n不该出现在本仓库列表。',
      scope: [`repo:${OTHER_REPO}`],
    });
    assert.equal(global.template.scope[0], '*');
    assert.equal(scoped.template.scope[0], `repo:${REPO}`);
    assert.equal(other.template.scope[0], `repo:${OTHER_REPO}`);

    // dock 列表按上下文过滤：全局 + 当前仓库，别的仓库不出现。
    const listed = await host.callRpc('task-template', 'taskTemplatesList', {}, { repoKey: REPO });
    const names = listed.templates.map((t) => t.name);
    assert.ok(names.includes('全局补充要求'));
    assert.ok(names.includes('仓库补充要求'));
    assert.ok(!names.includes('别的仓库要求'));

    // 未绑定任何模板的任务不出区块。
    const none = await collectFor(host, { id: 101, projectKey: REPO }, TOPIC, REPO);
    assert.equal(none.blocks.filter((b) => b.pluginId === 'task-template').length, 0);

    // 绑定两条（多选）：data 里按绑定顺序出现两条。
    const saved = await host.callRpc('task-template', 'taskTemplatesSave', {
      taskKey: 101,
      ids: [global.template.id, scoped.template.id],
    });
    assert.equal(saved.ids.length, 2);
    const got = await host.callRpc('task-template', 'taskTemplatesGet', { taskKey: 101 });
    assert.deepEqual(got.ids, saved.ids);

    const both = await collectFor(host, { id: 101, projectKey: REPO }, TOPIC, REPO);
    const block = both.blocks.find((b) => b.pluginId === 'task-template');
    assert.ok(block, '绑定后出任务模板区块');
    assert.equal(block.data.templateCount, 2);
    assert.match(String(block.data.templates[0].name), /全局补充要求/);
    assert.match(String(block.data.templates[0].body), /所有仓库都要遵守/);
    assert.match(String(block.data.templates[1].body), /只在当前仓库生效/);
    assert.ok(!JSON.stringify(block.data).includes('不该出现'));

    // 只绑仓库模板：全局模板不跟着出现。
    await host.callRpc('task-template', 'taskTemplatesSave', {
      taskKey: 102,
      ids: [scoped.template.id],
    });
    const onlyScoped = await collectFor(host, { id: 102, projectKey: REPO }, TOPIC, REPO);
    const onlyBlock = onlyScoped.blocks.find((b) => b.pluginId === 'task-template');
    assert.equal(onlyBlock.data.templateCount, 1);
    assert.doesNotMatch(JSON.stringify(onlyBlock.data), /全局补充要求/);

    // 内置 ref 模板也可绑定（不因不是数据库行而被跳过）。
    await host.callRpc('task-template', 'taskTemplatesSave', { taskKey: 103, ids: ['ref'] });
    const builtinTask = await collectFor(host, { id: 103, projectKey: REPO }, TOPIC, REPO);
    assert.match(JSON.stringify(builtinTask.blocks.find((b) => b.pluginId === 'task-template').data), /ref 生成/);

    // 绑定不存在的模板 id：读取保留，交付时跳过。
    await host.callRpc('task-template', 'taskTemplatesSave', {
      taskKey: 104,
      ids: [global.template.id, 't_deadbeef'],
    });
    const stale = await collectFor(host, { id: 104, projectKey: REPO }, TOPIC, REPO);
    const staleBlock = stale.blocks.find((b) => b.pluginId === 'task-template');
    assert.equal(staleBlock.data.templateCount, 1, '不存在的模板在交付时跳过');

    // 交付装配：区块标签与正文都进 instruction。
    const { assembleDelivery } = await import('../../src/modules/claim/assemble.ts');
    const out = await assembleDelivery({
      task: { id: 101, text: '任意任务' },
      attachCtx: null,
      goalCtx: null,
      groupCtx: null,
      queueInfo: null,
      gettaskBlocks: both.blocks,
    });
    assert.match(out.instruction, /<nxkv\.plugin\.task-template\.templates>/);
    assert.match(out.instruction, /本任务绑定了 2 条模板/);
    assert.match(out.instruction, /所有仓库都要遵守/);

    // 非真实任务号拒绝写入。
    await assert.rejects(
      () => host.callRpc('task-template', 'taskTemplatesSave', { taskKey: 0, ids: [global.template.id] }),
      /真实任务号/,
    );
  } finally {
    s.reset();
  }
});

async function collectFor(_host, task, topicKey, repoKey) {
  const { collectGetTaskBlocks } = await import('../../src/modules/plugin/gettask.ts');
  return collectGetTaskBlocks(task, { topicKey, repoKey });
}

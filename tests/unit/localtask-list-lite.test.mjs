// localtask.list --lite：列表不带任务回填正文（roundSummary / feedback 是同一份文本的两个名字），
// 只给前 80 字 summaryBrief；面板轮询走 lite，单条全文由 localtask.show 按需取。
// 缺省（CLI / 其它端）形状不变——过渡别名 feedback 仍原样返回。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as svc from '../../src/modules/localtask/service.js';

const tmp = mkdtempSync(join(tmpdir(), 'nx-kv-list-lite-'));
const dir = join(tmp, 'proj');
mkdirSync(dir, { recursive: true });
process.env.NX_KV_LOCALTASK_STORE = join(tmp, 'localtasks.json');
process.env.NX_KV_CONFIG = join(tmp, 'config.json');

process.on('exit', () => {
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {
    /* 清理失败不影响结果 */
  }
});

test('listTasks({lite}) 剥掉 roundSummary/feedback 给 summaryBrief；缺省原样', async () => {
  await svc.resetLocaltaskStore();
  const summary = '完成总结：' + '很长的回填正文'.repeat(40);
  const added = await svc.addTask({ cwd: dir, text: '# 任务正文\n内容' });
  const id = added.task.id;
  await svc.closeTasks({ cwd: dir, ids: [id], status: 'done', summary });

  const topicOf = (d) => (d.topics || []).find((t) => t.cwd === dir);
  const fullRow = topicOf(await svc.listTasks()).tasks.find((t) => Number(t.id) === Number(id));
  assert.equal(fullRow.roundSummary, summary);
  assert.equal(fullRow.feedback, summary, '缺省列表仍带过渡别名');

  const liteRow = topicOf(await svc.listTasks({ lite: true })).tasks.find((t) => Number(t.id) === Number(id));
  assert.equal('roundSummary' in liteRow, false);
  assert.equal('feedback' in liteRow, false);
  assert.equal(liteRow.summaryBrief, summary.slice(0, 80));
  assert.equal(liteRow.text, fullRow.text, '正文 / 元数据保持不变');
  assert.equal(liteRow.status, 'done');

  // 单条详情（localtask.show → getTask）仍给全文
  const one = await svc.getTask({ cwd: dir, id });
  assert.equal(one.roundSummary, summary);
});

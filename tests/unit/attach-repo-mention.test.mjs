// #306：仓库正文引用 nxkv://repo/<归一化 key> → 自动落 kind=repo 附件，
// 提示词里带绝对路径 + repo:<key> 标识 + 强制参考源码。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'nxkv-repo-mention-'));
process.env.NX_KV_HOME = join(root, 'home');
process.env.NX_KV_DB = join(root, 'db.sqlite');

const repos = await import('../../src/modules/repos/service.js');
const lt = await import('../../src/modules/localtask/service.js');
const ops = await import('../../src/modules/localtask/ops/attach.js');
const { attachTemplateCtx, attachmentInstruction } = await import('../../src/modules/localtask/ops/attach-template.js');

const cwd = join(root, 'work');

test('#306 正文里的 nxkv://repo/<key> 落成 repo 附件，并进入提示词强制参考', async () => {
  const checkout = mkdtempSync(join(root, 'checkout-'));
  await repos.addRepo({ path: checkout, key: 'Demo/Self', type: 'dev', name: 'nx-kv-self' });
  const { task } = await lt.addTask({
    cwd,
    text: '# 仓库引用\n\n参考 [nx-kv-self](nxkv://repo/Demo/Self) 实现。',
  });
  const list = await ops.listTaskAttachments({ cwd, id: task.id });
  const hit = (list.attachments || []).find((a) => a.kind === 'repo');
  assert.ok(hit, '正文引用自动登记 repo 附件');
  assert.equal(hit.repoKey, 'demo/self', '标识用归一化 key');
  assert.equal(hit.localPath, checkout, '带 checkout 绝对路径');
  assert.equal(hit.repoId, 'repo:demo/self');
  assert.equal(hit.repoUri, 'nxkv://repo/demo/self');

  const { attach } = attachTemplateCtx([hit]);
  const item = attach.list[0];
  assert.equal(item.mandatory, true);
  assert.equal(item.repo.id, 'repo:demo/self');
  assert.equal(item.repo.uri, 'nxkv://repo/demo/self');
  assert.equal(item.repo.localPath, checkout);
  const text = attachmentInstruction([hit]);
  assert.match(text, /必须访问/);
  assert.match(text, /实现必须参考该仓库源码/);
  assert.match(text, /repo:demo\/self/);
  assert.match(text, /nxkv:\/\/repo\/demo\/self/);
  assert.ok(text.includes(checkout), '提示词里有绝对路径');
});

test('#306 未登记的仓库引用不编造空指针', async () => {
  const { task } = await lt.addTask({
    cwd,
    text: '# 未登记仓库\n\n[不存在](nxkv://repo/no/such-repo)',
  });
  const list = await ops.listTaskAttachments({ cwd, id: task.id });
  assert.equal((list.attachments || []).filter((a) => a.kind === 'repo').length, 0);
});

test('#306 CLI --repo 嵌进正文的写法是 nxkv://repo/<归一化 key>', async () => {
  const { task } = await lt.addTask({ cwd, text: '# 挂仓库\n\n正文' });
  const r = await ops.attachToTask({ id: task.id, cwd, repo: 'demo/self' });
  assert.equal(r.kind, 'repo');
  assert.equal(r.markdown, '[nx-kv-self](nxkv://repo/demo/self)');
});

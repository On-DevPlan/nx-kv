// 类 markdown 附件嵌入的解析/生成（shared/attach.js）。
// 这份实现是 Node 与浏览器**共用**的，任何一侧的改动都会影响另一侧，所以边界
// 必须钉死：哪些算嵌入、哪些必须原样留在纯文本里。
// 最要紧的一条：**不能把普通链接当成附件**——误判的后果不是报错，而是
// 「预览 404 + 同步时白跑一趟网络」，还很难看出是解析的锅。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendEmbed, attachmentIds, attachmentRefs, embedMarkdown, looksLikeFileId, parseEmbeds, stripEmbeds,
} from '../../src/shared/attach.js';

const ID = 'a'.repeat(32);
const ID_DOCX = `${'b'.repeat(32)}.docx`;

test('looksLikeFileId：只认后端那种 hex（可带扩展名）', () => {
  assert.equal(looksLikeFileId(ID), true);
  assert.equal(looksLikeFileId(ID_DOCX), true);
  assert.equal(looksLikeFileId(ID.toUpperCase()), true, 'hex 大小写都该认');

  assert.equal(looksLikeFileId('https://example.com/a.png'), false);
  assert.equal(looksLikeFileId('./报表.md'), false, '相对路径不是附件');
  assert.equal(looksLikeFileId('/files/abc'), false, '站点路径不是附件');
  assert.equal(looksLikeFileId('abc'), false);
  assert.equal(looksLikeFileId(''), false);
  assert.equal(looksLikeFileId('a'.repeat(15)), false, '不足 16 位 hex 不是附件 id');
  assert.equal(looksLikeFileId('a'.repeat(16)), true, '16 位 hex 起视为合法');
});

test('parseEmbeds：切开文本与嵌入，顺序保持不变', () => {
  const text = `看这个 ![图](${ID}) 还有 [报告](${ID_DOCX})`;
  const segs = parseEmbeds(text);
  assert.deepEqual(segs.map((s) => s.type), ['text', 'image', 'text', 'file']);
  assert.equal(segs[1].id, ID);
  assert.equal(segs[1].alt, '图');
  assert.equal(segs[3].id, ID_DOCX);
  assert.equal(segs[3].alt, '报告');
  // 纯文本片段原样保留（渲染端只做嵌入，不做 markdown）
  assert.match(segs[0].value, /^看这个 /);
});

test('parseEmbeds：普通 markdown 链接一律不动', () => {
  const text = '见 [文档](https://example.com/x.md) 与 [本地](./a.md)';
  const segs = parseEmbeds(text);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].type, 'text');
  assert.equal(segs[0].value, text);
});

test('parseEmbeds：没有嵌入时返回单段文本，空串返回空数组', () => {
  assert.deepEqual(parseEmbeds('just text'), [{ type: 'text', value: 'just text' }]);
  assert.deepEqual(parseEmbeds(''), []);
  assert.deepEqual(parseEmbeds(null), []);
});

test('attachmentIds：去重且保序', () => {
  const text = `![a](${ID}) 文字 [b](${ID}) [c](${ID_DOCX})`;
  assert.deepEqual(attachmentIds(text), [ID, ID_DOCX]);
  assert.deepEqual(attachmentIds('没有附件'), []);
});

test('attachmentRefs：同一 id 取首次出现的说明文字（它会被当本地文件名）', () => {
  const refs = attachmentRefs(`![季度报表.docx](${ID_DOCX}) 后来又叫 ![](${ID_DOCX})`);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].alt, '季度报表.docx');
  assert.equal(refs[0].kind, 'image');
});

test('embedMarkdown：按类型给图片/链接语法，并清掉会破坏语法的方括号', () => {
  assert.equal(embedMarkdown({ name: '图', id: ID, kind: 'image' }), `![图](${ID})`);
  assert.equal(embedMarkdown({ name: '报告.docx', id: ID_DOCX, kind: 'file' }), `[报告.docx](${ID_DOCX})`);
  assert.equal(embedMarkdown({ name: 'a[b]c', id: ID, kind: 'file' }), `[abc](${ID})`);
  assert.equal(embedMarkdown({ name: 'x', id: '', kind: 'file' }), '');
  assert.equal(embedMarkdown({ id: ID, kind: 'file' }), `[${ID}](${ID})`, '没名字就用 id 当文字');
});

test('appendEmbed：图片单独成块，链接仍紧贴上一行', () => {
  const img = `![图](${ID})`;
  const file = `[报告](${ID_DOCX})`;
  assert.equal(appendEmbed('正文', img), `正文\n\n${img}`);
  assert.equal(appendEmbed('正文\n', img), `正文\n\n${img}`, '只有一个换行时补成空行');
  assert.equal(appendEmbed('正文\n\n', img), `正文\n\n${img}`, '已有空行不重复加');
  assert.equal(appendEmbed('正文', file), `正文\n${file}`);
  assert.equal(appendEmbed('', img), img);
  assert.equal(appendEmbed('正文', ''), '正文');
});

test('stripEmbeds：去掉嵌入只留文字（列表摘要用）', () => {
  const text = `修一下 logo ![图](${ID})  顺便更新文案`;
  assert.equal(stripEmbeds(text), '修一下 logo 顺便更新文案');
});

test('往返：生成的嵌入能被自己解析回来', () => {
  const md = embedMarkdown({ name: '架构图.png', id: ID, kind: 'image' });
  const refs = attachmentRefs(`任务 A ${md}`);
  assert.deepEqual(refs, [{ id: ID, kind: 'image', alt: '架构图.png' }]);
});

// ── #184：--repo 挂参考仓库（登记指针 + 按 key 去重 + 未登记报错） ──────────
test('#184 localtask attach --repo：登记仓库指针，按 key 去重，未登记报错', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'nxkv-att-repo-'));
  process.env.NX_KV_HOME = join(root, 'home');
  process.env.NX_KV_DB = join(root, 'db.sqlite');
  const cwd = 'D:/a_js/js_proj/nx-kv';
  const repos = await import('../../src/modules/repos/service.js');
  await repos.addRepo({ path: cwd, key: 'demo/self', type: 'dev', name: 'nx-kv-self' });
  const lt = await import('../../src/modules/localtask/service.js');
  const ops = await import('../../src/modules/localtask/ops/attach.js');
  const { task } = await lt.addTask({ cwd, text: '# 挂仓库\n\n正文' });

  const r1 = await ops.attachToTask({ id: task.id, cwd, repo: 'demo/self', noEmbed: true });
  assert.equal(r1.kind, 'repo');
  assert.match(String(r1.fileId), /^att_repo_/);
  // 同一仓库再挂一次：复用同一资源行（按 key 去重）
  const r2 = await ops.attachToTask({ id: task.id, cwd, repo: 'demo/self', noEmbed: true });
  assert.equal(r2.fileId, r1.fileId);

  // 未登记仓库：明确报错，不退化成 folder
  await assert.rejects(
    () => ops.attachToTask({ id: task.id, cwd, repo: 'no/such-repo', noEmbed: true }),
    /未登记|不存在/,
  );

  // 视图模型：kind / localPath / usage 齐备
  const list = await ops.listTaskAttachments({ cwd, id: task.id });
  const hit = (list.attachments || list.list || []).find((a) => a.kind === 'repo');
  assert.ok(hit, '附件清单里有 repo 条目');
  assert.equal(hit.repoKey, 'demo/self');
  assert.ok(hit.localPath, '带 checkout 绝对路径');
  assert.match(String(hit.usage), /repo get --id demo\/self/);
});

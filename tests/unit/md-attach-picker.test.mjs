import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  embedForAttachment,
  embedForDoc,
  embedForTask,
  mentionQueryAt,
  padEmbed,
  parseMentionHref,
} from '../../src/web/frontend/modules/md/attach-mention.js';
import {
  buildMentionItems,
  docPoolForQuery,
  highlightParts,
} from '../../src/web/frontend/modules/md/attach-picker-model.js';

// #108 / #248：md 编辑器里打 @ 唤起引用面板（任务 / 文档 / 附件）。

test('mentionQueryAt：段落里 @ 后可为中文', () => {
  assert.deepEqual(mentionQueryAt('正文@'), { at: 2, query: '' });
  assert.deepEqual(mentionQueryAt('正文@画布'), { at: 2, query: '画布' });
  assert.deepEqual(mentionQueryAt('@'), { at: 0, query: '' });
  assert.deepEqual(mentionQueryAt('看 @b_1'), { at: 2, query: 'b_1' });
});

test('mentionQueryAt：前面是词字符不触发（邮箱/句中不算）', () => {
  assert.equal(mentionQueryAt('mail@'), null);
  assert.equal(mentionQueryAt('a_b@'), null);
});

test('mentionQueryAt：不是 @ / 中间有空格不触发', () => {
  assert.equal(mentionQueryAt('正文'), null);
  assert.equal(mentionQueryAt('看 @任务 标题'), null);
});

test('parseMentionHref：task 取全局 id、ref 取 refId、repo 取归一化 key', () => {
  assert.deepEqual(parseMentionHref('nxkv://task/42'), { kind: 'task', id: 42 });
  assert.deepEqual(parseMentionHref('nxkv://ref/ref_9'), { kind: 'ref', id: 'ref_9' });
  assert.deepEqual(parseMentionHref('nxkv://repo/GitHub.com/Org/Name'), { kind: 'repo', id: 'github.com/org/name' });
  assert.equal(parseMentionHref('https://x.com/1'), null);
  assert.equal(parseMentionHref('nxkv://folder/att_folder_1'), null);
});

test('embedForAttachment：图片用 ![]()、文件用 []()（fileId）', () => {
  assert.equal(
    embedForAttachment({ kind: 'image', id: 'abc123', name: '图.png' }),
    '![图.png](abc123)'
  );
  assert.equal(
    embedForAttachment({ kind: 'file', id: 'def456', name: '报告.pdf' }),
    '[报告.pdf](def456)'
  );
});

test('embedForAttachment：URL / 任务 / 文档 / 仓库引用', () => {
  assert.equal(
    embedForAttachment({ kind: 'url', url: 'https://example.com', name: '链接' }),
    '[链接](https://example.com)'
  );
  assert.equal(
    embedForAttachment({ kind: 'task', taskId: 42, name: '#7 标题' }),
    '[#7 标题](nxkv://task/42)'
  );
  assert.equal(
    embedForAttachment({ kind: 'ref', refId: 'r_9', name: '设计文档' }),
    '[设计文档](nxkv://ref/r_9)'
  );
  assert.equal(
    embedForAttachment({ kind: 'repo', repoKey: 'GitHub.com/Org/Name', name: 'nx-kv' }),
    '[nx-kv](nxkv://repo/github.com/org/name)'
  );
});

test('embedForAttachment：名字里的方括号被去掉（免得破 markdown）', () => {
  assert.equal(
    embedForAttachment({ kind: 'file', id: 'x1', name: 'a[b].txt' }),
    '[ab.txt](x1)'
  );
});

test('embedForTask / embedForDoc：用全局 task id 与 refId', () => {
  assert.equal(
    embedForTask({ id: 7, taskId: 42, text: '# 标题\n正文' }),
    '[#7 标题](nxkv://task/42)',
  );
  assert.equal(embedForTask({ id: 7, text: '# 缺全局 id' }), '');
  assert.equal(
    embedForDoc({ ref: 'ref:ref_9', title: '设计文档' }),
    '[设计文档](nxkv://ref/ref_9)',
  );
});

test('buildMentionItems：任务 → 仓库 → 文档 → 附件四段，仓库名可被搜到并生成 nxkv://repo/<key>', () => {
  const items = buildMentionItems({
    tasks: [
      { id: 2, taskId: 102, text: '# 侧边栏分页' },
      { id: 3, taskId: 103, text: '# 别的任务' },
    ],
    repos: [
      { key: 'github.com/org/sidebar-kit', name: '侧边栏组件库', desc: '侧边栏参考实现', type: 'ref' },
      { key: 'github.com/org/other', name: '别的仓库', desc: '无关', type: 'dev' },
    ],
    docs: [{ ref: 'ref:r1', title: '侧边栏设计稿', desc: '布局' }],
    attachments: [
      { id: 'a1', kind: 'file', name: '侧边栏.png', title: '侧边栏.png' },
      { id: 'a2', kind: 'task', taskId: 103, seq: 3, title: '已挂任务' },
      { id: 'a3', kind: 'repo', repoKey: 'github.com/org/sidebar-kit', name: '侧边栏组件库' },
    ],
  }, '侧边栏');
  assert.deepEqual(items.map((x) => x.kind), ['task', 'repo', 'doc', 'attachment']);
  assert.equal(items[0].embed, '[#2 侧边栏分页](nxkv://task/102)');
  assert.equal(items[1].label, '侧边栏组件库');
  assert.equal(items[1].embed, '[侧边栏组件库](nxkv://repo/github.com/org/sidebar-kit)');
  assert.equal(items[1].already, true, '已挂的 repo 附件在仓库段标已引用');
  assert.equal(items[2].embed, '[侧边栏设计稿](nxkv://ref/r1)');
  // 已挂过的 task / repo 附件不进通用附件区
  assert.ok(!items.some((x) => x.kind === 'attachment' && (x.attachment.id === 'a2' || x.attachment.id === 'a3')));
});

test('buildMentionItems：仓库池为空时保持原有三段顺序', () => {
  const items = buildMentionItems({
    tasks: [
      { id: 2, taskId: 102, text: '# 侧边栏分页' },
      { id: 3, taskId: 103, text: '# 别的任务' },
    ],
    docs: [{ ref: 'ref:r1', title: '侧边栏设计稿', desc: '布局' }],
    attachments: [
      { id: 'a1', kind: 'file', name: '侧边栏.png', title: '侧边栏.png' },
      { id: 'a2', kind: 'task', taskId: 103, seq: 3, title: '已挂任务' },
    ],
  }, '侧边栏');
  assert.deepEqual(items.map((x) => x.kind), ['task', 'doc', 'attachment']);
  assert.equal(items[0].embed, '[#2 侧边栏分页](nxkv://task/102)');
  assert.equal(items[1].embed, '[侧边栏设计稿](nxkv://ref/r1)');
  // 已挂过的 task 附件不进附件区（在任务段里标已引用）
  assert.ok(!items.some((x) => x.kind === 'attachment' && x.attachment.id === 'a2'));
});

test('buildMentionItems：空查询给默认候选，存量 task/ref 附件补进对应分组', () => {
  const items = buildMentionItems({
    tasks: [],
    docs: [],
    attachments: [
      { id: 't1', kind: 'task', taskId: 9, seq: 4, title: '跨主题任务' },
      { id: 'r1', kind: 'ref', refId: 'ref_x', title: '存量文档' },
    ],
  }, '');
  assert.deepEqual(items.map((x) => x.kind), ['task', 'doc']);
  assert.ok(items.every((x) => x.already));
});

test('docPoolForQuery：空查询只给当前范围，输入关键字切到全局文档库', () => {
  const scope = [{ ref: 'ref:r1', title: '本地文档', desc: '本地' }];
  const library = [
    { ref: 'ref:r1', title: '本地文档', desc: '本地' },
    { ref: 'ref:r9', title: '47线上服务器', desc: 'ssh 47.110.80.47' },
  ];
  assert.deepEqual(docPoolForQuery(scope, library, '').map((d) => d.ref), ['ref:r1']);
  assert.deepEqual(docPoolForQuery(scope, library, '   ').map((d) => d.ref), ['ref:r1']);
  assert.deepEqual(docPoolForQuery(scope, library, '47').map((d) => d.ref), ['ref:r1', 'ref:r9']);
  // 全局库没取到就退回当前范围，不让关键字搜索变空
  assert.deepEqual(docPoolForQuery(scope, [], '47').map((d) => d.ref), ['ref:r1']);
});

test('buildMentionItems：文档只按标题 + desc 命中关键字', () => {
  const docs = [
    { ref: 'ref:r1', title: '部署手册', desc: '47 线上服务器' },
    { ref: 'ref:r2', title: '别的文档', desc: '无关' },
  ];
  const hitDesc = buildMentionItems({ tasks: [], docs, attachments: [] }, '47');
  assert.deepEqual(hitDesc.map((x) => x.doc.ref), ['ref:r1']);
  const hitTitle = buildMentionItems({ tasks: [], docs, attachments: [] }, '部署');
  assert.deepEqual(hitTitle.map((x) => x.doc.ref), ['ref:r1']);
  assert.equal(buildMentionItems({ tasks: [], docs, attachments: [] }, 'ref:r2').length, 0);
});

test('highlightParts：大小写不敏感、命中段单独标记', () => {
  assert.deepEqual(highlightParts('SideBAR 面板', 'bar'), [
    { text: 'Side', hit: false },
    { text: 'BAR', hit: true },
    { text: ' 面板', hit: false },
  ]);
  assert.deepEqual(highlightParts('无命中', 'zz'), [{ text: '无命中', hit: false }]);
});

test('padEmbed：前贴中文补一空；文末不补尾空（边界合法）', () => {
  const r = padEmbed('![图](图)', '文', '');
  assert.equal(r.text, ' ![图](图)');
  assert.equal(r.caretAt, ' ![图](图)'.length);
});

test('padEmbed：前后已是空白/边界不重复补', () => {
  assert.equal(padEmbed('[x](id)', ' ', '').text, '[x](id)');
  assert.equal(padEmbed('[x](id)', '', ' ').text, '[x](id)');
});

test('padEmbed：前后都贴字符 → 两侧补空，caretAt 落在插入串末尾', () => {
  const r = padEmbed('![a.png](a.png)', '件', '。');
  assert.equal(r.text, ' ![a.png](a.png) ');
  assert.equal(r.caretAt, r.text.length);
});

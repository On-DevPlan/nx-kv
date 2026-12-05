// 派生任务的附件（#177）：本轮随附 + 父任务边继承。
//
// 三条行为契约：
//   ① 契约里的 attachments → 派生任务附件区（role=attach），资源行缺就补；
//   ② 父任务的边全部继承（role / position / note 原样，doc 绑定不得降级）；
//   ③ 本轮附件与继承来的同 id → 只留一条（继承那条，role 不被改写）。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestStore } from '../support/test-store.mjs';

const store = await createTestStore();
after(() => store.reset());

const { ensureTopic } = await import('../../src/modules/localtask/infra/repo/topics.js');
const { insertTask } = await import('../../src/modules/localtask/infra/repo/tasks.js');
const { deriveFeedback } = await import('../../src/modules/localtask/lifecycle/feedback.js');
const { getDb } = await import('../../src/core/db/index.js');
const { linkAttachment, upsertFileAttachment } = await import('../../src/core/attachmentdb.js');

const IMG = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const FILE = 'b1b2c3d4e5f60718293a4b5c6d7e8f90';
const DOC = 'c1b2c3d4e5f60718293a4b5c6d7e8f90';

function edgesOf(taskRowId) {
  return getDb().all(
    'SELECT attachment_id AS id, role, position, note FROM task_attach WHERE task_id = :id ORDER BY position, attachment_id',
    { id: taskRowId }
  );
}

function childRowOf(topicId, seq) {
  return getDb().get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', { t: topicId, s: Number(seq) });
}

test('本轮 feedback 附件：挂到派生任务附件区（role=attach），资源行补齐', async () => {
  const topic = ensureTopic('att-own', { cwd: 'D:/tmp/att-own' });
  const parent = insertTask(topic.id, { text: '# 本轮附件\n正文' });

  const res = await deriveFeedback({
    key: 'att-own',
    id: parent.id,
    kind: 'feedback',
    feedback: '按这个改',
    attachments: [{ id: IMG, name: '设计稿.png', type: 'image', size: '12 KB' }],
  });
  const child = childRowOf(topic.id, res.id);
  assert.ok(child, '应派生出下一轮任务');

  const edges = edgesOf(child.id);
  assert.equal(edges.length, 1, '本轮附件落一条边');
  assert.equal(edges[0].id, IMG);
  assert.equal(edges[0].role, 'attach', '不是 inline：附件不写进派生正文');

  const row = getDb().get('SELECT id, name FROM attachments WHERE id = :id', { id: IMG });
  assert.ok(row, '资源行必须补上（边有外键）');
  assert.equal(row.name, '设计稿.png');
});

test('父任务附件边：inline / attach 全部继承，role 与 note 原样', async () => {
  const topic = ensureTopic('att-inherit', { cwd: 'D:/tmp/att-inherit' });
  const parent = insertTask(topic.id, { text: `# 继承\n正文\n\n![设计稿](${IMG})` });
  // 正文同步只建 inline；附件区那条（role=attach + note）用 linkAttachment 模拟面板挂载
  upsertFileAttachment(getDb(), { id: FILE, name: '需求.docx', storage: 'external' });
  linkAttachment(getDb(), { host: 'task', hostId: parent.rowId, attachmentId: FILE, role: 'attach', note: '走查用' });

  assert.equal(edgesOf(parent.rowId).length, 2, '前置：父任务两条边');

  const res = await deriveFeedback({ key: 'att-inherit', id: parent.id, kind: 'feedback', feedback: '再改一版' });
  const edges = edgesOf(childRowOf(topic.id, res.id).id);
  assert.deepEqual(
    edges.map((e) => ({ id: e.id, role: e.role, note: e.note })),
    [
      { id: IMG, role: 'inline', note: '' },
      { id: FILE, role: 'attach', note: '走查用' },
    ],
    '父任务的两条边逐条继承（正文没引用 FILE，靠边本体带过来）'
  );
});

test('同 id 去重：本轮又传父边已有的附件 → 只留一条，doc 绑定不被降级', async () => {
  const topic = ensureTopic('att-doc', { cwd: 'D:/tmp/att-doc' });
  const parent = insertTask(topic.id, { text: '# 文档绑定\n正文' });
  upsertFileAttachment(getDb(), { id: DOC, name: '规范.docx', storage: 'local', localPath: 'D:/tmp/att-doc/规范.docx' });
  linkAttachment(getDb(), { host: 'task', hostId: parent.rowId, attachmentId: DOC, role: 'doc', note: '全文进提示词' });

  const res = await deriveFeedback({
    key: 'att-doc',
    id: parent.id,
    kind: 'comment',
    feedback: '这里再确认一下',
    attachments: [{ id: DOC, name: '规范.docx' }],
  });
  const edges = edgesOf(childRowOf(topic.id, res.id).id);
  assert.equal(edges.length, 1, '同 id 不重复挂');
  assert.equal(edges[0].role, 'doc', 'doc 绑定保持 doc（append 的 attach 不覆盖更显式的角色）');
  assert.equal(edges[0].note, '全文进提示词', '边上的说明跟着走');
});

test('非法 / 重复的入参：只落合法且去重后的附件', async () => {
  const topic = ensureTopic('att-bad', { cwd: 'D:/tmp/att-bad' });
  const parent = insertTask(topic.id, { text: '# 非法入参\n正文' });
  const res = await deriveFeedback({
    key: 'att-bad',
    id: parent.id,
    kind: 'feedback',
    feedback: '看看',
    attachments: [
      { id: 'https://example.com/a.png', name: '外链' },
      { id: IMG, name: '一' },
      { id: IMG, name: '一（重复）' },
    ],
  });
  const edges = edgesOf(childRowOf(topic.id, res.id).id);
  assert.equal(edges.length, 1, 'URL 不是附件 id；同 id 只留第一条');
  assert.equal(edges[0].id, IMG);
});

test('无 attachments 入参：行为不变（零附件边）', async () => {
  const topic = ensureTopic('att-none', { cwd: 'D:/tmp/att-none' });
  const parent = insertTask(topic.id, { text: '# 无附件\n正文' });
  const res = await deriveFeedback({ key: 'att-none', id: parent.id, kind: 'feedback', feedback: '改' });
  assert.equal(edgesOf(childRowOf(topic.id, res.id).id).length, 0);
});

test('CLI 通道：attachments 以 JSON 串传入照样落边', async () => {
  const topic = ensureTopic('att-cli', { cwd: 'D:/tmp/att-cli' });
  const parent = insertTask(topic.id, { text: '# JSON 串\n正文' });
  const res = await deriveFeedback({
    key: 'att-cli',
    id: parent.id,
    kind: 'feedback',
    feedback: '改',
    // CLI 的 --attachments 只能先落成字符串（数组 kind 会按逗号切分对象）
    attachments: JSON.stringify([{ id: FILE, name: '需求.docx' }]),
  });
  const edges = edgesOf(childRowOf(topic.id, res.id).id);
  assert.equal(edges.length, 1);
  assert.equal(edges[0].id, FILE);
  assert.equal(edges[0].role, 'attach');
});

test('交付轮次链：每轮带附件摘要（第 1 轮的附件在第 2 轮交付里仍可见）', async () => {
  const topic = ensureTopic('att-chain', { cwd: 'D:/tmp/att-chain' });
  const parent = insertTask(topic.id, { text: `# 带附件的原任务\n正文\n\n![设计稿](${IMG})` });
  const res = await deriveFeedback({ key: 'att-chain', id: parent.id, kind: 'feedback', feedback: '第 2 轮改这里' });

  const { chainBrief } = await import('../../src/modules/localtask/lifecycle/task-view.js');
  const brief = await chainBrief({ key: 'att-chain', id: res.id });
  assert.ok(brief && Array.isArray(brief.chain) && brief.chain.length >= 1, '第 2 轮应带原文链');
  const first = brief.chain[0];
  assert.equal(first.id, parent.id, '链首是最初需求');
  assert.ok(first.attachLine.includes('〔附件〕1 个'), `摘要行给出数量（实际 ${JSON.stringify(first.attachLine)}）`);
  assert.ok(first.attachLine.includes('设计稿'), '带附件名');
  assert.ok(first.attachLine.includes('fileId'), '本机没有副本时明说，别让 agent 以为能直接读');
});

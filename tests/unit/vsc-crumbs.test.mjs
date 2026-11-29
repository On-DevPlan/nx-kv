// #254 · VS Code 式面包屑数据模型：三段解析、同级清单、复制载荷。
// 纯函数直测（不碰 DOM / 网络），夹具即最小 rows/boards/ns。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyPayloadOf, nsDirsOf, nsFirstTargetOf, pathCopyPayload, taskCopyPayload, taskPlainText, taskPreviewOf, taskSiblingsOf, vscTrailOf } from '../../src/web/frontend/components/layout/vsc-crumbs-model.js';

// ── 夹具：ns「nx」含看板 nx（成员 nx-kv / nx-sk）+ 直挂仓库 solo；队列 nx-kv 有任务 ──
const TOPIC_NXKV = {
  key: 't_kv',
  name: 'nx-kv',
  cwd: 'D:\\dev\\nx-kv',
  repo: { key: 'github.com/on/nx-kv', boards: [{ id: 'b_nx', name: 'nx' }] },
  tasks: [
    { id: 28, status: 'done', doneAt: '2026-11-24 10:00:00', deletedAt: '', migratedTo: null },
    { id: 30, status: 'pending', deletedAt: '', migratedTo: null },
    { id: 31, status: 'claimed', deletedAt: '', migratedTo: null },
    { id: 32, status: 'plan', deletedAt: '', migratedTo: null },
    { id: 33, status: 'pending', deletedAt: '2026-11-01 00:00:00', migratedTo: null }, // 软删：不入下拉
    { id: 34, status: 'done', doneAt: '2026-11-25 09:00:00', deletedAt: '', migratedTo: null },
  ],
};
const TOPIC_NXSK = {
  key: 't_sk',
  name: 'nx-sk',
  cwd: 'D:\\dev\\nx-sk',
  repo: { key: 'github.com/on/nx-sk', boards: [{ id: 'b_nx', name: 'nx' }] },
  tasks: [],
};
const TOPIC_SOLO = {
  key: 't_solo',
  name: 'solo',
  cwd: 'D:\\dev\\solo',
  repo: { key: 'github.com/on/solo', boards: [] },
  tasks: [],
};
const TOPIC_FREE = {
  key: 't_free',
  name: 'free',
  cwd: 'D:\\dev\\free',
  repo: { key: 'github.com/on/free', boards: [] },
  tasks: [{ id: 40, status: 'pending', deletedAt: '', migratedTo: null }],
};
const ROWS = [TOPIC_NXKV, TOPIC_NXSK, TOPIC_SOLO, TOPIC_FREE];
const BOARDS = [{ id: 'b_nx', key: 'group/nx', name: 'nx', repos: [{ key: 'github.com/on/nx-kv' }, { key: 'github.com/on/nx-sk' }] }];
const NS_LIST = [{ id: 'ns_nx', name: 'nx', items: ['board:b_nx', 'github.com/on/solo'] }];
const PREFS = { namespaces: NS_LIST };
const REPO_DATA = { boards: BOARDS };

test('vscTrailOf dir：三段 = ns / 组 / #任务，最后一段加重由组件管（模型只给 label）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  assert.ok(t);
  assert.deepEqual(
    t.segments.map((s) => s.label),
    ['nx', 'nx', '#30']
  );
  assert.equal(t.cwd, 'D:\\dev\\nx-kv');
  assert.equal(t.taskId, '30');
  assert.equal(t.isGroup, false);
});

test('vscTrailOf：目录页（无 ?task）只有两段、没有任务号', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv' }, ROWS, REPO_DATA, PREFS);
  assert.ok(t);
  assert.equal(t.segments.length, 2);
  assert.equal(t.taskId, '');
});

test('ns 段同级 = 其余命名空间（不含当前），带 nsId', () => {
  const prefs = { namespaces: [...NS_LIST, { id: 'ns_b', name: 'b', items: [] }] };
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, prefs);
  assert.ok(t);
  const nsSeg = t.segments[0];
  assert.deepEqual(nsSeg.siblings, [{ label: 'b', hash: '', nsId: 'ns_b', iconName: 'flow' }]);
});

test('组段同级 = 同命名空间的其余目录（board 成员展开 + 直挂仓库，去重，排除当前）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  const owner = t.segments[1];
  assert.deepEqual(
    owner.siblings.map((s) => s.hash),
    ['#/dir/t_sk', '#/dir/t_solo']
  );
});

test('未分组队列：段 1 显示「未分组」，同级 = ns 之外的其余队列（不含自己）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_free', task: '40' }, ROWS, REPO_DATA, PREFS);
  assert.ok(t);
  assert.equal(t.segments[0].label, '未分组');
  assert.equal(t.segments[1].label, 'free');
  // 唯一未分组队列就是自己 → 同级为空（按钮禁用，由组件处理）
  assert.deepEqual(t.segments[1].siblings, []);
});

test('任务段同级 = 同队列其余任务：软删过滤、状态序（pending→plan→claimed→done 新在前）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  const taskSeg = t.segments[2];
  assert.deepEqual(
    taskSeg.siblings.map((s) => s.label),
    ['#32（草稿）', '#31（已领取）', '#34（已完成）', '#28（已完成）']
  );
  assert.ok(taskSeg.siblings.every((s) => s.hash.startsWith('#/dir/t_kv?task=')));
});

test('组锚定路由：board 用 findGroupTask 解析的看板，任务同级落 #/group/<id>?task=', () => {
  // 组任务的寻址与组页同源：board.repos 成员 key 对上队列 + boardMark 指向本组
  const rows = [{
    ...TOPIC_NXKV,
    tasks: TOPIC_NXKV.tasks.map((t) => (t.id === 30 ? { ...t, boardMark: 'b_nx' } : t)),
  }];
  const t = vscTrailOf({ view: 'group', key: 'b_nx', task: '30' }, rows, REPO_DATA, PREFS);
  assert.ok(t);
  assert.equal(t.isGroup, true);
  assert.equal(t.boardId, 'b_nx');
  const taskSeg = t.segments[2];
  assert.ok(taskSeg.siblings.every((s) => s.hash.startsWith('#/group/b_nx?task=')));
  assert.equal(t.segments[1].label, 'nx');
});

test('nsDirsOf：board 成员展开 + 直挂仓库，按 items 序去重', () => {
  const dirs = nsDirsOf(NS_LIST[0], ROWS, BOARDS);
  assert.deepEqual(
    dirs.map((d) => d.key),
    ['t_kv', 't_sk', 't_solo']
  );
});

test('nsFirstTargetOf：首个成员是看板成员 → 组页；直挂仓库（无看板）→ 目录页；空 → 空', () => {
  assert.equal(nsFirstTargetOf(NS_LIST[0], ROWS, BOARDS), '#/group/b_nx');
  // solo 直挂在 ns 里但没有任何看板归属 → 落它自己的目录页
  assert.equal(
    nsFirstTargetOf({ items: ['github.com/on/solo'] }, ROWS, BOARDS),
    '#/dir/t_solo'
  );
  assert.equal(nsFirstTargetOf({ items: [] }, ROWS, BOARDS), '');
});

test('没有队列可锚定（key 不存在）→ null，页面退回旧提示', () => {
  assert.equal(vscTrailOf({ view: 'dir', key: 'nope', task: '1' }, ROWS, REPO_DATA, PREFS), null);
  assert.equal(vscTrailOf({ view: 'repos' }, ROWS, REPO_DATA, PREFS), null);
});

test('copyPayloadOf：raw =「cwd #id」；prompt = CLI 指令加引导', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  assert.equal(copyPayloadOf(t, 'raw'), 'D:\\dev\\nx-kv #30');
  const prompt = copyPayloadOf(t, 'prompt');
  assert.match(prompt, /localtask show --id 30 --cwd "D:\\dev\\nx-kv" --json/);
  assert.match(prompt, /localtask get --cwd "D:\\dev\\nx-kv" --json/);
});

test('#261 任务段下拉条目带 taskId；taskCopyPayload 按任意任务生成载荷', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  const sib = t.segments[2].siblings.find((s) => s.taskId === '31');
  assert.ok(sib, 'claimed 任务条目应带 taskId');
  assert.equal(taskCopyPayload('D:\\dev\\nx-kv', 'nx-kv', '31', 'raw'), 'D:\\dev\\nx-kv #31');
  assert.match(taskCopyPayload('D:\\dev\\nx-kv', 'nx-kv', '31', 'prompt'), /show --id 31/);
  assert.equal(taskCopyPayload('D:\\dev\\nx-kv', 'nx-kv', '', 'prompt'), 'D:\\dev\\nx-kv');
});

test('#294 目录项展开：同级目录带 children（该目录的任务，状态序、软删过滤），空目录不带', () => {
  // 给兄弟目录 nx-sk 造两条任务（一条软删），并给当前队列 nx-kv 留一条已删的
  const rows = [
    {
      ...TOPIC_NXKV,
      tasks: [
        ...TOPIC_NXKV.tasks,
        { id: 41, status: 'pending', deletedAt: '2026-11-20 00:00:00', migratedTo: null },
      ],
    },
    {
      ...TOPIC_NXSK,
      tasks: [
        { id: 12, status: 'done', doneAt: '2026-11-20 08:00:00', deletedAt: '', migratedTo: null },
        { id: 11, status: 'pending', deletedAt: '', migratedTo: null },
        { id: 13, status: 'pending', deletedAt: '2026-11-21 00:00:00', migratedTo: null },
      ],
    },
    TOPIC_SOLO,
    TOPIC_FREE,
  ];
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, rows, REPO_DATA, PREFS);
  const owner = t.segments[1];
  const sk = owner.siblings.find((s) => s.label === 'nx-sk');
  assert.ok(sk, '兄弟目录应在同级清单里');
  assert.equal(sk.hash, '#/dir/t_sk', '点目录项本身仍然跳目录页');
  assert.deepEqual(
    sk.children.map((c) => c.label),
    ['#11', '#12（已完成）'],
    '该目录的任务：pending 在前、软删过滤'
  );
  assert.equal(sk.children[0].hash, '#/dir/t_sk?task=11', '第二列落在该目录的任务页');
  assert.equal(sk.children[0].topicKey, 't_sk', '子项要知道自己属于哪条队列（预览开关按它判）');
  assert.equal(sk.children[0].cwd, 'D:\\dev\\nx-sk', '跨目录复制要带它自己的 cwd');
  // 没有任务的目录不给 children（不出第二列）
  const solo = owner.siblings.find((s) => s.label === 'solo');
  assert.equal(solo.children, undefined);
});

test('#294 任务段不把软删任务列进来（children 与任务段同一份过滤口径）', () => {
  const rows = [
    {
      ...TOPIC_NXKV,
      tasks: [
        ...TOPIC_NXKV.tasks,
        { id: 41, status: 'pending', deletedAt: '2026-11-20 00:00:00', migratedTo: null },
        { id: 42, status: 'done', migratedTo: 't_other', deletedAt: '' },
      ],
    },
    TOPIC_NXSK,
    TOPIC_SOLO,
    TOPIC_FREE,
  ];
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, rows, REPO_DATA, PREFS);
  const ids = t.segments[2].siblings.map((s) => s.taskId);
  assert.equal(ids.includes('41'), false, '软删不入下拉');
  assert.equal(ids.includes('42'), false, '已迁出不入下拉');
});

test('#294 路径钮复制载荷：路径 + 任务号；没任务号时只有路径', () => {
  const withTask = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  assert.equal(pathCopyPayload(withTask), 'D:\\dev\\nx-kv #30');
  const noTask = vscTrailOf({ view: 'dir', key: 't_kv' }, ROWS, REPO_DATA, PREFS);
  assert.equal(pathCopyPayload(noTask), 'D:\\dev\\nx-kv');
  assert.equal(pathCopyPayload(null), '');
});

// ── #297 任务预览 Hover Card 的数据口径（纯函数，卡片只吃这份结果）──

test('#297 taskPreviewOf：拆首个标题当 title、正文去 markdown 标记留换行', () => {
  const t = {
    id: 297,
    status: 'claimed',
    round: 2,
    createdAt: '2026-11-29 15:20:02',
    text: [
      '# 面包屑优化',
      '',
      '正文 **加粗** 与 [链接](https://x) 和 ![截图](abc)',
      '',
      '> 引用行',
      '',
      '- 要点一',
    ].join('\n'),
  };
  const p = taskPreviewOf(t);
  assert.equal(p.id, '297');
  assert.equal(p.title, '面包屑优化');
  assert.equal(p.statusLabel, '进行中');
  assert.equal(p.round, 2);
  assert.equal(p.images, 1);
  // 标题只出现在 title，摘要里不能再有 H1 的 `#`
  assert.match(p.excerpt, /正文 加粗 与 链接 和 \[图:截图\]/);
  assert.match(p.excerpt, /引用行/);
  assert.match(p.excerpt, /要点一/);
  assert.equal(p.excerpt.includes('#'), false, '摘要不留标题符号');
  assert.equal(p.excerpt.includes('**'), false, '摘要不留强调标记');
});

test('#297 taskPreviewOf：没有标题行 → 首个非空行当 title；显式 maxLen 才截断', () => {
  const noHead = taskPreviewOf({ id: 5, status: 'pending', text: '普通首行\n第二行内容' });
  assert.equal(noHead.title, '普通首行');
  assert.match(noHead.excerpt, /第二行内容/);

  const long = taskPreviewOf({ id: 6, status: 'done', doneAt: '2026-11-25 09:00:00', text: '# t\n' + 'x'.repeat(400) }, 100);
  assert.equal(long.excerpt.length, 100, '传了 maxLen 就按硬上限截');
  assert.equal(long.statusLabel, '已完成');
  assert.equal(long.doneAt, '2026-11-25 09:00:00');

  assert.equal(taskPreviewOf(null), null);
  assert.equal(taskPreviewOf({ id: 7, status: 'weird', text: '' }).statusLabel, 'weird', '未知状态回落原值');
});

test('#298 taskPreviewOf：默认给整篇正文（卡片内滚动看全文，不再按字数截）', () => {
  const body = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 行正文`).join('\n\n');
  const p = taskPreviewOf({ id: 298, status: 'claimed', text: '# 长任务\n\n' + body });
  assert.equal(p.title, '长任务');
  assert.ok(p.excerpt.length > 500, '整篇正文都在，远超旧的 400 字上限');
  assert.match(p.excerpt, /第 60 行正文/, '末尾也在（要能滚到最后一行）');
  // 标题只进 title，正文里不该再出现那行标题
  assert.equal(p.excerpt.includes('长任务'), false);
});

test('#297 taskPlainText：图片占位、链接留文字、列表/引用/代码围栏标记去掉', () => {
  const out = taskPlainText('## 小节\n> 引\n- A\n1. B\n```js\ncode\n```\n![n](u) [t](u) `c`');
  assert.match(out, /小节/);
  assert.match(out, /引/);
  assert.match(out, /A\nB/);
  assert.match(out, /code/);
  assert.match(out, /\[图:n\] t c/);
  assert.equal(out.includes('```'), false);
  assert.equal(out.includes('](u)'), false);
});

test('#297 任务段与目录展开的任务项都带 preview；空队列不产出条目', () => {
  const rows = [{
    ...TOPIC_NXKV,
    tasks: [{ id: 50, status: 'pending', createdAt: '2026-11-28 10:00:00', text: '# 标题五十\n\n正文' }],
  }, { ...TOPIC_NXSK, tasks: [] }, TOPIC_SOLO, TOPIC_FREE];
  const sibs = taskSiblingsOf(rows[0], '#/dir/t_kv');
  assert.equal(sibs.length, 1);
  assert.equal(sibs[0].preview.title, '标题五十');
  assert.equal(sibs[0].preview.statusLabel, '待领取');
  assert.deepEqual(taskSiblingsOf(rows[1], '#/dir/t_sk'), []);
});

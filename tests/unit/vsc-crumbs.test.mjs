// #254 · VS Code 式面包屑数据模型：三段解析、同级清单、复制载荷。
// 纯函数直测（不碰 DOM / 网络），夹具即最小 rows/boards/ns。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyPayloadOf, nsDirsOf, nsFirstTargetOf, pathCopyPayload, taskCopyPayload, taskSiblingsOf, vscTrailOf } from '../../src/web/frontend/components/layout/vsc-crumbs-model.js';
import { taskPlainText, taskPreviewOf } from '../../src/web/frontend/components/layout/task-preview.js';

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

test('vscTrailOf dir：三段 = ns / 目录 / #任务（目录路由永远显示目录名）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  assert.ok(t);
  assert.deepEqual(
    t.segments.map((s) => s.label),
    ['nx', 'nx-kv', '#30'],
    '队列属于看板 b_nx，但目录路由的段 2 仍是目录名（组名只在组页出现）'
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

test('#311 队列段同级 = 该 ns 的 topic 行（组也是一条 topic，当前那条不列）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  const owner = t.segments[1];
  // ns items = ['board:b_nx', 'github.com/on/solo'] → 组行 nx + 它的成员队列 nx-sk + 队列 solo
  assert.deepEqual(
    owner.siblings.map((s) => s.label),
    ['nx', 'nx-sk', 'solo']
  );
  assert.deepEqual(
    owner.siblings.map((s) => s.hash),
    ['#/group/b_nx', '#/dir/t_sk', '#/dir/t_solo']
  );
  assert.equal(owner.siblings[0].iconName, 'board', '组行带组图标（与侧栏同一套识别）');
  assert.equal(
    owner.siblings.some((s) => s.label === 'nx-kv'),
    false,
    '当前队列不出现在自己的同级里'
  );
});

test('#311 段 2 的口径：目录路由 = 队列名，组路由 = 组名（组也是一条 topic）', () => {
  const inNs = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  assert.equal(inNs.segments[1].label, 'nx-kv');
  // ns 只挂仓库（没有 board:<b_nx>）时也照样是队列名
  const repoOnly = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, {
    namespaces: [{ id: 'ns_nx', name: 'nx', items: ['github.com/on/nx-kv', 'github.com/on/solo'] }],
  });
  assert.equal(repoOnly.segments[1].label, 'nx-kv');
  // 组锚定任务页：组本身就是那一段（不是任务所在队列的名字）
  const group = vscTrailOf({ view: 'group', key: 'b_nx', task: '30' }, ROWS, REPO_DATA, PREFS);
  assert.equal(group.segments[1].label, 'nx');
});

test('#311 队列行 = 队列本身：点行跳队列页，› 展开自己的任务', () => {
  const rows = [
    { ...TOPIC_NXKV, tasks: [{ id: 60, status: 'pending', deletedAt: '', migratedTo: null }] },
    TOPIC_NXSK,
    TOPIC_SOLO,
    TOPIC_FREE,
  ];
  const prefs = { namespaces: [{ id: 'ns_nx', name: 'nx', items: ['board:b_nx', 'github.com/on/nx-kv', 'github.com/on/solo'] }] };
  const t = vscTrailOf({ view: 'dir', key: 't_solo' }, rows, REPO_DATA, prefs);
  const kv = t.segments[1].siblings.find((s) => s.label === 'nx-kv');
  assert.ok(kv, '队列行应在同级清单里');
  assert.equal(kv.hash, '#/dir/t_kv', '点行跳该队列');
  assert.equal(kv.topicKey, 't_kv', '队列行要知道自己属于哪条队列（预览开关按它判）');
  assert.deepEqual(
    kv.children.map((c) => c.label),
    ['#60'],
    '队列行 › 展开就是它的任务（#294 口径不变）'
  );
});

test('#311 当前那条不列进自己的同级（目录路由排它自己）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv' }, ROWS, REPO_DATA, PREFS);
  const labels = t.segments[1].siblings.map((s) => s.label);
  assert.equal(labels.includes('nx-kv'), false, '当前队列不出现在同级里');
  assert.deepEqual(labels, ['nx', 'nx-sk', 'solo']);
});

test('#311 组路由：当前组不列，别的组 / 队列照列；任务段 = 本组其余任务', () => {
  const rows = [
    {
      ...TOPIC_NXKV,
      tasks: TOPIC_NXKV.tasks.map((t) =>
        t.id === 30 || t.id === 31 ? { ...t, boardMark: 'b_nx' } : t
      ),
    },
    TOPIC_NXSK,
    { ...TOPIC_SOLO, repo: { key: 'github.com/on/solo', boards: [{ id: 'b_other', name: 'other' }] } },
  ];
  const boards = [...BOARDS, { id: 'b_other', key: 'group/other', name: 'other', repos: [{ key: 'github.com/on/solo' }] }];
  const prefs = {
    namespaces: [{ id: 'ns_nx', name: 'nx', items: ['board:b_nx', 'board:b_other', 'github.com/on/nx-kv'] }],
  };
  const t = vscTrailOf({ view: 'group', key: 'b_nx', task: '30' }, rows, { boards }, prefs);
  assert.ok(t);
  assert.deepEqual(
    t.segments[1].siblings.map((s) => s.label),
    ['nx-kv', 'nx-sk', 'other', 'solo'],
    '当前组不出现在同级里，组下面的队列照列（items 序）'
  );
  assert.deepEqual(t.segments[1].siblings.map((s) => s.hash), [
    '#/dir/t_kv',
    '#/dir/t_sk',
    '#/group/b_other',
    '#/dir/t_solo',
  ]);
  assert.deepEqual(t.segments[2].siblings.map((s) => s.label), ['#31（已领取）'], '组路由的任务段 = 本组其余任务');
  assert.equal(
    t.segments[2].siblings[0].topicKey,
    't_kv',
    '组任务带着自己那条队列（复制提示词要能直接跑）'
  );
});

test('#309 多队列仓库：每条队列独立一行（不聚合仓库容器行）', () => {
  const TOPIC_M1 = {
    key: 't_m1',
    name: 'multi',
    cwd: 'D:\\dev\\multi',
    repo: { key: 'github.com/on/multi', name: 'multi-repo' },
    tasks: [{ id: 70, status: 'pending', deletedAt: '', migratedTo: null }],
  };
  const TOPIC_M2 = {
    key: 't_m2',
    name: 'multi-old',
    cwd: 'D:\\dev\\multi',
    repo: { key: 'github.com/on/multi', name: 'multi-repo' },
    tasks: [],
  };
  const rows = [TOPIC_NXKV, TOPIC_M1, TOPIC_M2];
  const repoData = { boards: BOARDS, repos: [{ key: 'github.com/on/multi', name: 'multi-repo' }] };
  const prefs = { namespaces: [{ id: 'ns_nx', name: 'nx', items: ['github.com/on/nx-kv', 'github.com/on/multi'] }] };
  const t = vscTrailOf({ view: 'dir', key: 't_kv' }, rows, repoData, prefs);
  assert.deepEqual(
    t.segments[1].siblings.map((s) => s.label),
    ['multi', 'multi-old'],
    '同一仓库的两条队列各出一行（items 内按队列顺序）'
  );
  const m1 = t.segments[1].siblings[0];
  assert.equal(m1.hash, '#/dir/t_m1');
  assert.deepEqual(m1.children.map((c) => c.label), ['#70'], '队列行再展开是该队列的任务');
});

test('#309 登记了但还没有队列的仓库不出行（不识别 repo：只画 topic/task 层次）', () => {
  const repoData = { boards: BOARDS, repos: [{ key: 'github.com/on/nx-kv' }, { key: 'github.com/on/empty', name: 'empty-dir' }] };
  const prefs = { namespaces: [{ id: 'ns_nx', name: 'nx', items: ['github.com/on/nx-kv', 'github.com/on/empty'] }] };
  const t = vscTrailOf({ view: 'dir', key: 't_kv' }, ROWS, repoData, prefs);
  assert.deepEqual(t.segments[1].siblings.map((s) => s.label), []);
});

test('#311 当前队列不列，同仓库的其它队列照列（按 topic 身份排除，不按仓库）', () => {
  // 两条队列挂同一仓库（旧 key 残留）：route 指向第二条，第一条按自己的 topic 身份照列
  const rows = [
    { ...TOPIC_NXKV, key: 't_kv_old' },
    { ...TOPIC_NXKV, key: 't_kv', tasks: [] },
    TOPIC_SOLO,
  ];
  const prefs = { namespaces: [{ id: 'ns_nx', name: 'nx', items: ['board:b_nx', 'github.com/on/nx-kv', 'github.com/on/solo'] }] };
  const t = vscTrailOf({ view: 'dir', key: 't_kv' }, rows, REPO_DATA, prefs);
  assert.deepEqual(
    t.segments[1].siblings.map((s) => s.label),
    ['nx', 'nx-kv', 'solo'],
    '只排除当前队列这一条，不牵连同仓库的其它队列；组行照常列'
  );
});

test('nsDirsOf：board 成员展开 + 直挂仓库，按 items 序去重', () => {
  const dirs = nsDirsOf(NS_LIST[0], ROWS, BOARDS);
  assert.deepEqual(
    dirs.map((d) => d.key),
    ['t_kv', 't_sk', 't_solo']
  );
});

test('nsFirstTargetOf：items 序第一个能打开的条目（组行 → 组页；仓库 → 目录页；空 → 空）', () => {
  assert.equal(nsFirstTargetOf(NS_LIST[0], ROWS, BOARDS), '#/group/b_nx');
  // 首条目是仓库、但该仓库属于某个看板：仍落它自己的目录页（组不在 ns 里）
  assert.equal(
    nsFirstTargetOf({ items: ['github.com/on/solo'] }, ROWS, BOARDS),
    '#/dir/t_solo'
  );
  // 首条目没有队列（登记仓库还没跑过 CLI）→ 跳过它，落到下一个能开的
  assert.equal(
    nsFirstTargetOf({ items: ['github.com/on/nowhere', 'github.com/on/solo'] }, ROWS, BOARDS),
    '#/dir/t_solo'
  );
  assert.equal(nsFirstTargetOf({ items: [] }, ROWS, BOARDS), '');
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

test('组锚定路由：board 用 findGroupTask 解析的看板，段 2 = 组名，任务同级落 #/group/<id>?task=', () => {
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
  assert.equal(t.segments[1].label, 'nx', '段 2 = 组名（组本身就是一条 topic，#311）');
});

test('#311 组行 = 一条 topic：› 展开本组任务（跨成员队列汇总，锚 #/group/<id>?task=）', () => {
  const rows = [
    { ...TOPIC_NXKV, tasks: TOPIC_NXKV.tasks.map((t) => (t.id === 30 ? { ...t, boardMark: 'b_nx' } : t)) },
    { ...TOPIC_NXSK, tasks: [{ id: 90, status: 'pending', deletedAt: '', migratedTo: null, boardMark: 'b_nx' }] },
    TOPIC_SOLO,
  ];
  const t = vscTrailOf({ view: 'dir', key: 't_solo' }, rows, REPO_DATA, PREFS);
  const g = t.segments[1].siblings.find((s) => s.hash === '#/group/b_nx');
  assert.ok(g, '组行应在同级清单里（ns items 里有 board:b_nx）');
  assert.equal(g.iconName, 'board');
  assert.deepEqual(
    g.children.map((c) => c.label),
    ['#30', '#90'],
    '成员队列里的本组任务汇总到组行下（非本组任务 #31/#32 不算）'
  );
  assert.ok(g.children.every((c) => c.hash.startsWith('#/group/b_nx?task=')), '组任务落组路由');
  assert.equal(g.children[1].cwd, 'D:\\dev\\nx-sk', '跨队列的组任务带各自队列的 cwd');
  assert.equal(g.children[1].topicKey, 't_sk', '组任务带着自己那条队列（预览按它判）');
  assert.equal(g.children[1].note, 'nx-sk', '行尾标队列名（两条 #1 才分得清）');
});

test('nsDirsOf：board 成员展开 + 直挂仓库，按 items 序去重（未分组口径仍靠它）', () => {
  const dirs = nsDirsOf(NS_LIST[0], ROWS, BOARDS);
  assert.deepEqual(
    dirs.map((d) => d.key),
    ['t_kv', 't_sk', 't_solo']
  );
});

test('没有队列可锚定（key 不存在）→ null，页面退回旧提示', () => {
  assert.equal(vscTrailOf({ view: 'dir', key: 'nope', task: '1' }, ROWS, REPO_DATA, PREFS), null);
  assert.equal(vscTrailOf({ view: 'repos' }, ROWS, REPO_DATA, PREFS), null);
});

test('复制钮提示词带状态：队首可领给 get（不带 --json），其余只给 show（不给 get）', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  // #30 是队列里唯一的活 pending（ready 未标 = 无依赖）→ get 会领到它 → 只有 get
  assert.equal(t.claimNextId, '30');
  assert.equal(t.taskStatusLabel, '待领取');
  const prompt = copyPayloadOf(t);
  assert.match(prompt, /任务 #30（待领取） 在队列「nx-kv」/);
  assert.match(prompt, /领取处理：nx-kv localtask get --cwd "D:\\dev\\nx-kv"$/m);
  assert.doesNotMatch(prompt, /--json/);
  assert.doesNotMatch(prompt, /localtask show/);
  // #31 已领取，不是 get 会领到的那条 → 只 show，不给 get
  const t31 = vscTrailOf({ view: 'dir', key: 't_kv', task: '31' }, ROWS, REPO_DATA, PREFS);
  assert.equal(t31.taskStatusLabel, '进行中');
  const p31 = copyPayloadOf(t31);
  assert.match(p31, /任务 #31（进行中） 在队列「nx-kv」/);
  assert.match(p31, /查看：nx-kv localtask show --id 31 --cwd "D:\\dev\\nx-kv" --json/);
  assert.doesNotMatch(p31, /localtask get/, '非队首给 get 会领到别的任务');
});

test('#302 自检口径：被挡的队首不算可领——claimNextId 跳到第一条 ready 的 pending', () => {
  const topic = {
    key: 't_dep',
    name: 'dep',
    cwd: 'D:\\dev\\dep',
    repo: { key: 'github.com/on/dep', boards: [] },
    tasks: [
      { id: 50, status: 'pending', ready: false, deletedAt: '', migratedTo: null }, // 被 #51 挡住
      { id: 51, status: 'pending', ready: true, deletedAt: '', migratedTo: null },
    ],
  };
  const args = [[topic], { boards: [] }, { namespaces: [] }];
  const t51 = vscTrailOf({ view: 'dir', key: 't_dep', task: '51' }, ...args);
  assert.equal(t51.claimNextId, '51');
  assert.doesNotMatch(copyPayloadOf(t51), /localtask show/);
  // 查看被挡的 #50：不是 get 会领到的那条 → 只 show，不给 get
  const t50 = vscTrailOf({ view: 'dir', key: 't_dep', task: '50' }, ...args);
  assert.match(copyPayloadOf(t50), /show --id 50/);
  assert.doesNotMatch(copyPayloadOf(t50), /localtask get/, '被挡的队首也不给 get');
});

test('下拉任务条目带 taskId；taskCopyPayload 带状态、命令二选一', () => {
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  const sib = t.segments[2].siblings.find((s) => s.taskId === '31');
  assert.ok(sib, 'claimed 任务条目应带 taskId');
  const plain = taskCopyPayload('D:\\dev\\nx-kv', 'nx-kv', '31', false, '进行中');
  assert.match(plain, /任务 #31（进行中）/);
  assert.match(plain, /show --id 31/);
  assert.doesNotMatch(plain, /localtask get/, '非队首只 show');
  const head = taskCopyPayload('D:\\dev\\nx-kv', 'nx-kv', '31', true, '待领取');
  assert.match(head, /任务 #31（待领取）/);
  assert.doesNotMatch(head, /localtask show/);
  assert.match(head, /localtask get --cwd "D:\\dev\\nx-kv"$/m);
  assert.doesNotMatch(head, /--json/);
  assert.equal(taskCopyPayload('D:\\dev\\nx-kv', 'nx-kv', ''), 'D:\\dev\\nx-kv');
});

test('#302 下拉任务行带 claimable（该队列的队首可领任务），其余行不标', () => {
  // 队首可领的那条被当前任务排除后，其余行都不该标 claimable
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, ROWS, REPO_DATA, PREFS);
  for (const s of t.segments[2].siblings) {
    assert.equal(s.claimable, false, `#${s.taskId} 不该标 claimable`);
  }
  // 换个视角：目录行展开出的子层（children）里，队首可领任务标 true
  const rows = [
    {
      ...TOPIC_NXSK,
      tasks: [
        { id: 11, status: 'pending', ready: true, deletedAt: '', migratedTo: null },
        { id: 12, status: 'pending', ready: false, deletedAt: '', migratedTo: null },
        { id: 13, status: 'done', doneAt: '2026-11-20 08:00:00', deletedAt: '', migratedTo: null },
      ],
    },
    TOPIC_NXKV,
    TOPIC_SOLO,
    TOPIC_FREE,
  ];
  const t2 = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, rows, REPO_DATA, PREFS);
  const ownerSeg = t2.segments[1];
  // 队列段顶层 = 队列行（#309）→ 队列行 › 展开任务子层
  const skRow = ownerSeg.siblings.find((s) => s.topicKey === 't_sk');
  assert.ok(skRow && skRow.children, 'nx-sk 队列行应展开出任务子层');
  const c11 = skRow.children.find((s) => s.taskId === '11');
  const c12 = skRow.children.find((s) => s.taskId === '12');
  assert.equal(c11 && c11.claimable, true, '#11 是 nx-sk 的队首可领任务');
  assert.equal(c12 && c12.claimable, false, '#12 被挡，不算可领');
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
  // #309 起同级清单 = ns 的队列清单，所以 nx-sk 要**作为队列行**出现在 ns 里
  const prefs = { namespaces: [{ id: 'ns_nx', name: 'nx', items: ['board:b_nx', 'github.com/on/nx-sk', 'github.com/on/solo'] }] };
  const t = vscTrailOf({ view: 'dir', key: 't_kv', task: '30' }, rows, REPO_DATA, prefs);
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

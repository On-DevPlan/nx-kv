// 侧栏行模型（components/sidebar/model.js）：「显示编排」对**仓库行和看板行**都生效。
//
// 坑（任务 #61 验收反馈实测）：原来隐藏清单只过滤了仓库行，勾掉项目组完全没反应；
// 而设置面板直接写 localStorage，侧栏拿的 React state 不会更新——两个根因一起让
// 「配了显示/不显示但仍然全部显示」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, fmtWaitLeft, fmtDeadlineClock, nsVisible, recentRowKeys, topicOpenKey, allTopicOpenKeys, reposBoardOf, RECENT_KEY, DEFAULT_ACTIVE_DAYS } from '../../src/web/frontend/components/sidebar/model.js';
import { inFlightTasks } from '../../src/web/frontend/modules/board/board-view.js';

const REPOS = [
  { id: 'r1', key: 'github.com/me/ra', name: 'ra', path: 'D:/w/ra' },
  { id: 'r2', key: 'github.com/me/rb', name: 'rb', path: 'D:/w/rb' },
  { id: 'r3', key: 'github.com/me/rc', name: 'rc', path: 'D:/w/rc' },
];
const BOARDS = [{ id: 'b1', key: 'board/grp', name: 'grp', repos: [{ key: 'github.com/me/ra' }] }];

test('不配隐藏：组行 + 每个仓库行都在（仓库平铺，不缩进在组下）', () => {
  const { rows } = buildTree(REPOS, BOARDS, [], {});
  assert.deepEqual(rows.map((r) => r.name), ['grp', 'ra', 'rb', 'rc']);
  const repoRows = rows.filter((r) => r.type === 'repo');
  assert.equal(repoRows.length, 3, '每个仓库都出行（不因为被组链接就消失）');
  assert.equal(repoRows[0].groupId, '', '仓库行平铺：不进任何组的桶');
});

// ─── 两种走向（任务 #85）：徽标按走向分流 ─────────────────────────────
//
// 组任务（正文 frontmatter.board，服务端已在行上标 boardMark）物理上在项目
// 队列里，但走向归组：
//   仓库行徽标 = 纯项目任务的待领取之和（组任务不进项目侧计数）
//   组行徽标   = 成员队列里**指向本组**的组任务待领取（与组页「本组任务」同口径）

const TOPICS = [
  {
    key: 'tk1',
    repo: { id: 'r1' },
    pending: 3, // 服务端队列真相（含组任务）——面板侧按走向重数，不能直接用
    tasks: [
      { id: 1, status: 'pending', deletedAt: '' }, // 项目任务
      { id: 2, status: 'pending', deletedAt: '', boardMark: 'b1' }, // 本组的组任务
      { id: 3, status: 'pending', deletedAt: '', boardMark: 'bX' }, // 别的组的组任务
      { id: 4, status: 'claimed', deletedAt: '' }, // 已领取
    ],
  },
];

test('仓库行徽标：项目走向——组任务不计入（#85）', () => {
  const { rows } = buildTree(REPOS, BOARDS, TOPICS, {});
  const repoRow = rows.find((r) => r.type === 'repo' && r.name === 'ra');
  assert.equal(repoRow.pending, 1, 'b1/bX 两个组任务都不算，只数纯项目任务');
});

test('组行徽标：只数指向本组的组任务，纯项目任务不算（#85）', () => {
  const { rows } = buildTree(REPOS, BOARDS, TOPICS, {});
  assert.equal(rows.find((r) => r.type === 'board').pending, 1, '只数 boardMark=b1 的待领取');
});

test('组行徽标：按组名也能认（手写 frontmatter 用组名）', () => {
  const topics = [
    { key: 'tk1', repo: { id: 'r1' }, pending: 9, tasks: [{ id: 5, status: 'pending', boardMark: 'grp' }] },
  ];
  const { rows } = buildTree(REPOS, BOARDS, topics, {});
  assert.equal(rows.find((r) => r.type === 'board').pending, 1);
});

test('组行徽标：consumed / 软删除的组任务不算', () => {
  const topics = [
    {
      key: 'tk1',
      repo: { id: 'r1' },
      pending: 2,
      tasks: [
        { id: 6, status: 'claimed', boardMark: 'b1' },
        { id: 7, status: 'pending', deletedAt: '2026-11-06 10:00:00', boardMark: 'b1' },
        { id: 8, status: 'pending', boardMark: 'b1' },
      ],
    },
  ];
  const { rows } = buildTree(REPOS, BOARDS, topics, {});
  assert.equal(rows.find((r) => r.type === 'board').pending, 1);
  assert.equal(rows.find((r) => r.type === 'repo' && r.name === 'ra').pending, 0, '队列里全是组任务 → 项目侧徽标归零');
});

// #251：组行可展开子任务（与仓库行同构）——展开列表与行徽标必须同源
test('组行展开子行：tasks 只含本组任务（别的组 / 软删除不进）', () => {
  const { rows } = buildTree(REPOS, BOARDS, TOPICS, {});
  const boardRow = rows.find((r) => r.type === 'board');
  assert.deepEqual(boardRow.tasks.map((t) => t.id), [2], '只留 boardMark=b1 的未删除任务');
  assert.equal(boardRow.tasks.length, boardRow.pending, '列表与徽标同源（1 条待领取）');
});

test('组行展开子行：跨成员队列汇总本组任务', () => {
  const boards = [{
    id: 'b1', key: 'board/grp', name: 'grp',
    repos: [{ key: 'github.com/me/ra' }, { key: 'github.com/me/rb' }],
  }];
  const topics = [
    { key: 'tk1', repo: { id: 'r1' }, tasks: [{ id: 11, status: 'pending', boardMark: 'b1' }] },
    { key: 'tk2', repo: { id: 'r2' }, tasks: [{ id: 12, status: 'pending', boardMark: 'b1' }, { id: 13, status: 'pending' }] },
  ];
  const { rows } = buildTree(REPOS, boards, topics, {});
  const boardRow = rows.find((r) => r.type === 'board');
  assert.deepEqual(boardRow.tasks.map((t) => t.id).sort((a, b) => a - b), [11, 12]);
  assert.equal(boardRow.pending, 2, '另一个成员队列的纯项目任务（13）不算进组');
});

// ─── 等待标记的倒计时（#182）─────────────────────────────────────────
//
// 「wait 持续 get 期间侧栏要显示时间」：行的 waitingDeadlineMs 取该行所有队列里
// **最早**结束的那个等待窗口（它最先需要处理），文本由组件每秒用 fmtWaitLeft 现算。
const NOW = 1_700_000_000_000;

test('仓库行等待截止：取 waitingUntilMs（毫秒精度）', () => {
  const topics = [{ key: 'tk1', repo: { id: 'r1' }, waiting: true, waitingUntilMs: NOW + 272_000 }];
  const row = buildTree(REPOS, BOARDS, topics, {}).rows.find((r) => r.name === 'ra');
  assert.equal(row.waiting, true);
  assert.equal(row.waitingDeadlineMs, NOW + 272_000);
  assert.equal(fmtWaitLeft(row.waitingDeadlineMs, NOW), '剩 4:32');
});

test('多个队列都在等：取最早结束的那个窗口', () => {
  const topics = [
    { key: 'tk1', repo: { id: 'r1' }, waiting: true, waitingUntilMs: NOW + 600_000 },
    { key: 'tk2', repo: { id: 'r1' }, waiting: true, waitingUntilMs: NOW + 60_000 },
    { key: 'tk3', repo: { id: 'r1' }, waiting: false, waitingUntilMs: NOW + 1_000 },
  ];
  const row = buildTree(REPOS, BOARDS, topics, {}).rows.find((r) => r.name === 'ra');
  assert.equal(row.waitingDeadlineMs, NOW + 60_000, '没在等的那条不算');
});

test('老数据没有 waitingUntilMs：回退解析 waitingUntil 字符串', () => {
  const topics = [{ key: 'tk1', repo: { id: 'r1' }, waiting: true, waitingUntil: '2026-11-12 10:31:02' }];
  const row = buildTree(REPOS, BOARDS, topics, {}).rows.find((r) => r.name === 'ra');
  const want = new Date(2026, 10, 12, 10, 31, 2).getTime();
  assert.equal(row.waitingDeadlineMs, want);
  assert.equal(fmtDeadlineClock(row.waitingDeadlineMs), '10:31:02');
});

test('组行的等待截止：看成员主题的窗口（#190 全局池行已删除）', () => {
  const topics = [
    { key: 'tk1', repo: { id: 'r1' }, waiting: true, waitingUntilMs: NOW + 120_000 },
  ];
  const { rows } = buildTree(REPOS, BOARDS, topics, {});
  assert.equal(rows.find((r) => r.type === 'board').waitingDeadlineMs, NOW + 120_000, '组行借成员的窗口');
  assert.equal(rows.find((r) => r.type === 'global'), undefined, '不再有全局行');
});

test('没有人在等：截止时刻为 0，文本为空（不占位）', () => {
  const row = buildTree(REPOS, BOARDS, [{ key: 'tk1', repo: { id: 'r1' } }], {}).rows.find((r) => r.name === 'ra');
  assert.equal(row.waiting, false);
  assert.equal(row.waitingDeadlineMs, 0);
  assert.equal(fmtWaitLeft(0, NOW), '');
});

test('fmtWaitLeft：跨小时带时分秒，过点显示已超时（向上取整，最后一秒不提前归零）', () => {
  assert.equal(fmtWaitLeft(NOW + 3_723_000, NOW), '剩 1:02:03');
  assert.equal(fmtWaitLeft(NOW + 500, NOW), '剩 0:01', '不足 1 秒按 1 秒算');
  assert.equal(fmtWaitLeft(NOW - 1, NOW), '已超时');
});

// #269 运行中视图的任务基底：只留在飞任务（待领取 + 已领取），已领取在前。
test('#269 inFlightTasks：已领取在前、待领取其次，终态/软删/迁出都不进', () => {
  const list = [
    { id: 1, status: 'pending' },
    { id: 2, status: 'claimed' },
    { id: 3, status: 'done' },
    { id: 4, status: 'pending', deletedAt: '2026-12-01 10:00:00' },
    { id: 5, status: 'pending', migratedTo: 'tk2:9' },
    { id: 6, status: 'claimed' },
    { id: 7, status: 'cancelled' },
  ];
  assert.deepEqual(inFlightTasks(list).map((t) => t.id), [6, 2, 1], '在跑的最前（新的在上），待领取保持队列原序');
  assert.deepEqual(inFlightTasks([]), []);
});

// #275 近期活跃：按任务时间戳取近 N 天动过的 topic，再归到仓库/分组行
test('#275 近期活跃：窗口内动过的 topic 出行，软删/过期不算', () => {
  const now = Date.now();
  const recent = now - 2 * 86400000;
  const old = now - 30 * 86400000;
  const topics = [
    { key: 'tk1', repo: { id: 'r1' }, tasks: [{ id: 1, updatedAtMs: recent }] },
    { key: 'tk2', repo: { id: 'r2' }, tasks: [{ id: 2, createdAtMs: old }] },
    { key: 'tk3', repo: { id: 'r3' }, tasks: [{ id: 3, updatedAtMs: recent, deletedAt: '2026-12-01 10:00:00' }] },
  ];
  const { rows } = buildTree(REPOS, BOARDS, topics, { focusNs: RECENT_KEY, activeDays: 7 });
  assert.deepEqual(rows.map((r) => r.name), ['ra'], '只有近 7 天动过（且未软删）的仓库出行');
  const keys = recentRowKeys(topics, buildTree(REPOS, BOARDS, topics, {}).rows, 7);
  assert.deepEqual([...keys], ['github.com/me/ra']);
  const wide = [...recentRowKeys(topics, buildTree(REPOS, BOARDS, topics, {}).rows, 60)].sort();
  assert.deepEqual(wide, ['github.com/me/ra', 'github.com/me/rb'].sort(), '窗口放宽后老任务进；软删任务（rc）始终不进');
});

test('#275 近期活跃：分组归属也认（board 行出行）', () => {
  const now = Date.now();
  const topics = [
    { key: 'tk1', repo: { id: 'r1' }, tasks: [{ id: 1, status: 'pending', boardMark: 'b1', updatedAtMs: now - 1000 }] },
  ];
  const { rows } = buildTree(REPOS, BOARDS, topics, { focusNs: RECENT_KEY });
  assert.deepEqual(rows.map((r) => r.name).sort(), ['grp', 'ra'], '组任务归到组行出行，成员队列所在的仓库也出行（活动确实发生在它的 topic）');
});

test('#275 nsVisible：缺省可见，false 隐藏，删掉键恢复', () => {
  assert.equal(nsVisible({}, RECENT_KEY), true);
  assert.equal(nsVisible({ nsVisible: { [RECENT_KEY]: false } }, RECENT_KEY), false);
  assert.equal(nsVisible({ nsVisible: { [RECENT_KEY]: true } }, RECENT_KEY), true);
  assert.equal(DEFAULT_ACTIVE_DAYS, 7);
});

// #298 近期活跃：行序按任务时间——行内最新那条任务新的在上（与状态 / 名称无关）；
// 同一时刻任务号大的在前；没有可见任务的行沉底并保持原序。
test('#298 近期活跃：主题行按任务时间排，最新那条新的在上', () => {
  const now = Date.now();
  const repos = [
    { id: 'r1', key: 'k/a-old-pending', name: 'a-old-pending', path: 'D:/w/1' },
    { id: 'r2', key: 'k/b-new-done', name: 'b-new-done', path: 'D:/w/2' },
  ];
  const topics = [
    { key: 't1', repo: { id: 'r1' }, tasks: [{ id: 3, status: 'pending', createdAtMs: now - 3 * 86400000 }] },
    { key: 't2', repo: { id: 'r2' }, tasks: [{ id: 4, status: 'done', createdAtMs: now - 3600000, updatedAtMs: now - 3600000 }] },
  ];
  const { rows } = buildTree(repos, [], topics, { focusNs: RECENT_KEY });
  assert.deepEqual(rows.map((r) => r.name), ['b-new-done', 'a-old-pending'], '新的任务在上，不看状态也不看名称');
});

test('#298 近期活跃：同一时刻的任务号大的在前', () => {
  const at = Date.now() - 60000;
  const repos = [
    { id: 'r1', key: 'k/c-one', name: 'c-one', path: 'D:/w/1' },
    { id: 'r2', key: 'k/d-two', name: 'd-two', path: 'D:/w/2' },
  ];
  const topics = [
    { key: 't1', repo: { id: 'r1' }, tasks: [{ id: 5, createdAtMs: at }] },
    { key: 't2', repo: { id: 'r2' }, tasks: [{ id: 8, createdAtMs: at }] },
  ];
  const { rows } = buildTree(repos, [], topics, { focusNs: RECENT_KEY });
  assert.deepEqual(rows.map((r) => r.name), ['d-two', 'c-one']);
});

test('#298 近期活跃：组行按本组任务时间排；只剩组任务的仓库行沉底', () => {
  const now = Date.now();
  const repos = [
    { id: 'r1', key: 'k/aa-group-only', name: 'aa-group-only', path: 'D:/w/1' },
    { id: 'r2', key: 'k/bb-project', name: 'bb-project', path: 'D:/w/2' },
  ];
  const boards = [{ id: 'b1', key: 'board/grp', name: 'grp', repos: [{ key: 'k/aa-group-only' }] }];
  const topics = [
    { key: 't1', repo: { id: 'r1' }, tasks: [{ id: 9, status: 'pending', boardMark: 'b1', updatedAtMs: now - 60000 }] },
    { key: 't2', repo: { id: 'r2' }, tasks: [{ id: 2, status: 'claimed', updatedAtMs: now - 86400000 }] },
  ];
  const { rows } = buildTree(repos, boards, topics, { focusNs: RECENT_KEY });
  assert.deepEqual(rows.map((r) => r.name), ['grp', 'bb-project', 'aa-group-only'], '组行取本组任务的时间；没有可见任务的仓库行沉底');
});

test('#293 topicOpenKey / allTopicOpenKeys：仓库认 topicKey（无队列退 key），分组认 board:<id>，跳过 ns 行', () => {
  const base = { name: 'x', pending: 0, claimed: 0, waiting: false };
  assert.equal(topicOpenKey({ ...base, type: 'repo', key: 'k/a', topicKey: 'tk1' }), 'tk1');
  assert.equal(topicOpenKey({ ...base, type: 'repo', key: 'k/a' }), 'k/a');
  assert.equal(topicOpenKey({ ...base, type: 'board', id: 'b1', key: 'board/b1' }), 'board:b1');
  const rows = [
    { ...base, type: 'ns', key: 'ns1' },
    { ...base, type: 'repo', key: 'k/a', topicKey: 'tk1' },
    { ...base, type: 'board', id: 'b1', key: 'board/b1' },
  ];
  assert.deepEqual(allTopicOpenKeys(rows), ['tk1', 'board:b1']);
});

test('reposBoardOf：只认仓库页地址里的 board 参数', () => {
  assert.equal(reposBoardOf('#/repos?board=b_1'), 'b_1');
  assert.equal(reposBoardOf('#/repos?board=b_1&add=1'), 'b_1');
  assert.equal(reposBoardOf('#/repos'), '');
  assert.equal(reposBoardOf('#/group/b_1'), '');
  assert.equal(reposBoardOf('#/doc?ref=x&board=b_2'), '');
  assert.equal(reposBoardOf(''), '');
});

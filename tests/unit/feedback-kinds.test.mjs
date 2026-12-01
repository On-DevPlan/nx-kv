// 派生边词汇表：锁住「有几种边、各自什么语义、与数据库 CHECK 是否对齐」。
//
// 锁六件事：
//   ① 反馈域**只有** reopen / comment —— `fork`/`move` 属提交域，不得出现在特性表里；
//   ② 两条既有语义不被悄悄改掉：reopen 取代父任务且计轮次、comment 保留父任务且不计轮次；
//   ③ `LINK_KINDS`（现行四值）与**最新一次** task_links 重建脚本的 CHECK **完全相等**
//      —— v24 删掉历史别名 feedback 后，两侧不该再有任何差额；
//   ④ `feedback` 彻底不可识别：不是现行取值、没有标签、写入必被 CHECK 拒；
//   ⑤ `ROUND_LINK_KINDS` 只有 reopen —— 这是 childRoundCount 的唯一判据来源，
//      搬队列（move）与分支（fork）绝不能混进来；
//   ⑥ `localtask.reopen` 的词汇面只有 reopen / comment，未知值一律按 reopen 处理。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  FEEDBACK_KINDS,
  FEEDBACK_TRAITS,
  LINK_KINDS,
  LINK_LABEL,
  ROUND_LINK_KINDS,
  isFeedbackKind,
  isLinkKind,
  linkLabelOf,
  parseFeedbackKind,
  traitsOf,
} from '../../src/shared/feedback/kinds.js';

/** 读最新一次重建 task_links 的迁移脚本（版本号最大且含 CREATE TABLE task_links_new）。 */
function latestTaskLinksCheck() {
  const dir = new URL('../../src/core/db/migrations/', import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => /^v\d+\.sql$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  for (const f of [...files].reverse()) {
    const sql = readFileSync(new URL(f, dir), 'utf8');
    if (!sql.includes('CREATE TABLE task_links_new')) continue;
    const m = sql.match(/CHECK \(type IN \(([^)]+)\)\)/);
    if (!m) continue;
    return { file: f, kinds: [...String(m[1]).matchAll(/'([^']+)'/g)].map((x) => x[1]) };
  }
  assert.fail('迁移目录里找不到重建 task_links 的脚本——表结构被改道了？');
}

test('反馈域只有 reopen / comment，fork 与 move 都不在其中', () => {
  assert.deepEqual([...FEEDBACK_KINDS], ['reopen', 'comment']);
  assert.equal(isFeedbackKind('fork'), false, 'fork 是提交任务的派生边，不是反馈行为');
  assert.equal(isFeedbackKind('move'), false, 'move 是同一轮换队列，不是反馈行为');
  assert.equal(Object.prototype.hasOwnProperty.call(FEEDBACK_TRAITS, 'fork'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(FEEDBACK_TRAITS, 'move'), false);
});

test('LINK_KINDS 与最新的 task_links CHECK 完全相等（双向、无差额）', () => {
  const { file, kinds: dbKinds } = latestTaskLinksCheck();
  for (const k of LINK_KINDS) {
    assert.ok(dbKinds.includes(k), `LINK_KINDS 里的 ${k} 不在 ${file} 的 CHECK 里，写入会被数据库拒绝`);
  }
  for (const k of dbKinds) {
    assert.ok(LINK_KINDS.includes(k), `${file} 的 CHECK 允许 ${k}，但词汇表里没有它——读取方会拿到裸串`);
  }
  assert.deepEqual(
    [...dbKinds].sort(),
    [...LINK_KINDS].sort(),
    `${file} 的 CHECK 与 LINK_KINDS 必须逐值相等（v24 起没有历史别名）`
  );
  // 标签必须覆盖所有链边取值——CLI chain、面板链视图、Markdown 链图共用这一份。
  for (const k of LINK_KINDS) {
    assert.ok(LINK_LABEL[k] && LINK_LABEL[k].trim(), `LINK_LABEL 漏了 ${k}`);
  }
});

test('feedback 已彻底删除：不可识别、无标签、不在任何词表里', () => {
  assert.equal(isLinkKind('feedback'), false, 'feedback 在 v24 并入 reopen，不再是取值');
  assert.equal(isFeedbackKind('feedback'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(LINK_LABEL, 'feedback'), false, '词表里不该再有这一格');
  assert.equal(linkLabelOf('feedback'), 'feedback', '未知值原样返回（迁移后不该再出现，出现即脏数据）');
  assert.deepEqual([...LINK_KINDS].filter((k) => k === 'feedback'), []);
});

test('只有 reopen 计入轮次：move 与 fork 不得混进 childRoundCount 判据', () => {
  assert.deepEqual([...ROUND_LINK_KINDS], ['reopen']);
  assert.equal(ROUND_LINK_KINDS.includes('move'), false, '搬队列不改轮次（round 不变）');
  assert.equal(ROUND_LINK_KINDS.includes('fork'), false, '分支是同一代的另一支');
  assert.equal(ROUND_LINK_KINDS.includes('comment'), false, '评论是并行旁支，父任务照旧是链尖');
});

test('两条既有语义：取代 / 保留', () => {
  assert.equal(FEEDBACK_TRAITS.reopen.parent, 'supersede');
  assert.equal(FEEDBACK_TRAITS.reopen.round, 'increment');
  assert.equal(FEEDBACK_TRAITS.reopen.body, 'envelope');
  assert.equal(FEEDBACK_TRAITS.reopen.countsAsRound, true);

  assert.equal(FEEDBACK_TRAITS.comment.parent, 'keep');
  assert.equal(FEEDBACK_TRAITS.comment.round, 'increment');
  assert.equal(FEEDBACK_TRAITS.comment.body, 'envelope');
  assert.equal(FEEDBACK_TRAITS.comment.countsAsRound, false);
});

test('特性表的组合不出现自相矛盾的项', () => {
  for (const k of FEEDBACK_KINDS) {
    const t = FEEDBACK_TRAITS[k];
    assert.ok(t.label.trim(), `${k} 缺展示名`);
    // 逐字复制的正文里没有引用行，谈「新一轮」就没有载体——两者必须同时成立或同时不成立。
    assert.equal(t.body === 'verbatim', t.round === 'inherit', `${k} 的 body 与 round 口径冲突`);
    // 不计轮次却取代父任务，会让「链尖」判定看不到这次取代。
    if (t.parent === 'supersede') assert.equal(t.countsAsRound, true, `${k} 取代父任务却不计轮次`);
  }
});

test('反馈接口的词汇面：只有 comment 是特例，其余按 reopen 容错', () => {
  assert.equal(parseFeedbackKind('comment'), 'comment');
  assert.equal(parseFeedbackKind('reopen'), 'reopen');
  assert.equal(parseFeedbackKind('fork'), 'reopen', 'fork 不从 reopen 入口进');
  assert.equal(parseFeedbackKind('move'), 'reopen', 'move 不从 reopen 入口进');
  assert.equal(parseFeedbackKind('feedback'), 'reopen', '已删除的别名从入口进来也只是普通反馈');
  assert.equal(parseFeedbackKind(undefined), 'reopen');
  assert.equal(parseFeedbackKind(''), 'reopen');
  assert.equal(parseFeedbackKind('COMMENT'), 'reopen', '大小写不敏感会放行拼错的入参');
});

test('窄化与标签查询：现行 / 脏值两档', () => {
  assert.equal(isLinkKind('move'), true);
  assert.equal(isLinkKind('fork'), true);
  assert.equal(isLinkKind('nope'), false);
  assert.equal(linkLabelOf('move'), '搬队列');
  assert.equal(linkLabelOf('fork'), '分支');
  assert.equal(linkLabelOf('nope'), 'nope', '未知值原样返回，渲染层不该崩');
  assert.equal(linkLabelOf(null), '');
});

test('未知 kind 退回 reopen 的特性，脏数据不炸读取方', () => {
  assert.equal(traitsOf('feedback'), FEEDBACK_TRAITS.reopen);
  assert.equal(traitsOf(null), FEEDBACK_TRAITS.reopen);
  assert.equal(traitsOf('fork'), FEEDBACK_TRAITS.reopen, 'fork 无反馈特性，按未知处理');
  assert.equal(traitsOf('move'), FEEDBACK_TRAITS.reopen, 'move 无反馈特性，按未知处理');
});

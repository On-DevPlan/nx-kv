// 反馈行为的特性表：锁住「反馈域有几个行为、各自什么特性」，以及它与链边词汇的边界。
//
// 锁四件事：
//   ① 反馈域**只有** reopen / comment —— `fork` 是 `localtask add --fork-of` 写出的边，
//      属提交任务一侧，不得出现在特性表里（否则「反馈」会继承 fork 的语义）；
//   ② 两条既有语义不被悄悄改掉：reopen 取代父任务且计轮次、comment 保留父任务且不计轮次；
//   ③ 特性表与 `LINK_KINDS`/`LINK_LABEL` 的覆盖关系：链边词汇比反馈词汇宽一位（fork），
//      外加历史别名 feedback；v14 的 CHECK 取值必须被这两者完整覆盖；
//   ④ `localtask.reopen` 的词汇面只有 reopen / comment，未知值一律按 reopen 处理。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FEEDBACK_KINDS,
  FEEDBACK_TRAITS,
  LINK_KINDS,
  LINK_LABEL,
  isFeedbackKind,
  parseFeedbackKind,
  traitsOf,
} from '../../src/shared/feedback/kinds.js';

test('反馈域只有 reopen / comment，fork 不在其中', () => {
  assert.deepEqual([...FEEDBACK_KINDS], ['reopen', 'comment']);
  assert.equal(isFeedbackKind('fork'), false, 'fork 是提交任务的派生边，不是反馈行为');
  assert.equal(Object.prototype.hasOwnProperty.call(FEEDBACK_TRAITS, 'fork'), false);
});

test('链边词汇：现行取值覆盖 v14 的 CHECK，历史别名 feedback 单独标注', () => {
  const sql = readFileSync(new URL('../../src/core/db/migrations/v14.sql', import.meta.url), 'utf8');
  const m = sql.match(/CHECK \(type IN \(([^)]+)\)\)/);
  assert.ok(m, 'v14.sql 里找不到 task_links.type 的 CHECK——迁移脚本被改写过？');
  const dbKinds = [...String(m[1]).matchAll(/'([^']+)'/g)].map((x) => x[1]);

  for (const k of LINK_KINDS) {
    assert.ok(dbKinds.includes(k), `LINK_KINDS 里的 ${k} 不在 CHECK 里，写入会被数据库拒绝`);
  }
  // feedback 是 reopen 的历史别名（v14 之前两类入口各写一个值），不该再长成第四种行为。
  assert.deepEqual(dbKinds.filter((k) => !LINK_KINDS.includes(k)), ['feedback']);
  // 标签必须覆盖所有链边取值——CLI chain 与面板链视图共用这一份，漏一个就会裸奔出英文 kind。
  for (const k of [...LINK_KINDS, 'feedback']) {
    assert.ok(LINK_LABEL[k] && LINK_LABEL[k].trim(), `LINK_LABEL 漏了 ${k}`);
  }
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
  assert.equal(parseFeedbackKind(undefined), 'reopen');
  assert.equal(parseFeedbackKind(''), 'reopen');
  assert.equal(parseFeedbackKind('COMMENT'), 'reopen', '大小写不敏感会放行拼错的入参');
});

test('未知 kind 退回 reopen 的特性，脏数据不炸读取方', () => {
  assert.equal(traitsOf('feedback'), FEEDBACK_TRAITS.reopen);
  assert.equal(traitsOf(null), FEEDBACK_TRAITS.reopen);
  assert.equal(traitsOf('fork'), FEEDBACK_TRAITS.reopen, 'fork 无反馈特性，按未知处理');
});

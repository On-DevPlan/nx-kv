// 派生类型的特性表：把「几种反馈行为」的差异钉在数据上。
//
// 锁三件事：
//   ① 表覆盖 task_links.type 的全部**现行**取值——新增一种派生时，改表会在这里
//      撞到 v14.sql 的 CHECK（提醒同步一次 12-step 重建，或按 S3 计划去掉 CHECK）；
//   ② 三条既有语义不被悄悄改掉：reopen 取代父任务且计轮次、comment 保留父任务且
//      不计轮次、fork 继承轮次且逐字复制正文；
//   ③ `localtask.reopen` 这条 action 的词汇面只有 reopen / comment（fork 走 add --fork-of），
//      未知值一律按 reopen 处理（保持 2026-11 之前的容错行为）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DERIVATION_KINDS,
  KIND_TRAITS,
  isDerivationKind,
  parseDerivationKind,
  traitsOf,
} from '../../src/shared/feedback/kinds.js';

test('特性表与 task_links 的 CHECK 取值对齐（唯一例外是历史别名 feedback）', () => {
  const sql = readFileSync(new URL('../../src/core/db/migrations/v14.sql', import.meta.url), 'utf8');
  const m = sql.match(/CHECK \(type IN \(([^)]+)\)\)/);
  assert.ok(m, 'v14.sql 里找不到 task_links.type 的 CHECK——迁移脚本被改写过？');
  const dbKinds = [...String(m[1]).matchAll(/'([^']+)'/g)].map((x) => x[1]);

  for (const k of DERIVATION_KINDS) {
    assert.ok(dbKinds.includes(k), `特性表里的 ${k} 不在 CHECK 里，写入会被数据库拒绝`);
  }
  // feedback 是 reopen 的历史别名（v14 之前两类入口各写一个值），不该再长成第四种行为。
  assert.deepEqual(dbKinds.filter((k) => !isDerivationKind(k)), ['feedback']);
});

test('三条既有语义：取代 / 保留 / 继承', () => {
  assert.equal(KIND_TRAITS.reopen.parent, 'supersede');
  assert.equal(KIND_TRAITS.reopen.round, 'increment');
  assert.equal(KIND_TRAITS.reopen.body, 'envelope');
  assert.equal(KIND_TRAITS.reopen.countsAsRound, true);

  assert.equal(KIND_TRAITS.comment.parent, 'keep');
  assert.equal(KIND_TRAITS.comment.round, 'increment');
  assert.equal(KIND_TRAITS.comment.countsAsRound, false);

  assert.equal(KIND_TRAITS.fork.parent, 'keep');
  assert.equal(KIND_TRAITS.fork.round, 'inherit');
  assert.equal(KIND_TRAITS.fork.body, 'verbatim');
  assert.equal(KIND_TRAITS.fork.countsAsRound, false);
});

test('特性表的组合不出现自相矛盾的项', () => {
  for (const k of DERIVATION_KINDS) {
    const t = KIND_TRAITS[k];
    assert.ok(t.label.trim(), `${k} 缺展示名`);
    // 逐字复制的正文里没有引用行，谈「新一轮」就没有载体——两者必须同时成立或同时不成立。
    assert.equal(t.body === 'verbatim', t.round === 'inherit', `${k} 的 body 与 round 口径冲突`);
    // 不计轮次却取代父任务，会让「链尖」判定看不到这次取代。
    if (t.parent === 'supersede') assert.equal(t.countsAsRound, true, `${k} 取代父任务却不计轮次`);
  }
});

test('reopen 接口的词汇面：只有 comment 是特例，其余按 reopen 容错', () => {
  assert.equal(parseDerivationKind('comment'), 'comment');
  assert.equal(parseDerivationKind('reopen'), 'reopen');
  assert.equal(parseDerivationKind('fork'), 'reopen', 'fork 不从 reopen 入口进');
  assert.equal(parseDerivationKind(undefined), 'reopen');
  assert.equal(parseDerivationKind(''), 'reopen');
  assert.equal(parseDerivationKind('COMMENT'), 'reopen', '大小写不敏感会放行拼错的入参');
});

test('未知 kind 退回 reopen 的特性，脏数据不炸读取方', () => {
  assert.equal(traitsOf('feedback'), KIND_TRAITS.reopen);
  assert.equal(traitsOf(null), KIND_TRAITS.reopen);
  assert.equal(traitsOf('fork'), KIND_TRAITS.fork);
});

// 块身份与评论锚（src/shared/blocks/）：纯函数层。
//
// 覆盖四组不变量：
//   1. **同源**：shared 的分段与前端既有分段逐字一致（前端那份还没切过来时的护栏）；
//   2. **hash 规范化**：ZWSP / CRLF / 尾随空格不影响指纹；
//   3. **reconcile**：块 ID 跟内容走——插入 / 重排 / 改一个字都不换 ID，整块重写才换；
//   4. **锚的三级降级**：命中 → 引文重锚 → 漂移，评论永不丢。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockHash,
  liveBodyBlocks,
  makeAnchor,
  reconcileBlocks,
  resolveAnchor,
  splitMdBlocks,
} from '../../src/shared/blocks/index.js';
import { splitMdBlocks as frontSplit } from '../../src/web/frontend/modules/md/md-parse.js';

// ── 1. 同源不变量 ────────────────────────────────────────────────
test('分段：shared 与前端既有实现逐块一致（同一套规则，不同写就漂）', () => {
  const bodies = [
    '',
    '# 标题\n\n第一段\n\n第二段',
    '第一段\n\n​\n\n第三段',
    '---\nboard: x\n---\n\n①目标：正文',
    '$$\n公式\n$$\n\n后文',
    '- 列表一\n- 列表二\n\n> 引用\n\n```\n代码\n```',
    '标题后紧跟正文\n仍在同一块？',
    '尾随空格   \n\n下一段',
  ];
  for (const b of bodies) {
    assert.deepEqual(splitMdBlocks(b), frontSplit(b), '分段不一致：' + JSON.stringify(b));
  }
});

test('liveBodyBlocks：剥掉首个 H1（标题栏管），其余块不动', () => {
  assert.deepEqual(liveBodyBlocks('# 标题\n\nA\n\nB'), ['A', 'B']);
  assert.deepEqual(liveBodyBlocks('A\n\nB'), ['A', 'B']);
});

// ── 2. hash 规范化 ───────────────────────────────────────────────
test('hash：ZWSP / CRLF / 尾随空格不影响指纹（编辑态编码不进内容身份）', () => {
  const a = '第一段 **加粗** 文本';
  assert.equal(blockHash(a), blockHash('​' + a));
  assert.equal(blockHash(a), blockHash(a + '   '));
  assert.equal(blockHash(a), blockHash(a.replace(/\n/g, '\r\n')));
  assert.notEqual(blockHash(a), blockHash(a + '另一段'));
});

// ── 3. reconcile：ID 跟内容走 ─────────────────────────────────────
test('reconcile：首次建索引，块 ID 各不相同且是 16 hex', () => {
  const rows = reconcileBlocks([], ['A 块', 'B 块', 'C 块']);
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map((r) => r.blockId)).size, 3);
  for (const r of rows) assert.match(r.blockId, /^[0-9a-f]{16}$/);
  assert.deepEqual(rows.map((r) => r.seq), [0, 1, 2]);
});

test('reconcile：幂等（同一正文再算一次，ID 与序不变）', () => {
  const blocks = ['A 块', 'B 块', 'C 块'];
  const once = reconcileBlocks([], blocks);
  const twice = reconcileBlocks(once, blocks);
  assert.deepEqual(twice.map((r) => r.blockId), once.map((r) => r.blockId));
  assert.deepEqual(twice.map((r) => r.seq), once.map((r) => r.seq));
});

test('reconcile：中间插入新块，老块 ID 不变、新块拿新 ID', () => {
  const before = reconcileBlocks([], ['A 块', 'B 块', 'C 块']);
  const after = reconcileBlocks(before, ['A 块', 'X 块', 'B 块', 'C 块']);
  const idOf = (rows, text) => rows.find((r) => r.excerpt === text)?.blockId;
  assert.equal(idOf(after, 'A 块'), idOf(before, 'A 块'));
  assert.equal(idOf(after, 'B 块'), idOf(before, 'B 块'));
  assert.equal(idOf(after, 'C 块'), idOf(before, 'C 块'));
  assert.notEqual(idOf(after, 'X 块'), idOf(before, 'A 块'));
});

test('reconcile：块内改一个字，ID 跟过去（相似度携带）', () => {
  const before = reconcileBlocks([], ['第一段内容说明']);
  const after = reconcileBlocks(before, ['第一段内容说眀']);
  assert.equal(after[0].blockId, before[0].blockId, '改一个字不该换块身份');
});

test('reconcile：整块重写 = 另一块，换新 ID', () => {
  const before = reconcileBlocks([], ['第一段内容说明']);
  const after = reconcileBlocks(before, ['完全不同的另一段文字']);
  assert.notEqual(after[0].blockId, before[0].blockId);
});

test('reconcile：块序调换，ID 跟内容走（不跟位置走）', () => {
  const before = reconcileBlocks([], ['A 块', 'B 块']);
  const after = reconcileBlocks(before, ['B 块', 'A 块']);
  assert.equal(after[0].blockId, before[1].blockId, 'B 换到前面，ID 应跟着 B');
  assert.equal(after[1].blockId, before[0].blockId, 'A 换到后面，ID 应跟着 A');
});

test('reconcile：同内容两块按顺序消歧（先出现的沿用旧 ID）', () => {
  const before = reconcileBlocks([], ['X 块', 'Y 块']);
  const after = reconcileBlocks(before, ['X 块', 'X 块']);
  assert.equal(after[0].blockId, before[0].blockId);
  assert.notEqual(after[1].blockId, before[0].blockId, '复制出来的那块是新块');
});

// ── 4. 锚的三级降级 ──────────────────────────────────────────────
test('锚：blockId 命中 → anchored，范围落在引文上', () => {
  const blocks = ['第一段有引文在这里', '第二段'];
  const rows = reconcileBlocks([], blocks);
  const anchor = makeAnchor({ blockId: rows[0].blockId, text: blocks[0], start: 4, end: 8 });
  const r = resolveAnchor(anchor, rows, blocks);
  assert.equal(r.state, 'anchored');
  assert.equal(r.seq, 0);
  assert.equal(r.blockId, rows[0].blockId);
  assert.equal(blocks[0].slice(r.range.start, r.range.end), '引文在这');
});

test('锚：块还在但引文挪了位 → 仍是 anchored，范围自动校准', () => {
  const blocks = ['前文后文引文在这里', '第二段'];
  const rows = reconcileBlocks([], blocks);
  const anchor = makeAnchor({ blockId: rows[0].blockId, text: blocks[0], start: 4, end: 8 });
  const moved = ['前文后文引文在这里'.slice(0, 2) + '引文在这里', '第二段'];
  const r = resolveAnchor(anchor, rows, moved);
  assert.equal(r.state, 'anchored');
  assert.equal(moved[0].slice(r.range.start, r.range.end), '引文在这');
});

test('锚：blockId 失效但引文还在别处 → re-anchored（找回位置）', () => {
  // 锚所在的那块已被整体重写（ID 不在当前索引里），但引文那段还在正文里。
  const blocks = ['引文在这一段里', '第二段'];
  const rows = reconcileBlocks([], blocks);
  const anchor = makeAnchor({ blockId: 'deadbeefdeadbeef', text: blocks[0], start: 0, end: 4 });
  const r = resolveAnchor(anchor, rows, blocks);
  assert.equal(r.state, 're-anchored');
  assert.equal(r.seq, 0);
  assert.equal(r.blockId, rows[0].blockId);
  assert.equal(blocks[0].slice(r.range.start, r.range.end), '引文在这');
});

test('锚：引文也没了 → drifted（灰态，评论仍在）', () => {
  const blocks = ['第一段', '第二段'];
  const rows = reconcileBlocks([], blocks);
  const anchor = makeAnchor({ blockId: 'deadbeefdeadbeef', text: '引文在这', start: 0, end: 3 });
  const r = resolveAnchor(anchor, rows, blocks);
  assert.equal(r.state, 'drifted');
  assert.equal(r.blockId, null);
});

test('锚：makeAnchor 带上引文与上下文（同文多段时靠上下文消歧）', () => {
  const text = '前面的上下文正文内容';
  const anchor = makeAnchor({ blockId: 'abc', text, start: 5, end: 7 });
  assert.equal(anchor.quote.exact, text.slice(5, 7));
  assert.ok(anchor.quote.prefix.length > 0);
  assert.equal(anchor.range.start, 5);
  assert.equal(anchor.range.end, 7);
});

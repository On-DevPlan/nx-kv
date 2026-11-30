// ack 定位轨的抽取口径钉子（任务 #48）：
// 旧版「重做（带反馈）」会把每一轮的 ack 追加进任务正文，正文里因此出现多个
// 「## 上一轮完成总结」段。轨按轮次列节点，位置必须与实时预览的块序号（data-i）
// 对得上——否则点击会跳错块。
//
// 2026-11-30 解耦后：本模块只认 ack。反馈段只当「本轮结束符」，内容不读；
// 父任务引用行（<nxkv.plugin.feedback …/>）不产生节点。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAckNodes,
  ackNodeTitle,
  ACK_NODE_HEADING,
} from '../../src/web/frontend/modules/board/ack-nodes.js';
import { liveBodyBlocks } from '../../src/web/frontend/modules/md/md-parse.js';

/** 旧形态一轮：ack 段 + 反馈段（反馈段只用来验证「到此为止」） */
const round = (ack, feedback) =>
  [ACK_NODE_HEADING, '', ack, '', '## 验收反馈', '', feedback].join('\n');

test('没有 ack 段 → 空数组', () => {
  assert.deepEqual(extractAckNodes('# 标题\n\n正文'), []);
  assert.deepEqual(extractAckNodes(''), []);
  assert.deepEqual(extractAckNodes('   \n\n  '), []);
});

test('单轮：抽出 1 个节点，块序号指向 ack 标题块，反馈段内容不入 ackText', () => {
  const body = `# 任务\n\n## 背景\n\n要做的事\n\n${round('我做完了 A', '再补 B')}`;
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].round, 1);
  assert.equal(nodes[0].ackText, '我做完了 A');

  const blocks = liveBodyBlocks(body);
  assert.equal(String(blocks[nodes[0].blockIndex]).trim(), ACK_NODE_HEADING);
});

test('多轮：轮次按正文出现顺序编号，每轮各自的块序号互不相同', () => {
  const body = [
    '# 任务',
    '',
    '## 背景',
    '',
    '要做的事',
    '',
    round('第一轮总结', '第一轮反馈'),
    '',
    round('第二轮总结', '第二轮反馈'),
    '',
    round('第三轮总结', '第三轮反馈'),
  ].join('\n');
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 3);
  assert.deepEqual(nodes.map((n) => n.round), [1, 2, 3]);
  assert.deepEqual(nodes.map((n) => n.ackText), ['第一轮总结', '第二轮总结', '第三轮总结']);

  // 块序号互不相同，且都真的指向 ack 标题块
  const blocks = liveBodyBlocks(body);
  const idxs = nodes.map((n) => n.blockIndex);
  assert.equal(new Set(idxs).size, 3, '轮次块序号必须互不相同');
  for (const n of nodes) {
    assert.equal(String(blocks[n.blockIndex]).trim(), ACK_NODE_HEADING);
  }
  // 轮次递增 = 块序号递增（正文里后面追加的轮次在更后面）
  assert.ok(idxs[0] < idxs[1] && idxs[1] < idxs[2]);
});

test('块序号与实时预览的 DOM 块序号一致（data-i 口径）', () => {
  const body = [`# T`, '', '## 背景', '', 'x', '', round('ack 一', 'fb 一'), '', round('ack 二', 'fb 二')].join('\n');
  const blocks = liveBodyBlocks(body);
  const nodes = extractAckNodes(body);
  for (const n of nodes) {
    assert.equal(String(blocks[n.blockIndex]).trim(), ACK_NODE_HEADING);
  }
});

test('ack 段没有正文 → 该轮不算节点（避免空节点占位）', () => {
  const body = `# T\n\n${ACK_NODE_HEADING}\n\n## 验收反馈\n\n只有反馈`;
  assert.equal(extractAckNodes(body).length, 0);
});

test('ack 正文是多段 md 时整体收进 ackText，到二级标题/反馈段为止', () => {
  const body = `# T\n\n${ACK_NODE_HEADING}\n\n第一段\n\n第二段\n\n## 验收反馈\n\nfb`;
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].ackText, '第一段\n第二段');
});

test('ack 段里的小标题（###）不算结束，继续积累', () => {
  const body = `# T\n\n${ACK_NODE_HEADING}\n\n概述\n\n### 细节\n\n细的内容\n\n## 验收反馈\n\nfb`;
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 1);
  assert.ok(nodes[0].ackText.includes('### 细节'));
  assert.ok(nodes[0].ackText.includes('细的内容'));
});

test('ackNodeTitle：取首行、剥 markdown 记号、过长截断', () => {
  assert.equal(ackNodeTitle({ round: 2, ackText: '**加粗标题**' }), '第 2 轮 · 加粗标题');
  assert.equal(ackNodeTitle({ round: 1, ackText: '' }), '第 1 轮');
  const long = 'x'.repeat(50);
  const t = ackNodeTitle({ round: 3, ackText: long });
  assert.ok(t.startsWith('第 3 轮 · '));
  assert.ok(t.length < 40, '过长要截断');
});

// ─── 轮次 callout 形态（#144）：`> [!NOTE] 第 N 轮 · 完成总结` ───

const calloutRound = (n, ack, feedback) =>
  [
    `> [!NOTE] 第 ${n} 轮 · 完成总结`,
    ...ack.split('\n').map((l) => `> ${l}`),
    '',
    `> [!WARNING] 第 ${n} 轮 · 验收反馈`,
    ...feedback.split('\n').map((l) => `> ${l}`),
  ].join('\n');

test('callout 单轮：抽出 1 个节点，块序号指向 callout 块，轮次号取标题数字', () => {
  const body = ['# 任务', '', '## 背景', '', '要做的事', '', calloutRound(1, 'callout 总结', 'callout 反馈')].join('\n');
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].round, 1);
  assert.equal(nodes[0].ackText, 'callout 总结');

  const blocks = liveBodyBlocks(body);
  assert.ok(String(blocks[nodes[0].blockIndex]).startsWith('> [!NOTE] 第 1 轮 · 完成总结'));
});

test('callout 多轮：轮次号取标题数字，块序号互不相同且递增', () => {
  const body = ['# T', '', calloutRound(1, '总结一', '反馈一'), '', calloutRound(2, '总结二', '反馈二'), '', calloutRound(3, '总结三', '反馈三')].join('\n');
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 3);
  assert.deepEqual(nodes.map((n) => n.round), [1, 2, 3]);
  assert.deepEqual(nodes.map((n) => n.ackText), ['总结一', '总结二', '总结三']);
  const idxs = nodes.map((n) => n.blockIndex);
  assert.equal(new Set(idxs).size, 3);
  assert.ok(idxs[0] < idxs[1] && idxs[1] < idxs[2]);
});

test('新旧形态混排：历史正文（段名）+ 新追加轮次（callout）都能抽出来', () => {
  const body = [
    '# T',
    '',
    round('旧轮总结', '旧轮反馈'),
    '',
    calloutRound(2, '新轮总结', '新轮反馈'),
  ].join('\n');
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 2);
  assert.deepEqual(nodes.map((n) => n.round), [1, 2]);
  assert.deepEqual(nodes.map((n) => n.ackText), ['旧轮总结', '新轮总结']);
});

test('callout 孤儿反馈块（前面没有完成总结块）不算节点', () => {
  const body = '# T\n\n> [!WARNING] 第 1 轮 · 验收反馈\n> 孤儿反馈';
  assert.deepEqual(extractAckNodes(body), []);
});

// ─── 解耦钉子：ack 不读反馈 ───

test('父任务引用行（反馈信封）不产生 ack 节点', () => {
  const body = [
    '# 本轮任务',
    '',
    '把 B 补上',
    '',
    '<nxkv.plugin.feedback task="12" round="2" kind="reopen"/>',
  ].join('\n');
  assert.deepEqual(extractAckNodes(body), []);
});

test('反馈块内容不会混进 ackText', () => {
  const body = [
    '> [!NOTE] 第 1 轮 · 完成总结',
    '> 总结正文',
    '',
    '> [!WARNING] 第 1 轮 · 验收反馈',
    '> **反馈甲**',
  ].join('\n');
  const nodes = extractAckNodes(body);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].ackText, '总结正文');
  assert.ok(!nodes[0].ackText.includes('反馈甲'));
  assert.deepEqual(Object.keys(nodes[0]).sort(), ['ackText', 'blockIndex', 'round']);
});

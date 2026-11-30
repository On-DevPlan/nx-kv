// 反馈正文信封（src/shared/feedback/envelope.ts）——
// 新口径的唯一定义：本轮在前、历史只留任务号引用、不拷贝正文。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FEEDBACK_REF_TAG,
  composeFeedbackText,
  feedbackRefLine,
  feedbackRefsIn,
  feedbackTitleOf,
  firstLineOf,
  isEnvelopeBody,
  lastFeedbackRef,
  normalizeTaskRef,
  parseFeedbackRef,
  quoteBlock,
  stripFeedbackRefs,
  taskKeyOf,
  taskSeqOf,
} from '../../src/shared/feedback/envelope.js';

test('normalizeTaskRef：只接受裸数字或 key:数字', () => {
  assert.equal(normalizeTaskRef('12'), '12');
  assert.equal(normalizeTaskRef(' 12 '), '12');
  assert.equal(normalizeTaskRef('repo/my-key:12'), 'repo/my-key:12');
  assert.equal(normalizeTaskRef('abc'), '');
  assert.equal(normalizeTaskRef('12abc'), '');
  assert.equal(normalizeTaskRef(null), '');
});

test('taskSeqOf / taskKeyOf：绝对引用拆两半', () => {
  assert.equal(taskSeqOf('repo:12'), 12);
  assert.equal(taskSeqOf('12'), 12);
  assert.equal(taskKeyOf('repo:12'), 'repo');
  assert.equal(taskKeyOf('12'), '');
});

test('feedbackRefLine：自带闭合、属性顺序稳定、无 task 返回空串', () => {
  assert.equal(
    feedbackRefLine({ task: 12, round: 2, kind: 'reopen' }),
    '<nxkv.plugin.feedback task="12" round="2" kind="reopen"/>',
  );
  assert.equal(
    feedbackRefLine({ task: 'repo:9', round: 0, kind: 'comment' }),
    '<nxkv.plugin.feedback task="repo:9" kind="comment"/>',
  );
  assert.equal(feedbackRefLine({ task: '' }), '');
  assert.equal(feedbackRefLine(null), '');
});

test('parseFeedbackRef：宽容引号外空白与省略斜杠，非法返回 null', () => {
  assert.deepEqual(parseFeedbackRef('<nxkv.plugin.feedback task="12" round="3" kind="reopen"/>'), {
    task: '12',
    round: 3,
    kind: 'reopen',
  });
  assert.deepEqual(parseFeedbackRef('< nxkv.plugin.feedback  task="7" >'), {
    task: '7',
    round: 0,
    kind: 'reopen',
  });
  assert.equal(parseFeedbackRef('<nxkv.plugin.feedback round="2"/>'), null);
  assert.equal(parseFeedbackRef('随便一行'), null);
  assert.equal(parseFeedbackRef('<div>'), null);
});

test('feedbackRefsIn / lastFeedbackRef：取行号与最后一条', () => {
  const text = '# t\n\n<nxkv.plugin.feedback task="1" round="1"/>\n\n<nxkv.plugin.feedback task="2" round="2"/>';
  const hits = feedbackRefsIn(text);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].line, 2);
  assert.equal(hits[1].task, '2');
  assert.equal(lastFeedbackRef(text).task, '2');
  assert.equal(lastFeedbackRef('# 无引用'), null);
});

test('stripFeedbackRefs：剥掉引用行并收拢空行', () => {
  const text = '# t\n\n本轮内容\n\n<nxkv.plugin.feedback task="1"/>';
  assert.equal(stripFeedbackRefs(text), '# t\n\n本轮内容');
});

test('quoteBlock：与旧口径完全一致（历史锚定块不改格式）', () => {
  assert.equal(quoteBlock('第一行\n第二行'), '> 锚定：\n> 第一行\n> 第二行');
  assert.equal(quoteBlock('  '), '');
});

test('firstLineOf：剥标题符 / 加粗 / 引用前缀，超长截断', () => {
  assert.equal(firstLineOf('## 标题'), '标题');
  assert.equal(firstLineOf('> 引用行'), '引用行');
  assert.equal(firstLineOf('\n\n**加粗首句**\n后续'), '加粗首句');
  assert.equal(firstLineOf('x'.repeat(60)).length, 49);
});

test('feedbackTitleOf：显式 > 首行 > 兜底', () => {
  assert.equal(feedbackTitleOf('正文首行\n第二行'), '正文首行');
  assert.equal(feedbackTitleOf('正文', '显式标题'), '显式标题');
  assert.equal(feedbackTitleOf('', '', '父标题'), '父标题');
  assert.equal(feedbackTitleOf('', '', ''), '任务');
});

test('composeFeedbackText：标题在首、锚定在前、反馈居中、引用在尾', () => {
  const out = composeFeedbackText({
    feedback: '按钮点不动\n需要加 loading',
    quote: '提交按钮',
    parentTask: 12,
    round: 2,
    kind: 'reopen',
    fallbackTitle: '旧标题',
  });
  assert.equal(
    out,
    [
      '# 按钮点不动',
      '',
      '> 锚定：',
      '> 提交按钮',
      '',
      '按钮点不动',
      '需要加 loading',
      '',
      '<nxkv.plugin.feedback task="12" round="2" kind="reopen"/>',
      '',
    ].join('\n'),
  );
});

test('composeFeedbackText：正文不含任何历史内容（不拷贝父正文）', () => {
  const out = composeFeedbackText({ feedback: '改一下', parentTask: 3, round: 1 });
  assert.ok(!out.includes('上一轮'));
  assert.ok(!out.includes('第 1 轮'));
  assert.ok(out.length < 120);
});

test('composeFeedbackText：只重开不写反馈 → 仍生成可交付正文', () => {
  const out = composeFeedbackText({ parentTask: 5, round: 1, fallbackTitle: '父标题' });
  assert.ok(out.startsWith('# 父标题'));
  assert.ok(out.includes('按上一条任务的正文执行'));
  assert.ok(out.includes('<nxkv.plugin.feedback task="5" round="1"'));
});

test('composeFeedbackText：首轮无父任务不写引用行；全空返回空串', () => {
  const first = composeFeedbackText({ feedback: '做一个登录页' });
  assert.ok(first.startsWith('# 做一个登录页'));
  assert.ok(!first.includes(FEEDBACK_REF_TAG));
  assert.equal(composeFeedbackText({}), '');
  assert.equal(composeFeedbackText({ feedback: '   ' }), '');
});

test('composeFeedbackText：跨队列父任务保留绝对引用', () => {
  const out = composeFeedbackText({ feedback: '继续', parentTask: 'repo-a:7', round: 4 });
  assert.ok(out.includes('task="repo-a:7"'));
  assert.equal(lastFeedbackRef(out).task, 'repo-a:7');
});

test('isEnvelopeBody：新旧形态判定', () => {
  assert.equal(isEnvelopeBody(composeFeedbackText({ feedback: '新', parentTask: 1, round: 1 })), true);
  assert.equal(isEnvelopeBody('# t\n\n> [!WARNING] 第 1 轮 · 验收反馈\n> 旧'), false);
  assert.equal(isEnvelopeBody('## 验收反馈\n\n旧正文'), false);
  assert.equal(isEnvelopeBody('# 单轮任务\n\n正文'), true);
  assert.equal(isEnvelopeBody(''), false);
});

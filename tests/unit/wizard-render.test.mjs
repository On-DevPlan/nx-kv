// 向导的渲染层：回看面板与「可复跑命令」。
//
// 关键性质：生成的命令必须是**能直接粘回终端复跑**的：位置参数在前、flag 在后、
// 带元字符的值加引号。这条命令与实际执行的 token 是同一份，不允许两处各拼一遍。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { buildTokens, quoteArg, renderCommand, renderReview, reviewEntries } from '../../src/runtime/wizard/render.js';
import { describeInput } from '../../src/runtime/zod-bridge.js';
import { parseZodChannel } from '../../src/runtime/cli.js';

const CMD = {
  id: 'demo.add',
  cli: ['demo', 'add'],
  channel: 'zod',
  fields: [
    { name: 'text', kind: 'string', positional: true, required: true },
    { name: 'cwd', kind: 'string', positional: false, required: false },
    { name: 'draft', kind: 'boolean', positional: false, required: false },
    { name: 'status', kind: 'enum', positional: false, required: false, enumValues: ['pending', 'plan'] },
    { name: 'depth', kind: 'number', positional: false, required: false },
  ],
};

// 回读保真要用**生产解析器**：另写一份解析器等于把要验的东西重做一遍。
// 所以这里配一份真 zod 声明，让 parseZodChannel 走完整条路（归一化 + zod 校验）。
const schema = z.object({
  text: z.string(),
  cwd: z.string().optional(),
  draft: z.boolean().optional(),
  status: z.enum(['pending', 'plan']).optional(),
  depth: z.number().optional(),
});
const REAL_CMD = {
  id: 'demo.add',
  cli: ['demo', 'add'],
  channel: 'zod',
  fields: describeInput(schema, ['text']),
  input: schema,
};

test('buildTokens：位置参数在前，flag 在后', () => {
  const tokens = buildTokens(CMD, { text: '我的任务', cwd: 'D:/work', depth: 3 });
  assert.deepEqual(tokens, ['我的任务', '--cwd', 'D:/work', '--depth', '3']);
});

test('buildTokens：布尔 true 是单独一个词，false 走 =false', () => {
  assert.deepEqual(buildTokens(CMD, { text: 'x', draft: true }), ['x', '--draft']);
  assert.deepEqual(buildTokens(CMD, { text: 'x', draft: false }), ['x', '--draft=false']);
});

test('buildTokens：没给的参数不出现在命令里', () => {
  assert.deepEqual(buildTokens(CMD, { text: 'x' }), ['x']);
});

test('buildTokens：可选位置参数缺失且后面有值时拒绝生成（位置不能跳过）', () => {
  const cmd = {
    ...CMD,
    fields: [
      { name: 'a', kind: 'string', positional: true, required: false },
      { name: 'b', kind: 'string', positional: true, required: false },
    ],
  };
  // a 缺、b 有值 → 命令表达不了这个组合，直接报错而不是把 b 塞进 a 的位置
  assert.throws(() => buildTokens(cmd, { b: 'x' }), /位置参数 <a> 缺失/);
  // 两个都缺 → 没问题
  assert.deepEqual(buildTokens(cmd, {}), []);
});

test('quoteArg：带空白或 shell 元字符的值加引号', () => {
  assert.equal(quoteArg('简单'), '简单');
  assert.equal(quoteArg('我的任务'), '我的任务'); // 中文不是元字符
  assert.equal(quoteArg('有 空格'), '"有 空格"');
  assert.equal(quoteArg(''), '""');
  assert.equal(quoteArg('say "hi"'), '"say \\"hi\\""');
  // 这些不加引号会让粘贴过去的命令跑出别的意思
  for (const v of ['a&b', 'a;b', 'a|b', 'a>b', 'a*b', '$HOME', '`id`']) {
    assert.ok(quoteArg(v).startsWith('"'), v);
  }
});

test('renderCommand：能直接粘回终端', () => {
  assert.equal(renderCommand(['demo', 'add'], ['我的任务', '--draft']), 'nx-kv demo add 我的任务 --draft');
  assert.equal(renderCommand(['demo', 'add'], ['有 空格']), 'nx-kv demo add "有 空格"');
});

test('reviewEntries：没给的显式标未设置，并记来源', () => {
  const entries = reviewEntries(CMD.fields, { text: '我的任务', cwd: 'D:/work' }, new Set(['text']));
  const byName = Object.fromEntries(entries.map((e) => [e.name, e]));
  assert.equal(byName.text.source, 'asked');
  assert.equal(byName.text.value, '我的任务');
  assert.equal(byName.cwd.source, 'given');
  assert.equal(byName.draft.source, 'unset');
  assert.equal(byName.draft.value, '(未设置)');
});

test('renderReview：每行一个参数', () => {
  const text = renderReview(reviewEntries(CMD.fields, { text: 'x' }, new Set()));
  assert.match(text, /text\s+x/);
  assert.match(text, /draft\s+\(未设置\)/);
});

/** 用**生产解析器**把 token 解回值——回读保真的判据。 */
function reparse(tokens) {
  return parseZodChannel(REAL_CMD, tokens);
}

test('回读保真：生成的命令解回来就是原值', () => {
  const values = { text: '我的任务', cwd: 'D:/work', depth: 3, draft: true };
  assert.deepEqual(reparse(buildTokens(REAL_CMD, values)), values);
});

test('回读保真：值以 -- 开头不会被当成 flag', () => {
  const values = { text: '--flag 开头', cwd: '--repo' };
  const tokens = buildTokens(REAL_CMD, values);
  assert.deepEqual(reparse(tokens), values);
  // 位置参数用分隔符挡住；flag 值写成 --name=value
  assert.ok(tokens.includes('--'));
  assert.ok(tokens.includes('--cwd=--repo'));
});

test('回读保真：布尔 false 不被读成「没给」', () => {
  const values = { text: 'x', draft: false };
  assert.deepEqual(reparse(buildTokens(REAL_CMD, values)), values);
});

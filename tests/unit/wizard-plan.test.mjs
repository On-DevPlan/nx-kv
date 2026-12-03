// 向导的「计划」层：问什么、缺什么、怎么校验。
//
// 这一层是纯函数——不碰终端、不读 stdin。向导之所以能对 149 条命令通用，
// 全靠它只依赖 action 的入参声明（fields）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeMissing,
  editableFields,
  messageOf,
  optionsOf,
  questionsFor,
  shortHint,
  validateFor,
} from '../../src/runtime/wizard/plan.js';

const FIELDS = [
  { name: 'text', kind: 'string', positional: true, required: true, hint: '任务正文；可多行 markdown' },
  { name: 'cwd', kind: 'string', positional: false, required: false, hint: '工作目录（作为主题）' },
  { name: 'draft', kind: 'boolean', positional: false, required: false, hint: '存草稿' },
  { name: 'status', kind: 'enum', positional: false, required: false, enumValues: ['pending', 'plan'] },
];

test('questionsFor：只问必填且没给的字段', () => {
  const qs = questionsFor(FIELDS, new Set(['text']));
  assert.deepEqual(qs.map((q) => q.field.name), []);
  const qs2 = questionsFor(FIELDS, new Set());
  assert.deepEqual(qs2.map((q) => q.field.name), ['text']);
});

test('questionsFor：给了就不问（命令行给了参数就不重复问）', () => {
  const qs = questionsFor(FIELDS, new Set(['text', 'cwd']));
  assert.deepEqual(qs, []);
});

test('questionsFor：命令点名要问的非必填字段也问（wizard hint）', () => {
  // localtask add 的正文：zod 里 optional（--file 是替代），但一个都不给会报错
  const hint = { ask: ['cwd'], skipIfProvided: ['file'] };
  assert.deepEqual(questionsFor(FIELDS, new Set(['text']), hint).map((q) => q.field.name), ['cwd']);
  // 给了替代路径就不问
  assert.deepEqual(questionsFor(FIELDS, new Set(['text', 'file']), hint).map((q) => q.field.name), []);
  // 自己给了也不问
  assert.deepEqual(questionsFor(FIELDS, new Set(['text', 'cwd']), hint).map((q) => q.field.name), []);
});

test('questionsFor：enum 字段带上候选项', () => {
  const required = FIELDS.map((f) => (f.name === 'status' ? { ...f, required: true } : f));
  const qs = questionsFor(required, new Set());
  const status = qs.find((q) => q.field.name === 'status');
  assert.ok(status);
  assert.deepEqual(status.options, [
    { value: 'pending', label: 'pending' },
    { value: 'plan', label: 'plan' },
  ]);
});

test('optionsOf：非 enum 字段没有候选项', () => {
  assert.equal(optionsOf(FIELDS[0]), undefined);
  assert.equal(optionsOf(FIELDS[1]), undefined);
});

test('shortHint：说明太长时截一句', () => {
  assert.equal(shortHint('任务正文；可多行 markdown'), '任务正文');
  assert.equal(shortHint(undefined), undefined);
  const long = 'x'.repeat(80);
  assert.equal(shortHint(long)?.length, 49);
});

test('messageOf：字段名 + 一句话说明', () => {
  assert.equal(messageOf(FIELDS[0]), 'text — 任务正文');
  assert.equal(messageOf({ name: 'x', kind: 'string', positional: false, required: true }), 'x');
});

test('editableFields：问过的 + 给过的都能改', () => {
  const editable = editableFields(FIELDS, new Set(['cwd']), ['text']);
  assert.deepEqual(editable.map((f) => f.name), ['text', 'cwd']);
});

test('validateFor：空值 / 数字 / 键值对各有各的形状', () => {
  const num = validateFor(FIELDS.find((f) => f.kind === 'number') ?? { name: 'n', kind: 'number' });
  assert.equal(num('12'), undefined);
  assert.ok(num('abc'));
  assert.ok(num(''));

  const kv = validateFor({ name: 'set', kind: 'kv' });
  assert.equal(kv('a=1'), undefined);
  assert.ok(kv('noequals'));

  const str = validateFor(FIELDS[0]);
  assert.ok(str('   '));
});

test('describeMissing：非交互报错时能说清缺哪些', () => {
  const cmd = {
    id: 'demo.add',
    cli: ['demo', 'add'],
    channel: 'zod',
    fields: FIELDS,
  };
  assert.deepEqual(describeMissing(cmd, []), ['text']);
  assert.deepEqual(describeMissing(cmd, ['我的任务']), []);
});

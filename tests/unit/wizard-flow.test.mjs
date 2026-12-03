// 向导的完整流程：问什么、答什么、最后生成哪条命令。
//
// 真实交互需要 TTY，CI 里没有——所以交互层被抽成 Prompts 接口，这里注入假的。
// 被测的是**流程**（问缺的、不问给的、能改、能取消、生成命令），不是终端渲染。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveWithWizard } from '../../src/runtime/wizard/index.js';

const CANCEL = Symbol('cancel');

const CMD = {
  id: 'demo.add',
  cli: ['demo', 'add'],
  channel: 'zod',
  fields: [
    { name: 'text', kind: 'string', positional: true, required: true, hint: '任务正文' },
    { name: 'cwd', kind: 'string', positional: false, required: false, hint: '工作目录' },
    { name: 'draft', kind: 'boolean', positional: false, required: false, hint: '存草稿' },
    { name: 'status', kind: 'enum', positional: false, required: false, enumValues: ['pending', 'plan'] },
  ],
};

/** 假交互：按脚本回话，并把每次提问记进 log 供断言。 */
function makePrompts(script = {}) {
  const log = [];
  const prompts = {
    log,
    text: async (o) => {
      log.push({ kind: 'text', ...o });
      return script.text ? script.text(o, log) : '';
    },
    select: async (o) => {
      log.push({ kind: 'select', ...o });
      return script.select ? script.select(o, log) : o.options[0].value;
    },
    confirm: async (o) => {
      log.push({ kind: 'confirm', ...o });
      return script.confirm ? script.confirm(o, log) : true;
    },
    isCancel: (v) => v === CANCEL,
    intro: (m) => log.push({ kind: 'intro', message: m }),
    outro: (m) => log.push({ kind: 'outro', message: m }),
    note: (m, t) => log.push({ kind: 'note', message: m, title: t }),
  };
  return prompts;
}

test('参数齐备：一次都不问，直接给 token', async () => {
  const prompts = makePrompts();
  const out = await resolveWithWizard(CMD, ['我的任务', '--cwd', 'D:/work'], prompts);
  assert.equal(out.status, 'resolved');
  assert.deepEqual(out.tokens, ['我的任务', '--cwd', 'D:/work']);
  assert.equal(prompts.log.filter((l) => l.kind === 'text').length, 0);
  assert.equal(prompts.log.filter((l) => l.kind === 'note').length, 0);
});

test('缺参数：只问缺的那一个', async () => {
  const prompts = makePrompts({ text: () => '我的任务' });
  const out = await resolveWithWizard(CMD, ['--cwd', 'D:/work'], prompts);
  assert.equal(out.status, 'resolved');
  assert.deepEqual(out.tokens, ['我的任务', '--cwd', 'D:/work']);
  const asked = prompts.log.filter((l) => l.kind === 'text');
  assert.equal(asked.length, 1);
  assert.match(asked[0].message, /^text/);
});

test('enum 字段给候选、布尔字段问是否', async () => {
  const prompts = makePrompts({ select: () => 'plan', confirm: () => true });
  const out = await resolveWithWizard(
    { ...CMD, fields: CMD.fields.map((f) => ({ ...f, required: f.name === 'status' || f.name === 'draft' })) },
    ['正文'],
    prompts,
  );
  assert.equal(out.status, 'resolved');
  const kinds = prompts.log.map((l) => l.kind);
  assert.ok(kinds.includes('select'), 'enum 走候选');
  assert.ok(kinds.includes('confirm'), '布尔走是否');
  assert.deepEqual(out.tokens, ['正文', '--draft', '--status', 'plan']);
});

test('回看后能改一项，改完再确认', async () => {
  let step = 0;
  const prompts = makePrompts({
    text: () => (step === 0 ? '初值' : '改后的值'),
    select: (o) => {
      if (o.message === '下一步？') return step++ === 0 ? 'edit' : 'run';
      return o.options[0].value; // 改哪一项 → 第一项（text）
    },
  });
  const out = await resolveWithWizard(CMD, [], prompts);
  assert.equal(out.status, 'resolved');
  assert.deepEqual(out.tokens, ['改后的值']);
  // 改完要再回看一次
  assert.ok(prompts.log.filter((l) => l.kind === 'note').length >= 2);
});

test('取消：不出 token，也不执行', async () => {
  const prompts = makePrompts({ text: () => CANCEL });
  const out = await resolveWithWizard(CMD, [], prompts);
  assert.equal(out.status, 'cancelled');
  assert.deepEqual(out.tokens, []);
});

test('只看命令：出 token，但不执行', async () => {
  const prompts = makePrompts({
    text: () => '我的任务',
    select: (o) => (o.message === '下一步？' ? 'print' : o.options[0].value),
  });
  const out = await resolveWithWizard(CMD, [], prompts);
  assert.equal(out.status, 'print-only');
  assert.deepEqual(out.tokens, ['我的任务']);
  const outro = prompts.log.filter((l) => l.kind === 'outro').pop();
  assert.match(outro.message, /未执行/);
});

test('生成的命令就是最终执行的那条', async () => {
  const prompts = makePrompts({ text: () => '我的任务' });
  const out = await resolveWithWizard(CMD, [], prompts);
  const outro = prompts.log.filter((l) => l.kind === 'outro').pop();
  assert.match(outro.message, /nx-kv demo add 我的任务/);
  assert.deepEqual(out.tokens, ['我的任务']);
});

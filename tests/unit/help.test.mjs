// help 三层渐进的硬约束：
// L0/L1（顶层 / 模块过滤）每条命令只出一行骨架（短用法 + 一句摘要），不再倾倒全量 flag 说明；
// L2（<命令> --help）分节给全量说明，别名（「同 --xxx」/ 驼峰孪生）合并进本体行；
// `--help` 在顶层、命令组、单命令三个层级都可用。
// 之前顶层 help 是 68k 字符、最长行 1109 字符的大表，这里用行长断言拦住回潮。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NX_KV_HOME = mkdtempSync(join(tmpdir(), 'nxkv-help-'));

const { runCli, ALL_COMMANDS } = await import('../../src/runtime/cli.js');

async function run(argv) {
  const outs = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...m) => outs.push(m.join(' '));
  console.error = (...m) => outs.push(m.join(' '));
  try {
    await runCli(argv);
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
  return outs.join('\n');
}

const maxLine = (s) => Math.max(...s.split('\n').map((l) => l.length));

test('L0 顶层 help：骨架行 + 一句摘要，不再是全量 flag 大表', async () => {
  const out = await run([]);
  assert.match(out, /nx-kv localtask add \[text\] \[选项\]/);
  // 全量 flag 说明只属于 L2，顶层不该出现
  assert.doesNotMatch(out, /--file <从本机文件读任务正文/);
  assert.match(out, /往下走:/);
  assert.ok(maxLine(out) < 200, `顶层最长行 ${maxLine(out)} 字符——骨架表回潮成大表了？`);
});

test('`nx-kv --help` 与裸调用等价（不再是「未知命令」）', async () => {
  const out = await run(['--help']);
  assert.match(out, /nx-kv localtask add \[text\] \[选项\]/);
  assert.doesNotMatch(out, /未知命令/);
});

test('L1 命令组：`nx-kv localtask --help` 列出组内子命令', async () => {
  const out = await run(['localtask', '--help']);
  assert.match(out, /nx-kv localtask done/);
  assert.doesNotMatch(out, /未知命令/);
  // 组过滤生效：别的模块不该出现
  assert.doesNotMatch(out, /nx-kv repo /);
});

test('L1 模块过滤：`nx-kv help localtask` 同样出骨架表', async () => {
  const out = await run(['help', 'localtask']);
  assert.match(out, /nx-kv localtask add \[text\] \[选项\]/);
  assert.ok(maxLine(out) < 200);
});

test('L2 单命令：分节、必填标记、别名合并、不再出现「同 --xxx」行', async () => {
  const out = await run(['localtask', 'done', '--help']);
  assert.match(out, /用法: nx-kv localtask done --id <值> --summary <值>/);
  assert.match(out, /选项:/);
  assert.match(out, /\(必填\)/);
  // done 的 --summary 是必填——骨架用法必须带上（漏了必失败）
  assert.match(out, /--summary <值>/);

  const add = await run(['localtask', 'add', '--help']);
  // 「同 --goal-prompt（驼峰写法）」合并进本体，不再各占一行
  assert.match(add, /--goal-prompt <值>, --goalPrompt/);
  assert.doesNotMatch(add, /同 --goal-prompt/);
  assert.match(add, /位置参数:/);
});

test('L2 默认值：有 zod default 的字段显示「（默认 …）」', async () => {
  const withDefault = ALL_COMMANDS.find((c) =>
    (c.fields || []).some((f) => f.default !== undefined),
  );
  assert.ok(withDefault, '命令表里至少有一条带默认值的字段（没有则此测试前提失效）');
  const path = (Array.isArray(withDefault.cli[0]) ? withDefault.cli[0] : withDefault.cli).join(' ');
  const out = await run([...path.split(' '), '--help']);
  assert.match(out, /（默认 /);
});

test('`help --json` 仍是可解析的命令表（entry 形状不变）', async () => {
  const out = await run(['help', '--json']);
  const rows = JSON.parse(out);
  assert.ok(Array.isArray(rows) && rows.length > 10);
  for (const key of ['id', 'module', 'command', 'usage']) {
    assert.ok(key in rows[0], `entry 缺 ${key}`);
  }
});

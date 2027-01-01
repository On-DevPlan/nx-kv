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

// ---- 没带参数不直接拒绝：给该组 help + 说清缺什么（必填 / 可选）----
// 失败路径会把 process.exitCode 置 1；跑完立刻复位，别把「本测试进程失败」漏给 runner。
async function runStep(argv) {
  const out = await run(argv);
  const code = process.exitCode;
  process.exitCode = 0;
  return { out, code };
}

test('命令组不带子命令 → 该组 help + 缺子命令说明（不再报未知命令）', async () => {
  const { out, code } = await runStep(['localtask']);
  assert.equal(code, 1, '没真正执行命令，退出码仍为 1');
  assert.match(out, /缺少子命令: localtask/);
  assert.match(out, /nx-kv localtask done/);
  assert.match(out, /<参数> 为必填/);
  assert.doesNotMatch(out, /未知命令/);
});

test('命令组不带子命令 + --json → INVALID_INPUT 与子命令清单', async () => {
  const { out, code } = await runStep(['localtask', '--json']);
  assert.equal(code, 1);
  const payload = JSON.parse(out);
  assert.equal(payload.ok, false);
  assert.equal(payload.code, 'INVALID_INPUT');
  assert.match(payload.error, /缺少子命令: localtask/);
  assert.equal(payload.details.topic, 'localtask');
  assert.ok(payload.details.subcommands.some((s) => s.command === 'nx-kv localtask done'));
});

test('缺必填参数：错误点名缺什么，并补打该命令 --help 的必填/可选表', async () => {
  const { out, code } = await runStep(['localtask', 'done']);
  assert.equal(code, 1);
  assert.match(out, /缺少必填参数: --id --summary/);
  assert.match(out, /选项:/);
  assert.match(out, /--summary <值> \(必填\)/);
});

test('缺必填参数 + --json → details.missing 列出缺失项', async () => {
  const { out } = await runStep(['localtask', 'done', '--json']);
  const payload = JSON.parse(out);
  assert.equal(payload.code, 'INVALID_INPUT');
  assert.deepEqual(payload.details.missing, ['--id', '--summary']);
});

test('真未知命令仍报未知命令（不误判成组 help）', async () => {
  const { out, code } = await runStep(['nosuch']);
  assert.equal(code, 1);
  assert.match(out, /未知命令: nosuch/);
  assert.doesNotMatch(out, /缺少子命令/);
});

// ---- 多词帮助主题（`help localtask get` / `localtask help get`）----
// 失败路径的 runStep 已在上文定义（同文件共用，不重复声明）。

test('helpTopicTokens：字符串 / 数组 / 空白同一口径', async () => {
  const { helpTopicTokens } = await import('../../src/runtime/help.js');
  assert.deepEqual(helpTopicTokens('localtask get'), ['localtask', 'get']);
  assert.deepEqual(helpTopicTokens(['localtask', 'get']), ['localtask', 'get']);
  assert.deepEqual(helpTopicTokens('  '), []);
  assert.deepEqual(helpTopicTokens(undefined), []);
});

test('commandByTopicPath：完整命令路径与别名都能点名一条命令', async () => {
  const { commandByTopicPath } = await import('../../src/runtime/help.js');
  assert.equal(commandByTopicPath(ALL_COMMANDS, ['localtask', 'get'])?.id, 'localtask.get');
  // 首段同名但不是完整路径 → 不命中（交给组表分支）
  assert.equal(commandByTopicPath(ALL_COMMANDS, ['localtask']), undefined);
  assert.equal(commandByTopicPath(ALL_COMMANDS, ['localtask', 'nosuch']), undefined);
});

test('CLI: 多词主题 `help localtask get` 与 `localtask get --help` 同一份详情', async () => {
  const a = await run(['help', 'localtask', 'get']);
  const b = await run(['localtask', 'get', '--help']);
  assert.equal(a, b, '三处入口必须走同一份渲染');
  assert.match(a, /^用法: nx-kv localtask get/);
  assert.match(a, /选项:/);
});

test('CLI: `localtask help get` 与 `localtask get --help` 同义；`localtask help` 是组表', async () => {
  const detail = await run(['localtask', 'help', 'get']);
  assert.match(detail, /^用法: nx-kv localtask get/);
  const group = await run(['localtask', 'help']);
  assert.match(group, /本地任务/);
  assert.match(group, /nx-kv localtask done/);
  assert.doesNotMatch(group, /未知命令/);
});

test('CLI: 收位置参数的命令里 help 仍是参数值（不当求助词）', async () => {
  const r = await runStep(['docs', 'get', 'help', '--json']);
  assert.match(r.out, /文档不存在: help/);
  assert.doesNotMatch(r.out, /用法: nx-kv docs get/);
});

test('CLI: 未知多词主题仍报未知帮助主题（不静默当组表）', async () => {
  const r = await runStep(['help', 'localtask', 'nosuch', '--json']);
  assert.match(r.out, /未知帮助主题: localtask nosuch/);
  assert.equal(r.code, 1);
});

// 向导在**命令行层**的硬约束：
// 1. 非交互环境（stdin 不是 TTY）绝不提问——直接报缺哪些参数。
//    nx-kv 的 CLI 主要被 agent 驱动，提问会把 agent 会话挂死。
// 2. `--wizard` 与 `--json` 互斥。
// 3. 只支持业务命令（zod 契约），legacy 内建命令（serve/help/version）拒绝。
//
// 这几条都在执行之前拦，所以测试不会碰到任何库（NX_KV_HOME 仍指向临时目录兜底）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NX_KV_HOME = mkdtempSync(join(tmpdir(), 'nxkv-wizard-cli-'));
// 强制非交互：万一有人在真终端里跑测试，也不能让它去提问。
Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });

const { runCli, runWizard, ALL_COMMANDS } = await import('../../src/runtime/cli.js');

async function run(argv) {
  const errs = [];
  const origErr = console.error;
  const origLog = console.log;
  // --json 时错误走 stdout（结构化错误对象），其余走 stderr——两边都收。
  console.error = (...m) => errs.push(m.join(' '));
  console.log = (...m) => errs.push(m.join(' '));
  try {
    await runCli(argv);
  } finally {
    console.error = origErr;
    console.log = origLog;
  }
  return errs.join('\n');
}

/** 记调用次数的假交互：任何一次调用都说明「向导问了不该问的问题」。 */
function countingPrompts() {
  const calls = [];
  return {
    calls,
    text: async () => {
      calls.push('text');
      return 'x';
    },
    select: async () => {
      calls.push('select');
      return 'run';
    },
    confirm: async () => {
      calls.push('confirm');
      return true;
    },
    isCancel: () => false,
    intro: () => calls.push('intro'),
    outro: () => calls.push('outro'),
    note: () => calls.push('note'),
  };
}

// 找一条有必填参数的业务命令（board.get：必填 id）
const boardGet = ALL_COMMANDS.find((c) => {
  const path = Array.isArray(c.cli?.[0]) ? c.cli[0] : c.cli;
  return path?.[0] === 'board' && path?.[1] === 'get';
});
assert.ok(boardGet, '找得到 board get');

test('非交互：向导不提问，直接报缺哪些参数', async () => {
  const out = await run(['board', 'get', '--wizard']);
  assert.match(out, /stdin 不是 TTY/);
  assert.match(out, /缺失参数: id/);
  assert.equal(process.exitCode, 1);
  process.exitCode = 0;
});

test('非交互：一次都没问（注入假交互断言零调用）', async () => {
  const prompts = countingPrompts();
  await assert.rejects(
    () => runWizard(boardGet, [], { json: false, xml: false }, prompts),
    /stdin 不是 TTY/,
  );
  assert.deepEqual(prompts.calls, [], '非交互环境不允许有任何提问');
});

test('前缀写法 nx-kv wizard <命令> 与 --wizard 等价', async () => {
  const out = await run(['wizard', 'board', 'get']);
  assert.match(out, /stdin 不是 TTY/);
  assert.match(out, /缺失参数: id/);
  process.exitCode = 0;
});

test('--wizard 与 --json 互斥', async () => {
  const out = await run(['board', 'get', '--wizard', '--json']);
  assert.match(out, /互斥/);
  process.exitCode = 0;
});

test('缺目标命令：给用法，不抛栈', async () => {
  const out = await run(['wizard']);
  assert.match(out, /用法: nx-kv <命令> --wizard/);
  process.exitCode = 0;
});

test('legacy 内建命令不支持向导', async () => {
  const out = await run(['serve', '--wizard']);
  assert.match(out, /只支持业务命令/);
  process.exitCode = 0;
});

test('裸 flag 缺值：报「需要提供值」而不是「未知参数」', async () => {
  // --desc 想接值，但下一个 token 是 --x：用户的意思是「--desc 的值是 --x」，
  // 不能报「未知参数 --x」——那是把用户的笔误说成了另一件事。
  const out = await run(['board', 'add', 'myboard', '--desc', '--x']);
  assert.match(out, /参数 --desc 需要提供值/);
  process.exitCode = 0;
});

// —— 失败指路：缺参 + 真终端才提示有向导可用（只提示，不改默认行为）——

async function runAsTty(argv) {
  Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  try {
    return await run(argv);
  } finally {
    Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
  }
}

test('TTY 缺参：原错误照旧，额外指路 --wizard', async () => {
  // localtask add 的 text 在 zod 里是 optional（--file 是替代路径），报错来自模块层；
  // 向导靠 wizard.ask 开口。指路逻辑必须认这个声明，只看 required 会漏掉最常用的命令。
  const out = await runAsTty(['localtask', 'add']);
  assert.match(out, /任务正文为空/);
  assert.match(out, /提示: 缺参数可交互补全 —— nx-kv localtask add --wizard/);
  assert.equal(process.exitCode, 1);
  process.exitCode = 0;
});

test('TTY 缺参 + --json：结构化错误里不掺提示语', async () => {
  const out = await runAsTty(['localtask', 'add', '--json']);
  assert.doesNotMatch(out, /提示: 缺参数/);
  assert.match(out, /"ok": false/);
  process.exitCode = 0;
});

test('非 TTY：不指路（没有终端可交互，指了也是死路）', async () => {
  const out = await run(['localtask', 'add']);
  assert.doesNotMatch(out, /提示: 缺参数/);
  process.exitCode = 0;
});

test('参数齐备但业务失败：不误指向导', async () => {
  // id 给了、失败原因是「不存在」——进去向导也没题可问，不该多嘴。
  const out = await runAsTty(['board', 'get', 'no-such-board']);
  assert.doesNotMatch(out, /提示: 缺参数/);
  process.exitCode = 0;
});

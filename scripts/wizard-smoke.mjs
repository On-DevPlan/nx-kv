#!/usr/bin/env node
// 向导的端到端冒烟：CLI 收到 --wizard → 提问 → 回车确认 → 执行。
//
// 为什么需要它：向导要真终端才有意义，而 CI / agent 环境没有终端，
// 手点一次也留不下可复跑的证据。这个脚本用一个「带 setRawMode 的假 stdin」
// 冒充终端，走完**真实的 CLI 通路**（cli.ts → wizard → clack → 执行）。
//
// 用法：pnpm run test:wizard
//   （= node --import tsx scripts/wizard-smoke.mjs；
//     直接 `node scripts/wizard-smoke.mjs` 跑不了——它 import 的是 TS 源码，
//     Node 自带的类型擦除处理不了 TS 的参数属性写法。）
//
// 副作用：只写系统 temp 下的临时库，不碰用户的 ~/.nx-kv。
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

class FakeTty extends Readable {
  constructor() {
    super();
    this.isTTY = true;
  }
  setRawMode() {}
  _read() {}
}

const home = mkdtempSync(join(tmpdir(), 'nxkv-wizard-smoke-'));
process.env.NX_KV_HOME = home;

const fake = new FakeTty();
Object.defineProperty(process, 'stdin', { value: fake, configurable: true });

// 按**屏幕标记**喂键盘，不按时间：CI 负载高时定时器会早一拍或晚一拍，
// 那种 flaky 冒烟跑久了就没人信了。
let stage = 0;
const origWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  const s = String(chunk);
  if (stage === 0 && s.includes('◆')) {
    stage = 1; // 第一道题出现了 → 打字 + 回车
    setTimeout(() => fake.push('wizard-smoke\r'), 30);
  } else if (stage === 1 && s.includes('下一步')) {
    stage = 2; // 到了确认那一步 → 回车选中「执行」
    setTimeout(() => fake.push('\r'), 30);
  }
  return origWrite(chunk, ...rest);
};

const { runCli } = await import('../src/runtime/cli.ts');

const done = runCli(['board', 'add', '--wizard']);

try {
  await done;
  if (stage < 2) throw new Error(`向导没走到确认那一步（stage=${stage}）——交互流程变了？`);
  console.log('[wizard-smoke] OK：向导问了一句 → 回车确认 → 执行 board add');
} finally {
  // 先关库再删目录：SQLite 连接还开着时删文件在 Windows 上会 EBUSY。
  const { closeDb } = await import('../src/core/db/index.js');
  closeDb();
  try {
    rmSync(home, { recursive: true, force: true });
  } catch {
    /* 临时目录留在系统 temp 里，由系统回收 */
  }
}

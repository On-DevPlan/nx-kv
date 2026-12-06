// 测试前置：把数据目录指到临时 home（必须在 import core 之前执行）。
// prompt-golden 走的是模板存储的真实读取链路，不隔离时会读到本机 ~/.nx-kv 里
// 用户自定义的模板 —— 同一份夹具在不同机器上出不同结果，等于无效基线。
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'nx-kv-prompt-home-'));
const home = join(root, 'home');
mkdirSync(join(home, 'docs'), { recursive: true });
process.env.NX_KV_HOME = home;
process.env.NX_KV_DB = join(home, 'nxkv.db');
process.env.NX_KV_DOCS_DIR = join(home, 'docs');
process.on('exit', () => {
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    /* Windows 偶发句柄未释放 */
  }
});
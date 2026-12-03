// 用**真的** @clack/prompts 跑一遍向导。
//
// 前一个测试文件用假 Prompts 验流程；这个用内存流当键盘，验「适配器传参对不对」
// ——option 名字写错、类型不匹配这类问题，只有真库才抓得到。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { resolveWithWizard } from '../../src/runtime/wizard/index.js';
import { makeClackPrompts } from '../../src/runtime/wizard/prompts.js';

const CMD = {
  id: 'demo.add',
  cli: ['demo', 'add'],
  channel: 'zod',
  fields: [
    { name: 'text', kind: 'string', positional: true, required: true, hint: '任务正文' },
    { name: 'draft', kind: 'boolean', positional: false, required: false, hint: '存草稿' },
  ],
};

/** 起一套内存终端：喂键盘、收屏幕。 */
function fakeTerminal() {
  const input = new PassThrough();
  const output = new PassThrough();
  let screen = '';
  output.on('data', (c) => {
    screen += c.toString();
  });
  return {
    input,
    output,
    screen: () => screen,
    waitFor: (needle) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('等不到输出片段: ' + needle)), 5000);
        const tick = () => {
          if (screen.includes(needle)) {
            clearTimeout(timer);
            resolve();
            return;
          }
          setTimeout(tick, 20);
        };
        tick();
      }),
  };
}

test('真 clack：问出正文、回车确认、生成命令', async () => {
  const term = fakeTerminal();
  const prompts = makeClackPrompts({ input: term.input, output: term.output });

  const done = resolveWithWizard(CMD, [], prompts);

  // 键盘：先等题目出现，再打字 + 回车
  await term.waitFor('text');
  term.input.write('我的任务\r');
  // 回看之后是 select（下一步？），回车选中第一项（执行）
  await term.waitFor('下一步');
  term.input.write('\r');

  const out = await done;
  assert.equal(out.status, 'resolved');
  assert.deepEqual(out.tokens, ['我的任务']);
  assert.match(term.screen(), /nx-kv demo add 我的任务/);
});

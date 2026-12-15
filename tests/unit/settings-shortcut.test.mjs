// Ctrl/⌘+,：打开/聚焦设置浮窗；弹层里按下不响应；连按不叠加；卸载后不再响应。
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installSettingsShortcut } from '../../src/web/frontend/modules/settings-shortcut.js';
import { docComboOf } from '../../src/web/frontend/modules/md/doc-keys.js';
import { setKeyCapture } from '../../src/web/frontend/modules/keymap.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

/** 最小 DOM 替身：模块只用到 window 的监听器与 Element 的 instanceof 判定。 */
class FakeElement {
  constructor(skipped) { this.skipped = skipped; }
  closest(sel) { return this.skipped ? { sel } : null; }
}

let handlers = [];
const realWindow = globalThis.window;
const realElement = globalThis.Element;

beforeEach(() => {
  handlers = [];
  globalThis.Element = FakeElement;
  globalThis.window = {
    addEventListener: (type, fn) => handlers.push({ type, fn }),
    removeEventListener: (type, fn) => { handlers = handlers.filter((h) => !(h.type === type && h.fn === fn)); },
  };
});

afterEach(() => {
  globalThis.window = realWindow;
  globalThis.Element = realElement;
});

const press = (over = {}) => {
  const e = {
    key: ',', ctrlKey: true, metaKey: false, altKey: false, repeat: false, isComposing: false, keyCode: 188,
    target: new FakeElement(false),
    prevented: 0,
    preventDefault() { this.prevented += 1; },
    ...over,
  };
  for (const h of handlers) if (h.type === 'keydown') h.fn(e);
  return e;
};

test('判定：只认 Ctrl/⌘+,，按住连发/输入法/alt 一律不认', () => {
  assert.equal(docComboOf({ key: ',', ctrlKey: true, metaKey: false, altKey: false }), ',');
  assert.equal(docComboOf({ key: ',', ctrlKey: false, metaKey: true, altKey: false }), ',', 'mac 上 ⌘, 同款');
  assert.equal(docComboOf({ key: ',', ctrlKey: true, metaKey: false, altKey: false, repeat: true }), null, '按住不重复触发');
  assert.equal(docComboOf({ key: ',', ctrlKey: true, metaKey: false, altKey: false, isComposing: true }), null, '输入法组合中不触发');
  assert.equal(docComboOf({ key: ',', ctrlKey: true, metaKey: false, altKey: false, keyCode: 229 }), null, '输入法 keyCode 229 不触发');
  assert.equal(docComboOf({ key: ',', ctrlKey: true, metaKey: false, altKey: true }), null, 'Alt+, 不触发');
  assert.equal(docComboOf({ key: ',', ctrlKey: false, metaKey: false, altKey: false }), null, '裸 , 不触发');
});

test('按下 Ctrl+, 打开设置并吞掉浏览器默认行为', () => {
  let opened = 0;
  installSettingsShortcut(() => { opened += 1; });
  const e = press();
  assert.equal(opened, 1);
  assert.equal(e.prevented, 1);
});

test('400ms 内连按只开一次（节流闸门），之后恢复响应', async () => {
  let opened = 0;
  installSettingsShortcut(() => { opened += 1; });
  press();
  press();
  press();
  assert.equal(opened, 1, '连按三次只触发一次');
  await new Promise((r) => setTimeout(r, 450));
  press();
  assert.equal(opened, 2, '闸门放行后再次响应');
});

test('弹层里按下不打开设置，也不吞默认行为', () => {
  let opened = 0;
  installSettingsShortcut(() => { opened += 1; });
  const e = press({ target: new FakeElement(true) });
  assert.equal(opened, 0);
  assert.equal(e.prevented, 0);
});

test('不认的组合键不触发也不吞默认行为', () => {
  let opened = 0;
  installSettingsShortcut(() => { opened += 1; });
  assert.equal(press({ ctrlKey: false, metaKey: false }).prevented, 0, '裸 ,');
  assert.equal(press({ altKey: true }).prevented, 0, 'Alt+,');
  assert.equal(press({ key: 's' }).prevented, 0, 'Ctrl+S 不归这里管');
  assert.equal(opened, 0);
});

test('卸载后不再响应', () => {
  let opened = 0;
  const off = installSettingsShortcut(() => { opened += 1; });
  off();
  press();
  assert.equal(opened, 0);
});

test('可配置键位：换成 Ctrl+K 后只认新键位，旧键位不再触发', () => {
  let opened = 0;
  installSettingsShortcut(() => { opened += 1; }, () => 'Mod+K');
  assert.equal(press({ key: 'k', keyCode: 75 }).prevented, 1);
  assert.equal(opened, 1);
  assert.equal(press().prevented, 0, '旧键位 Ctrl+, 不再被吞');
  assert.equal(opened, 1);
});

test('录键期间全局快捷键让路（捕获新键位不触发动作）', () => {
  let opened = 0;
  installSettingsShortcut(() => { opened += 1; });
  setKeyCapture(true);
  try {
    const e = press();
    assert.equal(opened, 0);
    assert.equal(e.prevented, 0);
  } finally {
    setKeyCapture(false);
  }
});

test('结构钉：全局入口键位走 keymap（默认 Mod+,），吞默认行为，弹层里不响应，卸载时摘监听', () => {
  const src = read('src/web/frontend/modules/settings-shortcut.ts');
  assert.match(src, /activeBinding\('settings\.open'\)/, '默认键位来自 keymap');
  assert.match(src, /matchesBinding\(e, getBinding\(\)\)/, '判定走 keymap 的匹配函数');
  assert.match(src, /e\.preventDefault\(\)/, '浏览器默认行为被拦下');
  assert.match(src, /closest\(SKIP\)/, '弹层里按下不打开设置');
  assert.match(src, /gate\('settings'/, '走节流闸门，连按不叠加');
  assert.match(src, /removeEventListener\('keydown'/, '卸载时摘掉监听');
});

// #379：保存快捷键可改键——新键位触发保存，旧键位不再触发，Shift 变体只吞不存。
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installSaveShortcut, registerSaveScope } from '../../src/web/frontend/modules/save-shortcut.js';
import { setKeyCapture } from '../../src/web/frontend/modules/keymap.js';

class FakeElement {
  closest() { return null; }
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
    key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false,
    repeat: false, isComposing: false, keyCode: 75,
    target: new FakeElement(),
    prevented: 0, stopped: 0,
    preventDefault() { this.prevented += 1; },
    stopPropagation() { this.stopped += 1; },
    ...over,
  };
  for (const h of handlers) if (h.type === 'keydown') h.fn(e);
  return e;
};

test('改键为 Mod+K：Ctrl+K 保存，Ctrl+S 不保存也不吞，Shift 变体只吞不存', () => {
  let saves = 0;
  const offScope = registerSaveScope({
    root: { contains: () => true },
    save: () => { saves += 1; },
  });
  const off = installSaveShortcut(() => 'Mod+K');
  try {
    const hit = press();
    assert.equal(saves, 1, '新键位 Ctrl+K 触发保存');
    assert.equal(hit.prevented, 1);
    assert.equal(hit.stopped, 1);

    const old = press({ key: 's', keyCode: 83 });
    assert.equal(saves, 1, '旧键位 Ctrl+S 不再触发保存');
    assert.equal(old.prevented, 0, '旧键位不吞默认行为');

    const shift = press({ shiftKey: true, key: 'K' });
    assert.equal(saves, 1, '多按 Shift 不保存');
    assert.equal(shift.prevented, 1, 'Shift 变体仍吞掉浏览器默认行为');

    setKeyCapture(true);
    const cap = press();
    setKeyCapture(false);
    assert.equal(saves, 1, '录键期间不触发保存');
    assert.equal(cap.prevented, 0, '录键期间不抢默认行为');
  } finally {
    off();
    offScope();
  }
});

// #379：可配置快捷键的键位解析 / 归一 / 事件匹配（纯函数层）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KEYMAP_COMMANDS,
  activeBinding,
  bindingOfEvent,
  bindingTokens,
  canonicalBinding,
  defaultKeymap,
  matchesBinding,
  parseBinding,
  resolveKeymap,
  setActiveKeymap,
  setKeyCapture,
} from '../../src/web/frontend/modules/keymap.js';

const key = (over = {}) => ({
  key: 's', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false,
  repeat: false, isComposing: false, keyCode: 83,
  ...over,
});

test('默认表覆盖四条命令，Mod+S 等默认键位规范可解析', () => {
  const map = defaultKeymap();
  assert.equal(map['settings.open'], 'Mod+,');
  assert.equal(map['panel.save'], 'Mod+S');
  assert.equal(map['editor.find'], 'Mod+F');
  assert.equal(map['task.openParent'], 'Mod+Shift+O');
  assert.equal(Object.keys(map).length, KEYMAP_COMMANDS.length);
});

test('resolveKeymap：外部数据里的脏值忽略、小写归一、未知命令丢弃', () => {
  const map = resolveKeymap({
    'settings.open': 'mod+k',
    'panel.save': 'not-a-combo',
    'editor.find': 123,
    bogus: 'Mod+X',
  });
  assert.equal(map['settings.open'], 'Mod+K');
  assert.equal(map['panel.save'], 'Mod+S', '非法值回落默认');
  assert.equal(map['editor.find'], 'Mod+F');
  assert.equal('bogus' in map, false);
  assert.deepEqual(resolveKeymap(null), defaultKeymap());
});

test('parseBinding / canonicalBinding：必须有 Mod 与单个主键', () => {
  assert.deepEqual(parseBinding('Mod+Shift+o'), { mod: true, alt: false, shift: true, key: 'o' });
  assert.equal(canonicalBinding('⌘+s'), 'Mod+S');
  assert.equal(canonicalBinding('Ctrl+Alt+K'), 'Mod+Alt+K');
  assert.equal(parseBinding('Shift+S'), null, '没有 Ctrl/⌘ 不成立');
  assert.equal(parseBinding('Mod+Shift'), null, '缺主键不成立');
});

test('bindingOfEvent：Ctrl / ⌘ 同为 Mod；按住连发 / 输入法 / 裸键不入', () => {
  assert.equal(bindingOfEvent(key()), 'Mod+S');
  assert.equal(bindingOfEvent(key({ ctrlKey: false, metaKey: true })), 'Mod+S', '⌘ 等同 Mod');
  assert.equal(bindingOfEvent(key({ key: 'S', shiftKey: true })), 'Mod+Shift+S', 'Shift 参与组合');
  assert.equal(bindingOfEvent(key({ altKey: true })), 'Mod+Alt+S');
  assert.equal(bindingOfEvent(key({ repeat: true })), null);
  assert.equal(bindingOfEvent(key({ isComposing: true })), null);
  assert.equal(bindingOfEvent(key({ keyCode: 229 })), null);
  assert.equal(bindingOfEvent(key({ ctrlKey: false, metaKey: false })), null, '裸键不是快捷键');
  assert.equal(bindingOfEvent(key({ key: 'Shift' })), null, '修饰键单按不算');
});

test('matchesBinding：Mod 等价 Ctrl/⌘，Shift/Alt 必须精确一致', () => {
  assert.equal(matchesBinding(key(), 'Mod+S'), true);
  assert.equal(matchesBinding(key({ ctrlKey: false, metaKey: true }), 'Mod+S'), true);
  assert.equal(matchesBinding(key({ shiftKey: true }), 'Mod+S'), false, '多按了 Shift 不算');
  assert.equal(matchesBinding(key(), 'Mod+Shift+S'), false);
  assert.equal(matchesBinding(key({ altKey: true }), 'Mod+S'), false);
  assert.equal(matchesBinding(key({ key: 'k' }), 'Mod+S'), false);
  assert.equal(matchesBinding(key({ repeat: true }), 'Mod+S'), false, '按住连发不匹配');
  assert.equal(matchesBinding(key(), 'garbage'), false);
});

test('bindingTokens：Mod 展示成 Ctrl/⌘，字母大写', () => {
  assert.deepEqual(bindingTokens('Mod+,'), ['Ctrl/⌘', ',']);
  assert.deepEqual(bindingTokens('Mod+Shift+O'), ['Ctrl/⌘', 'Shift', 'O']);
  assert.deepEqual(bindingTokens('Mod+Alt+K'), ['Ctrl/⌘', 'Alt', 'K']);
});

test('activeBinding：setActiveKeymap 写入后全局处理器现读；录键标记可开关', () => {
  setActiveKeymap({ 'panel.save': 'Mod+K' });
  try {
    assert.equal(activeBinding('panel.save'), 'Mod+K');
    assert.equal(activeBinding('settings.open'), 'Mod+,', '未覆盖项仍用默认');
  } finally {
    setActiveKeymap(undefined);
  }
  assert.equal(activeBinding('panel.save'), 'Mod+S');
  setKeyCapture(true);
  setKeyCapture(false);
});

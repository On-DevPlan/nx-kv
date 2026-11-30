// #300 回归：三处「＋ 新建页」的默认入口口径只能有一份。
//
// 症状：主题首页的新建页正常（走显式配置的默认入口），但任务编辑页的新建页在
// 「默认（创建空白）」下却启用了插件的第一个 action —— 编辑页那份实现还留着
// #286 之前的回落链（首个草稿 / 第一个可见入口）。
//
// 钉住的规则（#286）：**只有本 scope 显式配置才算默认**；未配置 / 配置的入口已被
// 隐藏 → null（= 落空白任务页），任何调用方都不许自己找备胎。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultEntryOf } from '../../src/web/frontend/modules/pretask/default-entry.js';

const draftEntry = (id, extra = {}) => ({
  id,
  pluginId: 'plugin-x',
  label: id,
  kind: 'draft',
  order: 1,
  ...extra,
});

const entryState = (over = {}) => ({
  entries: [draftEntry('plugin-x:first'), draftEntry('plugin-x:second')],
  defaultEntryId: '',
  defaultExplicit: false,
  ...over,
});

test('#300 未显式配置默认入口 → null（不再回落到第一个插件 action）', () => {
  assert.equal(defaultEntryOf(entryState()), null);
});

test('#300 插件自己声明了 default 也不算：只看本 scope 的显式配置', () => {
  const entries = [draftEntry('plugin-x:first', { default: true }), draftEntry('plugin-x:second')];
  assert.equal(defaultEntryOf(entryState({ entries })), null);
});

test('#300 显式配置 → 精确命中那一条', () => {
  const got = defaultEntryOf(
    entryState({ defaultEntryId: 'plugin-x:second', defaultExplicit: true }),
  );
  assert.equal(got && got.id, 'plugin-x:second');
});

test('#300 显式配置的入口已被隐藏 / 下线 → null（视同未配置）', () => {
  assert.equal(
    defaultEntryOf(entryState({ defaultEntryId: 'plugin-x:gone', defaultExplicit: true })),
    null,
  );
});

test('#300 defaultExplicit=true 但 id 为空 → null（不猜第一个）', () => {
  assert.equal(defaultEntryOf(entryState({ defaultExplicit: true })), null);
});

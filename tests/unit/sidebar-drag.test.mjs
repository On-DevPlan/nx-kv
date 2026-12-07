// #314/#317/#321 侧边栏拖拽排序：applyDrop 纯函数验证。
// 聚焦视图的序 = ns.items 数组序（model.ts isNsFocus），故同分区排序必须落在 items 上；
// 无分区平铺首次排序必须能写进 order。保持 #180「拖拽不改归属」语义。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDrop, canDrop } from '../../src/web/frontend/components/sidebar/drag.js';

const repo = (key, name = key) => ({ type: 'repo', key, name });
const ns = (id, items) => ({ id, name: id, items });

// ── 根因 1/2：同分区内重排（写 ns.items，聚焦视图据此渲染）──

test('#321 同分区内 before：被拖项从原位移到目标之前', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two', 'k/three'])] };
  const patch = applyDrop(prefs, repo('k/three'), repo('k/one'), 'before');
  assert.deepEqual(patch.namespaces[0].items, ['k/three', 'k/one', 'k/two']);
});

test('#321 同分区内 after：被拖项从原位移到目标之后', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two', 'k/three'])] };
  const patch = applyDrop(prefs, repo('k/one'), repo('k/three'), 'after');
  assert.deepEqual(patch.namespaces[0].items, ['k/two', 'k/three', 'k/one']);
});

test('#321 同分区内相邻 after（原 bug：摘除前 indexOf 命中自身导致 no-op）', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two', 'k/three'])] };
  // one→two after：应变成 two,one,three；若忘记先摘除会停在 one,two,three
  const patch = applyDrop(prefs, repo('k/one'), repo('k/two'), 'after');
  assert.deepEqual(patch.namespaces[0].items, ['k/two', 'k/one', 'k/three']);
});

test('#321 拖到自己身上：no-op（不产生写盘 patch）', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two'])] };
  assert.deepEqual(applyDrop(prefs, repo('k/one'), repo('k/one'), 'before'), {});
});

test('#321 同分区重排不改归属：其它 ns 原样、被拖项不新增到别处', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two']), ns('ns_b', ['k/three'])] };
  const patch = applyDrop(prefs, repo('k/two'), repo('k/one'), 'before');
  assert.deepEqual(patch.namespaces[0].items, ['k/two', 'k/one']);
  assert.deepEqual(patch.namespaces[1].items, ['k/three'], '另一分区不动');
});

test('#180 拖到别的 ns 成员上：仍是加入（多归属），不从旧 ns 挪走', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two']), ns('ns_b', ['k/three'])] };
  const patch = applyDrop(prefs, repo('k/one'), repo('k/three'), 'before');
  assert.deepEqual(patch.namespaces[0].items, ['k/one', 'k/two'], '旧 ns 仍保留（多归属）');
  assert.deepEqual(patch.namespaces[1].items, ['k/one', 'k/three'], '加入目标 ns');
});

// ── 根因 3：无分区平铺时首次排序（order=[] 全靠自然序）──

test('#321 order=[] 首次排序 before：被拖项写进 order', () => {
  const prefs = { order: [] };
  const patch = applyDrop(prefs, repo('k/one'), repo('k/two'), 'before');
  assert.deepEqual(patch.order, ['k/one'], 'at<0 兜底：被拖项进入 order，而非原样返回');
});

test('#321 order 里有其它项、目标不在其中：被拖项追加到末尾', () => {
  const prefs = { order: ['k/alpha', 'k/beta'] };
  const patch = applyDrop(prefs, repo('k/gamma'), repo('k/target'), 'before');
  assert.deepEqual(patch.order, ['k/alpha', 'k/beta', 'k/gamma']);
});

test('#321 order 目标在场：按 before/after 正常插入（回归原行为）', () => {
  const prefs = { order: ['k/alpha', 'k/beta', 'k/gamma'] };
  assert.deepEqual(applyDrop(prefs, repo('k/gamma'), repo('k/beta'), 'before').order, ['k/alpha', 'k/gamma', 'k/beta']);
  assert.deepEqual(applyDrop(prefs, repo('k/alpha'), repo('k/gamma'), 'after').order, ['k/beta', 'k/gamma', 'k/alpha']);
});

// ── 落点判定未被改动（回归）──

test('canDrop：仓库行之间只接受 before/after，不含 into', () => {
  assert.equal(canDrop(repo('a'), repo('b'), 'before'), true);
  assert.equal(canDrop(repo('a'), repo('b'), 'after'), true);
  assert.equal(canDrop(repo('a'), repo('b'), 'into'), false);
});

test('纯函数不修改入参（prefs 不可变）', () => {
  const prefs = { namespaces: [ns('ns_a', ['k/one', 'k/two'])] };
  const snapshot = JSON.stringify(prefs);
  applyDrop(prefs, repo('k/two'), repo('k/one'), 'before');
  assert.equal(JSON.stringify(prefs), snapshot);
});

// ── #330：平铺排序以「可见行渲染序」为底（order=[] 时首次拖拽也要落在目标位）──

test('#330 给了 visible：order=[] 也能排到目标之后，而不是顶到最前', () => {
  const prefs = { order: [] };
  const visible = ['k/one', 'k/two', 'k/three'];
  assert.deepEqual(applyDrop(prefs, repo('k/one'), repo('k/two'), 'after', visible).order, ['k/two', 'k/one', 'k/three']);
  assert.deepEqual(applyDrop(prefs, repo('k/three'), repo('k/one'), 'before', visible).order, ['k/three', 'k/one', 'k/two']);
});

test('#330 给了 visible：以渲染序为准（prefs.order 里编过的几项不把未编过的行漏掉）', () => {
  const prefs = { order: ['k/three'] };
  const visible = ['k/three', 'k/one', 'k/two'];
  assert.deepEqual(applyDrop(prefs, repo('k/two'), repo('k/three'), 'before', visible).order, ['k/two', 'k/three', 'k/one']);
});

test('#330 没给 visible：退回旧口径（order=[] 首次排序只写被拖项）', () => {
  assert.deepEqual(applyDrop({ order: [] }, repo('k/one'), repo('k/two'), 'after').order, ['k/one']);
});

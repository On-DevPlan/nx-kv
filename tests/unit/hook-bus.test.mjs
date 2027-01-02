// core/hook-bus：字符串键 + provider 竞争 + 超时/fail-open。
import { test } from 'node:test';
import assert from 'node:assert/strict';

const {
  registerHookProvider,
  unregisterHookProvider,
  clearHookProviders,
  listHookProviders,
  invokeHook,
} = await import('../../src/core/hook-bus.js');

test('没有 provider → null', async () => {
  clearHookProviders();
  assert.equal(await invokeHook('prompt-plug-hook', { phase: 'check' }), null);
});

test('按 order 升序；第一个非空结果生效，后面的不再调', async () => {
  clearHookProviders();
  const calls = [];
  registerHookProvider({
    id: 'b',
    order: 20,
    hooks: { h: () => { calls.push('b'); return { from: 'b' }; } },
  });
  registerHookProvider({
    id: 'a',
    order: 10,
    hooks: { h: () => { calls.push('a'); return { from: 'a' }; } },
  });
  const out = await invokeHook('h', {});
  assert.deepEqual(out, { from: 'a' });
  assert.deepEqual(calls, ['a']);
  assert.deepEqual(listHookProviders().map((p) => p.id), ['a', 'b']);
});

test('前面返回 null → 继续下一个', async () => {
  clearHookProviders();
  registerHookProvider({ id: 'a', order: 1, hooks: { h: () => null } });
  registerHookProvider({ id: 'b', order: 2, hooks: { h: () => ({ ok: 1 }) } });
  assert.deepEqual(await invokeHook('h', {}), { ok: 1 });
});

test('抛错 → 记 onError 并跳到下一个（fail-open）', async () => {
  clearHookProviders();
  const errors = [];
  registerHookProvider({ id: 'bad', order: 1, hooks: { h: () => { throw new Error('boom'); } } });
  registerHookProvider({ id: 'good', order: 2, hooks: { h: () => ({ ok: 2 }) } });
  const out = await invokeHook('h', {}, { onError: (id, e) => errors.push(`${id}:${e.message}`) });
  assert.deepEqual(out, { ok: 2 });
  assert.deepEqual(errors, ['bad:boom']);
});

test('超时 → 跳过该 provider 走兜底', async () => {
  clearHookProviders();
  const errors = [];
  registerHookProvider({ id: 'slow', order: 1, hooks: { h: () => new Promise(() => {}) } });
  const out = await invokeHook('h', {}, { timeoutMs: 30, onError: (id) => errors.push(id) });
  assert.equal(out, null);
  assert.deepEqual(errors, ['slow']);
});

test('没声明该 hook 的 provider 不参与', async () => {
  clearHookProviders();
  registerHookProvider({ id: 'other', hooks: { 'other-hook': () => ({ nope: 1 }) } });
  assert.equal(await invokeHook('h', {}), null);
});

test('unregister / clear 生效', async () => {
  clearHookProviders();
  registerHookProvider({ id: 'x', hooks: { h: () => ({ ok: 1 }) } });
  unregisterHookProvider('x');
  assert.equal(await invokeHook('h', {}), null);
  clearHookProviders();
  assert.equal(listHookProviders().length, 0);
});

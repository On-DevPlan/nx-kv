// rt 运行时变量对象：模板变量白名单放行 + check 链渲染静态/动态兼容。
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { compose } = await import('../../src/modules/promptplug/compose.js');
const { buildPlugins } = await import('../../src/modules/promptplug/index.js');
const { undeclaredTemplateVars, varScopeOf, SEED_SEGMENTS } = await import('../../src/shared/prompt-plugin.js');

const GOAL = {
  goalKey: 'task:t:1',
  durationSec: 3600,
  elapsedSec: 600,
  remainingSec: 3000,
  overtimeSec: 0,
  reached: false,
  checks: [],
};

test('rt 是 seed 段，且在每段变量域里', () => {
  assert.ok(SEED_SEGMENTS.includes('rt'));
  assert.ok(varScopeOf('timecheck-oncheck', []).allowedSegments.includes('rt'));
});

test('{{rt.prompt}} / {{#each rt.routes}} 放行；未知变量仍然被拦', () => {
  const scope = varScopeOf('timecheck-oncheck', []);
  const ok = undeclaredTemplateVars(
    '{{#if rt.prompt}}{{rt.prompt}}{{/if}} {{#each rt.routes}}{{name}}{{/each}}',
    scope.allowedSegments,
    scope.fieldKeys,
  );
  assert.deepEqual(ok, []);
  const bad = undeclaredTemplateVars('{{nope.thing}}', scope.allowedSegments, scope.fieldKeys);
  assert.deepEqual(bad, ['nope.thing']);
});

test('rt 有值时模板取插件内容；rt 缺失时走静态分支', async () => {
  const template = '{{#if rt.prompt}}〔{{rt.route.id}}〕{{rt.prompt}}{{else}}静态兜底{{/if}}';
  const withRt = await compose({
    plugins: buildPlugins('check', {}, { 'timecheck-oncheck': template }),
    group: 'check',
    seed: { task: { id: 1, text: 't' }, goal: GOAL, rt: { prompt: '去做外部调研', route: { id: 'web_research' } } },
  });
  assert.match(withRt, /〔web_research〕去做外部调研/);

  const withoutRt = await compose({
    plugins: buildPlugins('check', {}, { 'timecheck-oncheck': template }),
    group: 'check',
    seed: { task: { id: 1, text: 't' }, goal: GOAL, rt: {} },
  });
  assert.match(withoutRt, /静态兜底/);
});

test('内置 timecheck-oncheck 在没有 rt 时不输出路由块（golden 不受影响）', async () => {
  const out = await compose({
    plugins: buildPlugins('check'),
    group: 'check',
    seed: { task: { id: 1, text: 't' }, goal: GOAL },
  });
  assert.doesNotMatch(out, /本轮路由/);
});

test('内置 timecheck-oncheck 有 rt.prompt 时渲染出路由块', async () => {
  const out = await compose({
    plugins: buildPlugins('check'),
    group: 'check',
    seed: {
      task: { id: 1, text: 't' },
      goal: GOAL,
      rt: { prompt: '本轮必须先做外部调研', route: { id: 'web_research' } },
    },
  });
  assert.match(out, /〔本轮路由 · web_research〕/);
  assert.match(out, /本轮必须先做外部调研/);
});

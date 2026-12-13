// 提示词插件契约单测（vitest 车道 · colocated）。启动期校验 assertPluginList
// 的每条断言都对应一个真实事故（#152 顺序冲突 / #153 跨段偷数据），逐条钉住。
import { describe, expect, it } from 'vitest';
import { assertPluginList, chainOf, SEED_SEGMENTS, uiDescriptor, undeclaredTemplateVars, varScopeOf } from './prompt-plugin.js';
import type { AnyPromptPlugin, FieldDecl } from './prompt-plugin.js';

/** 覆盖参数的形状：get 用纯文本箭头——AnyPromptPlugin['get'] 是重载属性，
 * 对象字面量里的裸箭头会被按最后一个重载上下文定型成 Promise，根本写不对。 */
type PluginOver = Omit<Partial<AnyPromptPlugin>, 'get'> & { get?: () => string };

/** 最小合法插件（各用例按需覆盖字段）。默认模板无变量——带变量的必须全路径声明。 */
function plugin(id: string, over: PluginOver = {}): AnyPromptPlugin {
  const { get, ...rest } = over;
  return {
    id,
    order: 1,
    group: 'get',
    tag: 'nx-kv.t',
    label: id,
    templates: [],
    schema: { fields: [] as readonly FieldDecl[], blank: null },
    get: (get ?? (() => '正文模板')) as AnyPromptPlugin['get'],
    ...rest,
  };
}

const field = (key: string): FieldDecl => ({ key, kind: 'string', label: key });

describe('assertPluginList', () => {
  it('合法插件通过；seed 段的点路径也要全路径声明（只放行 params 动态段）', () => {
    expect(() =>
      assertPluginList([
        plugin('a', {
          schema: { fields: [field('task.id'), field('mine.key')], blank: null },
          get: () => '{{task.id}} {{params.x}} {{mine.key}}',
        }),
      ]),
    ).not.toThrow();
    expect(() =>
      assertPluginList([plugin('a', { get: () => '{{task.id}}', schema: { fields: [], blank: null } })]),
    ).toThrow(/模板引用了本段没有的变量/);
  });

  it('id 重复 / 缺 group / order 非正整数，各自报错', () => {
    expect(() => assertPluginList([plugin('a'), plugin('a')])).toThrow(/插件 id 重复/);
    expect(() => assertPluginList([plugin('a', { group: '' })])).toThrow(/必须声明 group/);
    expect(() => assertPluginList([plugin('a', { order: 0 })])).toThrow(/order 必须是正整数/);
    expect(() => assertPluginList([plugin('a', { order: 1.5 })])).toThrow(/order 必须是正整数/);
  });

  it('同链 order 冲突；跨链同号无意义（不报）', () => {
    expect(() => assertPluginList([plugin('a'), plugin('b', { order: 1 })])).toThrow(/order 冲突/);
    expect(() => assertPluginList([plugin('a'), plugin('b', { group: 'check' })])).not.toThrow();
  });

  it('空模板 / 非法 tag / 跨段偷数据，各自报错', () => {
    expect(() => assertPluginList([plugin('a', { get: () => '  ' })])).toThrow(/模板不能为空/);
    expect(() => assertPluginList([plugin('a', { tag: '1bad' })])).toThrow(/tag 非法/);
    expect(() => assertPluginList([plugin('a', { get: () => '{{repo.name}}' })])).toThrow(
      /模板引用了本段没有的变量/,
    );
  });
});

describe('varScopeOf', () => {
  it('seed 段全量 + 本段顶层段；字段键全路径保留', () => {
    const { allowedSegments, fieldKeys } = varScopeOf('x', [field('attach.list[].kind'), field('mine.key')]);
    expect(allowedSegments).toEqual([...SEED_SEGMENTS, 'attach', 'mine']);
    expect(fieldKeys).toEqual(['attach.list[].kind', 'mine.key']);
  });
});

describe('undeclaredTemplateVars', () => {
  it('未声明的点路径逐个报告；params 段与裸 {{k}} 放行', () => {
    expect(undeclaredTemplateVars('{{a.b}} {{c.d}}', ['task'], [])).toEqual(['a.b', 'c.d']);
    expect(undeclaredTemplateVars('{{params.任意键}} {{裸变量}}', [], [])).toEqual([]);
    expect(undeclaredTemplateVars('{{task.id}}', ['task'], ['task.id'])).toEqual([]);
  });

  it('each 目标必须已声明；块内元素相对域不在校验粒度内', () => {
    expect(undeclaredTemplateVars('{{#each attach.list}}{{x.f}}{{/each}}', [], ['attach.list'])).toEqual([]);
    expect(undeclaredTemplateVars('{{#each ghost.x}}{{/each}}', [], [])).toEqual(['ghost.x']);
  });

  it('helper 调用里的路径 token 同样受检', () => {
    expect(
      undeclaredTemplateVars('{{percent goal.elapsedSec goal.durationSec}}', [], ['goal.elapsedSec', 'goal.durationSec']),
    ).toEqual([]);
    expect(undeclaredTemplateVars('{{percent goal.oops}}', [], ['goal.elapsedSec'])).toEqual(['goal.oops']);
  });

  it('字符串字面量不是变量：带点的 tag（round.text）不被误报', () => {
    expect(undeclaredTemplateVars('{{xmlBlock "round.text" text}}', [], [])).toEqual([]);
    expect(undeclaredTemplateVars('{{xmlBlock "round.ack" summary}}', [], [])).toEqual([]);
  });
});

describe('chainOf / uiDescriptor', () => {
  it('chainOf 只留本链并按 order 升序', () => {
    const list = [plugin('a', { order: 2 }), plugin('b', { order: 1 }), plugin('c', { group: 'done' })];
    expect(chainOf(list, 'get').map((p) => p.id)).toEqual(['b', 'a']);
  });

  it('uiDescriptor 先过启动期校验，按 group 字典序 + order 排序；varScope 含 seed', () => {
    const desc = uiDescriptor([
      plugin('b', { group: 'check', order: 1 }),
      plugin('a', { order: 1 }),
    ]);
    expect(desc.map((d) => d.id)).toEqual(['b', 'a']);
    expect(desc[0]!.template).toBe('正文模板');
    expect(desc[0]!.varScope).toContain('task');
    expect(() => uiDescriptor([plugin('a'), plugin('a')])).toThrow(/插件 id 重复/);
  });
});

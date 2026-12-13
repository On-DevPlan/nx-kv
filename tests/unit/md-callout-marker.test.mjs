// #365 编辑器提示框：标记还原（fixCalloutMarkerEscape）+ 装饰定位（calloutDecosOf）。
// 装饰测试用迷你 schema（doc > blockquote > paragraph > text/hardbreak）直调纯函数，不建真视图。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Schema } from 'prosemirror-model';
import { calloutDecosOf, fixCalloutMarkerEscape } from '../../src/web/frontend/components/md/pm/crepe-ext/callout.js';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    blockquote: { group: 'block', content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    hardbreak: { inline: true, group: 'inline', atom: true },
    text: { inline: true, group: 'inline' },
  },
  marks: {},
});

const bqDoc = (...paras) =>
  schema.node('doc', null, [schema.node('blockquote', null, paras)]);

const textPara = (text) => schema.nodes.paragraph.create(null, text ? [schema.text(text)] : []);

// ── fixCalloutMarkerEscape ──

test('标记还原：引用块行首的 \\[!TYPE] 还原成 [!TYPE]，多级 > 前缀也认', () => {
  assert.equal(fixCalloutMarkerEscape('> \\[!NOTE] 标题\n> 正文'), '> [!NOTE] 标题\n> 正文');
  assert.equal(fixCalloutMarkerEscape('>> \\[!CAUTION] x'), '>> [!CAUTION] x');
});

test('标记还原：非引用块行首、已有原样标记、其余 \\[ 转义都不动', () => {
  assert.equal(fixCalloutMarkerEscape('\\[!NOTE] 裸行'), '\\[!NOTE] 裸行');
  assert.equal(fixCalloutMarkerEscape('> [!NOTE] 已是原样'), '> [!NOTE] 已是原样');
  assert.equal(fixCalloutMarkerEscape('正文 \\[link] 说明'), '正文 \\[link] 说明');
  assert.equal(fixCalloutMarkerEscape('> 普通引用 \\[x]'), '> 普通引用 \\[x]');
});

test('标记还原：代码围栏内不碰（成对开闭）', () => {
  const src = '> \\[!NOTE] 前\n```\n> \\[!NOTE] 围栏内\n```\n> \\[!TIP] 后';
  assert.equal(fixCalloutMarkerEscape(src), '> [!NOTE] 前\n```\n> \\[!NOTE] 围栏内\n```\n> [!TIP] 后');
});

// ── calloutDecosOf ──

test('装饰：note 类型出节点卡片 + 徽章 + 标题三段装饰，位置对齐标记/标题', () => {
  // > [!NOTE] 标题\n> 正文 → 一个段落：'[!NOTE] 标题' + hardbreak + '正文'
  const doc = bqDoc(schema.nodes.paragraph.create(null, [
    schema.text('[!NOTE] 标题'),
    schema.nodes.hardbreak.create(),
    schema.text('正文'),
  ]));
  const decos = calloutDecosOf(doc);
  // 位置：blockquote@0，paragraph@1，内容@2；'[!NOTE]' 7 字 → 2..9；空格 9；标题 10..12
  assert.deepEqual(decos, [
    { kind: 'node', from: 0, to: doc.firstChild.nodeSize, cls: 'nx-callout nx-callout-note' },
    { kind: 'inline', from: 2, to: 9, cls: 'nx-callout-badge' },
    { kind: 'inline', from: 10, to: 12, cls: 'nx-callout-title' },
  ]);
});

test('装饰：无名标记落基础卡片色；非首段开头、普通引用不识别', () => {
  const named = calloutDecosOf(bqDoc(textPara('[!FOO-bar] x')));
  // [!FOO-bar] 10 字 → 徽章 2..12，标题 x 在 13..14
  assert.deepEqual(named, [
    { kind: 'node', from: 0, to: 16, cls: 'nx-callout nx-callout-foo-bar' },
    { kind: 'inline', from: 2, to: 12, cls: 'nx-callout-badge' },
    { kind: 'inline', from: 13, to: 14, cls: 'nx-callout-title' },
  ]);

  assert.deepEqual(calloutDecosOf(bqDoc(textPara('引用 [!NOTE] 不是提示框'))), []);
  assert.deepEqual(calloutDecosOf(bqDoc(textPara('完全普通'))), []);
});

test('装饰：无标题（标记后直接换行）只出卡片 + 徽章', () => {
  const doc = bqDoc(schema.nodes.paragraph.create(null, [
    schema.text('[!WARNING]'),
    schema.nodes.hardbreak.create(),
    schema.text('正文'),
  ]));
  const decos = calloutDecosOf(doc);
  // '[!WARNING]' 10 字 → 2..12；标记后无标题
  assert.deepEqual(decos, [
    { kind: 'node', from: 0, to: doc.firstChild.nodeSize, cls: 'nx-callout nx-callout-warning' },
    { kind: 'inline', from: 2, to: 12, cls: 'nx-callout-badge' },
  ]);
});

test('装饰：类型大小写不敏感（与静态渲染器一致落小写类名）', () => {
  const decos = calloutDecosOf(bqDoc(textPara('[!Tip] 小技巧')));
  assert.equal(decos[0].cls, 'nx-callout nx-callout-tip');
});

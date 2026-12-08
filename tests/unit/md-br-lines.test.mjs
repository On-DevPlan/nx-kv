// #331 空行被带成 <br /> 行：stripPastedBr（粘贴口径）验证。
// 场景：聊天窗口复制的纯文本把空行带成 `<br />` 行，milkdown 的 markdown 粘贴链路把它
// 解析成「只含一个 html 原子的段落」；粘贴时换成真空段，编辑器里就是可退格的空行。
// 读入/比对侧**不洗**（#338）：milkdown 7.23 空段落 ⇄ `<br />` 占位行原生稳定往返，
// 单侧清洗会把合法占位行当垃圾 → 回声误判 → 整树回灌（见 crepe-editor.tsx lastMdRef 注释）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Fragment, Schema, Slice } from 'prosemirror-model';
import { stripPastedBr } from '../../src/web/frontend/components/md/pm/crepe-ext/br-paste.js';

// 迷你 schema：doc > paragraph > (text | html)，与 milkdown 的 html 原子同形（inline、attrs.value）
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    html: {
      inline: true, group: 'inline', atom: true,
      attrs: { value: { default: '' } },
    },
    text: { inline: true, group: 'inline' },
  },
  marks: {},
});

const brPara = (value = '<br />') =>
  schema.nodes.paragraph.create(null, schema.nodes.html.create({ value }));
const textPara = (text) => schema.nodes.paragraph.create(null, schema.text(text));
const sliceOf = (nodes) => new Slice(Fragment.fromArray(nodes), 0, 0);
const paraTexts = (slice) => {
  const out = [];
  slice.content.forEach((n) => out.push(n.textContent));
  return out;
};

test('stripPastedBr：只含 br-only html 原子的段落 → 真空段', () => {
  const slice = sliceOf([textPara('第一段'), brPara('<br />'), textPara('第二段')]);
  const out = stripPastedBr(slice);
  assert.deepEqual(paraTexts(out), ['第一段', '', '第二段']);
  assert.equal(out.content.child(1).childCount, 0, '中段已是空段');
});

test('stripPastedBr：普通段落与行内 html 原样，开口切片不洗', () => {
  const plain = sliceOf([textPara('正文'), brPara('携带<br/>:')]);
  const out = stripPastedBr(plain);
  // html 原子是 atom，textContent 恒空——看 attrs.value 才是真内容
  const second = out.content.child(1);
  assert.equal(second.childCount, 1, '行内 <br> 段落未被改写');
  assert.equal(second.child(0).attrs.value, '携带<br/>:', '行内 <br> 不猜语义');

  const open = new Slice(Fragment.fromArray([brPara()]), 1, 0);
  assert.equal(stripPastedBr(open), open, 'openStart>0 保守放行');
});

// #331 空行被带成 <br /> 行：collapseBrLines（读入口径）与 stripPastedBr（粘贴口径）验证。
// 场景：聊天窗口复制的纯文本把空行带成 `<br />` 行，进编辑器后 remark 解析成 html
// 原子段落，序列化原样吐回——空行永久变 <br />，交付提示词随之带上。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Fragment, Schema, Slice } from 'prosemirror-model';
import { collapseBrLines, hasBrLine } from '../../src/shared/br-lines.js';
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

test('collapseBrLines：只由 <br> 变体组成的行 → 真空行，其余原样', () => {
  const src = ['执行任务：', '<br />', '会携带<br/>:', '<BR>', '<br/>x', '结尾'].join('\n');
  assert.deepEqual(collapseBrLines(src).split('\n'), ['执行任务：', '', '会携带<br/>:', '', '<br/>x', '结尾']);
});

test('collapseBrLines：幂等，CRLF 与缩进也认', () => {
  const once = collapseBrLines('a\r\n  <br />\r\nb');
  assert.equal(once, 'a\r\n\r\nb');
  assert.equal(collapseBrLines(once), once);
  assert.equal(collapseBrLines('没有 br'), '没有 br');
});

test('hasBrLine：行内嵌 <br> 不算命中', () => {
  assert.equal(hasBrLine('a\n<br />\nb'), true);
  assert.equal(hasBrLine('a\n会携带<br/>:\nb'), false);
});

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

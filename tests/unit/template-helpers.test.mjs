// 模板 helper（#90）：比较 / 逻辑 / 数值 / 串 / 时间。
//
// 三个必须钉住的约定（与 src/core/instruction-template.ts 头注释同口径）：
//   1. helper 绝不抛错——坏输入只影响自己那一小段输出；
//   2. 数值失败可见（`NaN`），比较失败一律 false（{{#if}} 安全走 else）；
//   3. 除零照 JS（Infinity / -Infinity / NaN），不特殊处理。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderInstruction, TEMPLATE_HELPERS } from '../../src/core/instruction-template.js';

const r = (tpl, ctx = {}) => renderInstruction(tpl, ctx).trim();

test('helper 清单：五类社区惯用命名都在', () => {
  for (const name of [
    'eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between',
    'and', 'or', 'not',
    'add', 'sub', 'mul', 'div', 'mod', 'round', 'floor', 'ceil', 'percent', 'ratio', 'clamp',
    'includes', 'length', 'default', 'ellipsis',
    'formatDuration',
    'checksLeft',
    'xmlBlock',
  ]) {
    assert.ok(TEMPLATE_HELPERS.includes(name), `${name} 已注册`);
  }
});

test('比较：数值按数比、字符串按串比；拿不到数 → false', () => {
  assert.equal(r('{{eq 1 "1"}}'), 'true');
  assert.equal(r('{{eq "abc" "abc"}}'), 'true');
  assert.equal(r('{{ne 1 2}}'), 'true');
  assert.equal(r('{{gt 3 2}}'), 'true');
  assert.equal(r('{{gte 2 2}}'), 'true');
  assert.equal(r('{{lt "-1" 0}}'), 'true');
  assert.equal(r('{{lte 2 1}}'), 'false');
  assert.equal(r('{{between 50 34 66}}'), 'true');
  assert.equal(r('{{between 67 34 66}}'), 'false');
  assert.equal(r('{{gt "abc" 1}}'), 'false', '非数比较不炸，返回 false');
  assert.equal(r('{{#if (gt "abc" 1)}}A{{else}}B{{/if}}'), 'B');
});

test('逻辑：and / or / not 与嵌套子表达式', () => {
  assert.equal(r('{{and 1 "x" true}}'), 'true');
  assert.equal(r('{{and 1 "" }}'), 'false');
  assert.equal(r('{{or "" 0 "x"}}'), 'true');
  assert.equal(r('{{not ""}}'), 'true');
  assert.equal(r('{{#if (and goal.check (lt goal.remainingSec 300))}}紧迫{{else}}宽松{{/if}}', {
    goal: { check: 'x', remainingSec: 120 },
  }), '紧迫');
});

test('数值：加减乘除取模、取整、百分比、比例、夹取；零值与坏输入照约定', () => {
  assert.equal(r('{{add 1 2 3}}'), '6');
  assert.equal(r('{{sub 10 3 2}}'), '5');
  assert.equal(r('{{mul 2 3 4}}'), '24');
  assert.equal(r('{{div 7 2}}'), '3.5');
  assert.equal(r('{{div 1 0}}'), 'Infinity', '除零照 JS');
  assert.equal(r('{{div 0 0}}'), 'NaN');
  assert.equal(r('{{mod 7 3}}'), '1');
  assert.equal(r('{{round 1.2345 2}}'), '1.23');
  assert.equal(r('{{round 2.5}}'), '3');
  assert.equal(r('{{floor 1.9}}'), '1');
  assert.equal(r('{{ceil 1.1}}'), '2');
  assert.equal(r('{{percent 1 2}}'), '50');
  assert.equal(r('{{percent 2 3 1}}'), '66.7');
  assert.equal(r('{{percent 1 0}}'), 'NaN', '总量为零 → 可见兜底');
  assert.equal(r('{{ratio 1 4}}'), '0.25');
  assert.equal(r('{{clamp 120 0 100}}'), '100');
  assert.equal(r('{{add 1 "x"}}'), 'NaN', '非数参与 → 可见兜底，不抛错');
});

test('字符串与时间：includes / length / default / formatDuration', () => {
  assert.equal(r('{{includes "hello world" "world"}}'), 'true');
  assert.equal(r('{{includes "hello" "x"}}'), 'false');
  assert.equal(r('{{length "abc"}}'), '3');
  assert.equal(r('{{length list}}', { list: [1, 2] }), '2');
  assert.equal(r('{{length missing}}'), '0');
  assert.equal(r('{{default missing "兜底"}}'), '兜底');
  assert.equal(r('{{default "  " "兜底"}}'), '兜底');
  assert.equal(r('{{default "有值" "兜底"}}'), '有值');
  assert.match(r('{{formatDuration 5400}}'), /1\.5\s*小时|90\s*分钟/);
});

test('checksLeft：剩余秒数 ÷ 各轮 check 之间的最长有效间隔（向上取整）；无有效间隔/坏输入 → NaN', () => {
  const checks = [{ elapsedSec: 300 }, { elapsedSec: 900 }, { elapsedSec: 1500 }]; // 相邻差 600 / 600 → 最长有效 600
  assert.equal(r('{{checksLeft 3600 checks}}', { checks }), '6');
  assert.equal(r('{{checksLeft 601 checks}}', { checks }), '2', '不满一次也按一次算');
  assert.equal(r('{{checksLeft 0 checks}}', { checks }), '0');
  assert.equal(r('{{checksLeft 3600 missing}}'), 'NaN', '没有 check 历史');
  assert.equal(r('{{checksLeft 3600 empty}}', { empty: [] }), 'NaN');
  assert.equal(r('{{checksLeft 3600 one}}', { one: [{ elapsedSec: 5 }] }), 'NaN', '只有一次 check 没有间隔');
  assert.equal(r('{{checksLeft 3600 spam}}', { spam: [{ elapsedSec: 5 }, { elapsedSec: 15 }, { elapsedSec: 25 }] }), 'NaN', '10 分钟内重复检查不算有效节奏');
  assert.equal(r('{{checksLeft 3600 zero}}', { zero: [{ elapsedSec: 0 }] }), 'NaN', '间隔为 0 不能除');
  assert.equal(r('{{checksLeft 3600 bad}}', { bad: [{ elapsedSec: 60 }, { elapsedSec: 'x' }] }), 'NaN');
  assert.equal(
    r('{{#if (gt (checksLeft goal.remainingSec goal.checks) 0)}}还差 {{checksLeft goal.remainingSec goal.checks}} 次{{/if}}', {
      goal: { remainingSec: 1800, checks: [{ elapsedSec: 300 }, { elapsedSec: 900 }] },
    }),
    '还差 3 次'
  );
  assert.equal(
    r('{{#if (gt (checksLeft goal.remainingSec goal.checks) 0)}}还差 {{checksLeft goal.remainingSec goal.checks}} 次{{/if}}', {
      goal: { remainingSec: 1800, checks: [] },
    }),
    '',
    'NaN 不触发条件分支'
  );
});

test('ellipsis：只留首尾各 10 字，中间 ...；短文本原样；多行压成一行', () => {
  assert.equal(r('{{ellipsis "短总结"}}'), '短总结', '不超长就原样');
  assert.equal(r('{{ellipsis long}}', { long: '一二三四五六七八九十甲一二三四五六七八九十乙' }), '一二三四五六七八九十...二三四五六七八九十乙');
  assert.equal(r('{{ellipsis long}}', { long: '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸' }), '一二三四五六七八九十甲乙丙丁戊己庚辛壬癸', '恰好 20 字不截');
  assert.equal(r('{{ellipsis long 3 2}}', { long: 'abcdefghij' }), 'abc...ij', '可自定义首尾字数');
  assert.equal(r('{{ellipsis long}}', { long: '第一行\n\n第二行   第三行' }), '第一行 第二行 第三行', '空白与换行压成单空格');
  assert.equal(r('{{ellipsis missing}}'), '', '空值不出');
  assert.equal(r('{{ellipsis "  "}}'), '', '纯空白不出');
  assert.equal(r('{{ellipsis long}}', { long: '😀'.repeat(30) }), `${'😀'.repeat(10)}...${'😀'.repeat(10)}`, '按码点切，不劈开代理对');
});

test('xmlBlock：包 XML 块；空正文整块不出；坏 tag 不撑破结构', () => {
  assert.equal(r('{{xmlBlock "text" body}}', { body: '正文' }), '<text>\n正文\n</text>');
  assert.equal(r('{{xmlBlock "ack" missing}}'), '', '没有 ack 就不留空标签');
  assert.equal(r('{{xmlBlock "ack" "  "}}'), '', '纯空白同样不出块');
  assert.equal(r('{{xmlBlock "bad tag" body}}', { body: 'x' }), '', '非法 tag → 空串');
  assert.equal(r('{{xmlBlock "" body}}', { body: 'x' }), '', '空 tag → 空串');
  // 不转义正文：提示词是给 agent 读的纯文本
  assert.equal(r('{{xmlBlock "text" body}}', { body: 'a < b & "c"' }), '<text>\na < b & "c"\n</text>');
});

test('示例模板：过半警告 / 2/3 收尾（用户原场景）', () => {
  const warn = '{{#if (gte (percent goal.elapsedSec goal.durationSec) 50)}}〔过半警告〕已用 {{percent goal.elapsedSec goal.durationSec}}%，剩余 {{goal.remainingHuman}}。{{/if}}';
  const wrap = '{{#if (gte (percent goal.elapsedSec goal.durationSec) 67)}}〔收尾整理〕已用 {{percent goal.elapsedSec goal.durationSec}}%，停止开新战线。{{/if}}';
  const ctx = { goal: { elapsedSec: 2400, durationSec: 3600, remainingHuman: '20 分钟' } };
  assert.match(r(warn, ctx), /过半警告.*66\.67%|过半警告.*67%/, '过半触发');
  assert.match(r(wrap, ctx), /收尾整理/, '2/3 触发');
  const early = { goal: { elapsedSec: 600, durationSec: 3600, remainingHuman: '50 分钟' } };
  assert.equal(r(warn, early), '', '未过半不出现');
  assert.equal(r(wrap, early), '', '未到 2/3 不出现');
});

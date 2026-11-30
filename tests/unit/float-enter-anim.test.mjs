// 浮窗入场动画的静态守卫（#282 第 4 轮）。
//
// 背景：`.flexlayout__float_window` 的入场动画曾经是 transform: scale(0.6 → 1)。flexlayout
// 用 getBoundingClientRect 量浮窗并写回 layout.rect，ResizeObserver 首回调落在动画期间 →
// 量到 0.6 倍：内部页签按六成排版（打开瞬间「内容只有窗口六成、过半秒才撑满」），
// 模型与 localStorage 也存下缩小版，刷新还会再乘一次 0.6。
//
// 这条 bug 已经来回修了三轮（#260 加动画 → #275/#282 事后回流 → #282 第 4 轮去掉尺寸变换），
// 所以这里把它钉死：浮窗元素与入场 keyframes 都不许出现 transform / scale。
// 要保留「弹一下」的观感，请改用不改几何的属性（opacity / 颜色 / 阴影）。
import {
  test,
} from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync,
} from 'node:fs';
import {
  join,
  dirname,
} from 'node:path';
import {
  fileURLToPath,
} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const css = readFileSync(join(root, 'src/web/frontend/styles-v2/shell.css'), 'utf-8');

/** 取某个选择器的第一条规则体（只认本仓里简单的一条规则写法）。 */
function ruleBody(source, selector) {
  const at = source.indexOf(selector + ' {');
  assert.notEqual(at, -1, `找不到规则 ${selector}`);
  const open = source.indexOf('{', at);
  const close = source.indexOf('}', open);
  return source.slice(open + 1, close);
}

/** 取 @keyframes 的整块（含嵌套花括号）。 */
function keyframesBody(source, name) {
  const at = source.indexOf('@keyframes ' + name);
  assert.notEqual(at, -1, `找不到 @keyframes ${name}`);
  const open = source.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  throw new Error('@keyframes 块没有闭合');
}

/** 从规则体里取 animation 用到的 keyframes 名（`animation: name 0.18s ease-out both`）。 */
function animName(body) {
  const m = body.match(/animation:\s*([A-Za-z_][\w-]*)/);
  return m ? m[1] : null;
}

test('浮窗元素自身不带 transform（库靠 getBoundingClientRect 量它写回模型）', () => {
  const body = ruleBody(css, '.flexlayout__float_window');
  assert.ok(!/(^|[\s;{])transform\s*:/.test(body), '浮窗元素上出现 transform 会污染量测：' + body);
});

test('浮窗入场动画只淡入，keyframes 里没有 transform / scale', () => {
  const body = ruleBody(css, '.flexlayout__float_window');
  const name = animName(body);
  assert.ok(name, '浮窗没有声明入场动画（预期淡入）');
  const frames = keyframesBody(css, name);
  assert.ok(
    !/transform\s*:|scale\s*[(:]/.test(frames),
    `入场动画 ${name} 里有几何变换，浮窗会被量成缩小版：${frames}`
  );
});

test('历史的弹性缩放动画 flx-float-pop 已下线（不许再被引用）', () => {
  assert.ok(!css.includes('flx-float-pop'), 'shell.css 里还有 flx-float-pop 的引用');
  assert.ok(!/animation:\s*flx-float-pop/.test(css), '还有规则在播 flx-float-pop');
});

// 附件预览灯箱：全屏预览态的统一实现（反馈定版）——顶部工作条（文件名 + 下载 / 新窗口）
// + 图片区右上圆形关闭钮 + 底部工具胶囊条（放大 / 缩小 / 1:1）。
// 口径：工具胶囊条**只属于全屏预览态**——编辑器内不放（缩放归 crepe 原生 resize 拖拽），
// 附件区不再自带一份灯箱 DOM（缩略图点击统一委托单例）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p) => readFileSync(join(process.cwd(), p), 'utf8');

test('正文灯箱：卡片 / 图片区 / 圆形关闭钮，三路关闭；顶栏已删', () => {
  const src = read('src/web/frontend/modules/md/lightbox.ts');
  // 编辑器内双击图片要能直接开预览（只读入口靠委托 click，编辑态被 PM 接管）
  assert.match(src, /export function openAttachmentPreview/);
  for (const cls of ['md-lightbox-card', 'md-lightbox-body', 'md-lightbox-x']) {
    assert.match(src, new RegExp(cls), `缺 ${cls}`);
  }
  // 顶栏 md-lightbox-head 已删（反馈定版）：下载/新窗口并入底部工具胶囊条。
  // 只钉结构赋值（className=），注释里的历史说明不参与判定
  assert.doesNotMatch(src, /className = 'md-lightbox-(head|name|act)'/, '顶栏结构应已删除');
  assert.match(src, /closeBtn\.addEventListener\('click', close\)/, '关闭钮');
  assert.match(src, /if \(e\.target === overlay\) close\(\)/, '遮罩关闭');
  assert.match(src, /e\.key === 'Escape'/, 'Esc 关闭');
  // 可编辑 PM 内图片点击归编辑内核（选中/退格删除），灯箱不得抢先 preventDefault
  assert.match(src, /\.mdw-pm-view:not\(\.is-readonly\)/);
});

test('工具胶囊条只属于灯箱（全屏预览态）：下载/新窗口并入 + 放大/缩小/1:1', () => {
  const src = read('src/web/frontend/modules/md/lightbox.ts');
  for (const cls of ['md-lightbox-capsule', 'md-lightbox-capsule-btn', 'md-lightbox-capsule-act']) {
    assert.match(src, new RegExp(cls), `缺 ${cls}`);
  }
  // 下载/新窗口动作挂在胶囊条内（原顶栏职责并入，PDF 态也可用）
  assert.match(src, /capsule\.append\(dl, openInTab/, '下载/新窗口应并入胶囊条');
  // 缩放钮仅图片态显示（PDF 隐藏三钮、动作保留），且每次打开/关闭都复位 1:1
  assert.match(src, /capIn\.hidden = capOut\.hidden = capReset\.hidden = kind !== 'img'/, 'PDF 态缩放钮隐藏');
  assert.match(src, /zoomScale = 1/, '打开/关闭复位 1:1');
  assert.match(src, /scale\(\$\{zoomScale\}\)/, '缩放走展示层 transform，不动文档字节');
  // 胶囊挂 overlay 直下（贴整个遮罩最底部），不是图片区（body）内
  assert.match(src, /overlay\.append\(card, capsule\)/, '胶囊应挂遮罩直下');
  assert.doesNotMatch(src, /body\.append\([^)]*capsule\)/, '胶囊不应挂在图片区内');

  // 编辑器里不得再有工具胶囊条（反馈定版：edit 态不出现）
  const crepe = read('src/web/frontend/components/md/pm/crepe-editor.tsx');
  assert.doesNotMatch(crepe, /mdw-imgtool/, '编辑态胶囊条应已拆除');
  // 编辑器双击开灯箱的入口保留
  assert.match(crepe, /openAttachmentPreview/, '双击图片仍应开灯箱');
});

test('附件区预览：统一委托灯箱单例，不再自带一份灯箱 DOM', () => {
  const src = read('src/web/frontend/components/md/attachments/attach-area.tsx');
  assert.match(src, /openAttachmentPreview\(/, '缩略图点击应走灯箱单例');
  assert.doesNotMatch(src, /md-lightbox/, '本地灯箱结构应已删除（DOM 归单例管）');
  assert.match(src, /window\.open\(/, '单例未装好时降级新窗口');
});

test('样式：卡片 / 关闭钮圆角 / 胶囊条在 chrome.css，顶栏规则应已删除', () => {
  const css = read('src/web/frontend/modules/md/styles/chrome.css');
  assert.match(css, /\.md-lightbox-card\{/);
  assert.match(css, /\.md-lightbox-x\{[^}]*border-radius:50%/);
  assert.match(css, /\.md-lightbox-capsule\{/);
  assert.match(css, /\.md-lightbox-capsule\[hidden\]\{display:none\}/);
  assert.match(css, /\.md-lightbox-capsule-act\{/, '下载/新窗口动作样式应并入胶囊');
  // 图片放大要能溢出卡片铺满整个遮罩：卡片不得裁切
  assert.doesNotMatch(css, /\.md-lightbox-card\{[^}]*overflow:hidden/, '卡片不得 overflow:hidden（裁切会困住放大后的图片）');
  assert.doesNotMatch(css, /\.md-lightbox-head\{|\.md-lightbox-name\{|\.md-lightbox-act\{/, '顶栏规则应已删除');
  assert.doesNotMatch(css, /\.att-lightbox/, '旧规则应已删除');
  assert.doesNotMatch(css, /\.mdw-imgtool/, '编辑态胶囊规则应已删除');
  assert.doesNotMatch(css, /\.att-lightbox/, '旧规则应已删除');
  assert.doesNotMatch(css, /\.mdw-imgtool/, '编辑态胶囊规则应已删除');
});

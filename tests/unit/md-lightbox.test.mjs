// 附件预览灯箱：正文（命令式单例）与附件区（React 面板）共用同一套卡片结构——
// 顶部工作条（文件名 + 下载 / 新窗口）+ 图片区右上圆形关闭钮。
// 两处各写一份 DOM 很容易漂移（一处改了另一处忘），这里把「同一套类名」钉住。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p) => readFileSync(join(process.cwd(), p), 'utf8');

test('正文灯箱：卡片 / 工作条 / 圆形关闭钮，三路关闭', () => {
  const src = read('src/web/frontend/modules/md/lightbox.ts');
  // 编辑器内双击图片要能直接开预览（只读入口靠委托 click，编辑态被 PM 接管）
  assert.match(src, /export function openAttachmentPreview/);
  for (const cls of ['md-lightbox-card', 'md-lightbox-head', 'md-lightbox-act', 'md-lightbox-body', 'md-lightbox-x']) {
    assert.match(src, new RegExp(cls), `缺 ${cls}`);
  }
  assert.match(src, /closeBtn\.addEventListener\('click', close\)/, '关闭钮');
  assert.match(src, /if \(e\.target === overlay\) close\(\)/, '遮罩关闭');
  assert.match(src, /e\.key === 'Escape'/, 'Esc 关闭');
  // 可编辑 PM 内图片点击归编辑内核（选中/退格删除），灯箱不得抢先 preventDefault
  assert.match(src, /\.mdw-pm-view:not\(\.is-readonly\)/);
});

test('附件区灯箱：复用同一套类名，不再有 att-lightbox 私有结构', () => {
  const src = read('src/web/frontend/components/md/attachments/attach-area.tsx');
  for (const cls of ['md-lightbox-card', 'md-lightbox-head', 'md-lightbox-act', 'md-lightbox-body', 'md-lightbox-x']) {
    assert.match(src, new RegExp(cls), `缺 ${cls}`);
  }
  assert.doesNotMatch(src, /att-lightbox/, '旧私有类名应已清掉');
  assert.match(src, /onClick=\{\(\) => setPreview\(null\)\}/, '关闭钮回到预览态');
});

test('样式：卡片 + 关闭钮圆角在 chrome.css，且无旧的 att-lightbox 规则', () => {
  const css = read('src/web/frontend/modules/md/styles/chrome.css');
  assert.match(css, /\.md-lightbox-card\{/);
  assert.match(css, /\.md-lightbox-x\{[^}]*border-radius:50%/);
  assert.doesNotMatch(css, /\.att-lightbox/, '旧规则应已删除');
});

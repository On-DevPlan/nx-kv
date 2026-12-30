import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkifyLocalPathsInHtml } from '../../src/web/frontend/components/md/local-path-link.tsx';

test('linkifyLocalPathsInHtml：只包文本节点里的本机路径，不动既有链接与代码', () => {
  const html =
    '<p>见 C:/Users/joke/proj，另有 <a class="md-link" href="https://example.com/D:/fake">https://example.com/D:/fake</a> 和 <code>D:\\Temp\\a</code> 与 file:///D:/foo/bar。</p>';
  const out = linkifyLocalPathsInHtml(html);
  assert.match(out, /<button type="button" class="local-path-link" data-local-path="C:\/Users\/joke\/proj"/);
  assert.match(out, /<button type="button" class="local-path-link" data-local-path="D:\/foo\/bar"/);
  // 跳过整对 <code>...</code> 与 <a>...</a> 内部文本，不把代码块或外链文案变成按钮
  assert.equal(out.includes('<code>D:\\Temp\\a</code>'), true);
  assert.equal(out.includes('>https://example.com/D:/fake</a>'), true);
  assert.equal((out.match(/class="local-path-link"/g) || []).length, 2);
  assert.equal((out.match(/<p>/g) || []).length, 1);
  assert.equal((out.match(/<a /g) || []).length, 1);
  assert.equal((out.match(/<code>/g) || []).length, 1);
});

test('linkifyLocalPathsInHtml：nxkv:// 与 file://server/share 保持纯文本', () => {
  const html = '<p>nxkv://task/12 与 file://server/share 都不是本机路径</p>';
  assert.equal(linkifyLocalPathsInHtml(html), html);
});

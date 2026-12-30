// 本机路径协议链接：把正文/反馈里的 file:// / C:/ / D:/ 等本机路径渲染成可点击元素，
// 点击走同一条 file.openPath 接口唤起系统文件资源管理器。
import { useCallback } from 'react';
import { api } from '../../api/client.js';
import { createApiClient } from '../../api/client.generated.js';
import { detectLocalPath } from '../../../../shared/local-path-detect.js';

const openPathClient = createApiClient({
  request: (method, path, body) => api(path, { method, body }),
});

export type OpenLocalPath = (path: string) => Promise<void>;

/** 供多处共用的默认打开动作（带业务 toast 由调用方包一层）。 */
export async function requestOpenLocalPath(path: string): Promise<string> {
  const r = await openPathClient.openPath({ path });
  return r.opened;
}

export function useLocalPathOpener(onError?: (message: string) => void): OpenLocalPath {
  return useCallback(async (path: string) => {
    try {
      await requestOpenLocalPath(path);
    } catch (e) {
      onError?.((e as Error).message || String(e));
    }
  }, [onError]);
}

/**
 * 把已渲染 HTML 里的裸本机路径包成可点击按钮。
 *
 * 只改文本节点，不动 <a> / <code> / <pre> / <script> 等已有标签，
 * 因此普通 http(s) 链接、nxkv:// 内部链接与代码块均不受影响。
 */
export function linkifyLocalPathsInHtml(html: string): string {
  if (!html || !/[A-Za-z]:[\\/]|file:\/\//i.test(html)) return html;
  // 成对跳过 <code>/<pre>/<a> 等整块，避免把代码或普通链接文案变成按钮
  const SKIP_TAG = /^(a|code|pre|script|style)$/i;
  let out = '';
  let cursor = 0;
  const tokenRe = /<\/?([a-z][\w-]*)\b[^>]*>|&[a-z#0-9]+;|[^<&]+/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const token = m[0];
    const tagName = m[1];
    if (tagName && SKIP_TAG.test(tagName)) {
      const closing = new RegExp(`</${tagName}\\s*>`, 'i');
      const rest = html.slice(m.index);
      const end = closing.exec(rest);
      const stop = end ? m.index + end.index + end[0].length : html.length;
      out += html.slice(cursor, stop);
      cursor = stop;
      tokenRe.lastIndex = stop;
      continue;
    }
    if (token.startsWith('<')) {
      out += html.slice(cursor, m.index + token.length);
      cursor = m.index + token.length;
      continue;
    }
    if (token.startsWith('&')) {
      out += html.slice(cursor, m.index + token.length);
      cursor = m.index + token.length;
      continue;
    }
    out += html.slice(cursor, m.index) + linkifyTextSegment(token);
    cursor = tokenRe.lastIndex;
  }
  return out + html.slice(cursor);
}

function linkifyTextSegment(text: string): string {
  const hits = detectLocalPath(text);
  if (!hits.length) return escHtml(text);
  let out = '';
  let cursor = 0;
  for (const h of hits) {
    out += escHtml(text.slice(cursor, h.start));
    out += localPathButtonHtml(h.raw, h.path);
    cursor = h.end;
  }
  return out + escHtml(text.slice(cursor));
}

function localPathButtonHtml(raw: string, path: string): string {
  const label = escHtml(raw);
  const target = escHtml(path);
  return `<button type="button" class="local-path-link" data-local-path="${target}" aria-label="在文件资源管理器中打开 ${target}" title="在文件资源管理器中打开：${target}">${label}</button>`;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

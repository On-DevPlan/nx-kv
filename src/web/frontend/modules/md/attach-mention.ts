// @ 附件引用的纯逻辑（#108）——触发点判定 + 引用语法生成。
//
// 放 .js 而不是 .jsx：node 单测能直接 import（.jsx 加载不了）。
// 面板组件（components/md/attachments/attach-picker.jsx）只做交互。
import { embedMarkdown } from '../../../../shared/attach.js';
import { normalizeKey } from '../../../../shared/repo-key.js';

// 触发判定与编辑器插件共用一份（shared 同构、零依赖）
export { mentionQueryAt } from '../../../../shared/mention.js';

/** 正文内部链接的目标（task / ref / repo）。 */
export type MentionHref =
  | { kind: 'task'; id: number }
  | { kind: 'ref'; id: string }
  | { kind: 'repo'; id: string };

/** 解析 nxkv://task/<全局 id> / nxkv://ref/<refId> / nxkv://repo/<归一化 key>；其余返回 null。 */
export function parseMentionHref(href: unknown): MentionHref | null {
  const s = String(href ?? '').trim();
  const task = /^nxkv:\/\/task\/(\d+)$/i.exec(s);
  if (task) return { kind: 'task', id: Number(task[1]) };
  const ref = /^nxkv:\/\/ref\/([^)\s]+)$/i.exec(s);
  if (ref) return { kind: 'ref', id: String(ref[1]) };
  const repo = /^nxkv:\/\/repo\/([^)\s]+)$/i.exec(s);
  if (repo) return { kind: 'repo', id: normalizeKey(repo[1]) };
  return null;
}

/** 引用名去掉 markdown 方括号与换行，避免把语法撑破。 */
export function mentionLabel(name: unknown, fallback = '引用'): string {
  const s = String(name ?? '').replace(/[[\]\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return s || fallback;
}

/** 任务条目的展示名：`#seq 标题`（标题缺省取正文首行）。 */
export function taskLabelOf(t: { id?: string | number; title?: string; text?: string } | null | undefined): string {
  if (!t) return '任务';
  const line = String(t.title || t.text || '')
    .split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  const title = mentionLabel(line.replace(/^#+\s*/, ''), '');
  return `#${t.id ?? '?'}${title ? ' ' + title : ''}`;
}

/** 任务引用 → 正文语法。taskId 是全局 tasks.id（正文/资源关系的口径）。 */
export function embedForTask(t: { id?: string | number; taskId?: string | number; title?: string; text?: string } | null | undefined): string {
  if (!t) return '';
  const gid = Number(t.taskId);
  if (!Number.isFinite(gid) || gid <= 0) return '';
  return `[${taskLabelOf(t).replace(/[[\]]/g, '')}](nxkv://task/${gid})`;
}

/** 文档引用 → 正文语法（refId 去掉 ref: 前缀）。 */
export function embedForDoc(d: { ref?: string; refId?: string; title?: string; desc?: string; name?: string } | null | undefined): string {
  if (!d) return '';
  const refId = String(d.refId || d.ref || '').replace(/^ref:/i, '');
  if (!refId) return '';
  const name = mentionLabel(d.title || d.desc || d.name || refId);
  return `[${name.replace(/[[\]]/g, '')}](nxkv://ref/${refId})`;
}

/** 仓库引用 → 正文语法（nxkv://repo/<归一化 key>）。 */
export function embedForRepo(r: { key?: string; name?: string; desc?: string } | null | undefined): string {
  if (!r) return '';
  const key = normalizeKey(r.key);
  if (!key) return '';
  const name = mentionLabel(r.name || key);
  return `[${name.replace(/[[\]]/g, '')}](nxkv://repo/${key})`;
}

/**
 * @ 引用用到的附件字段（归一化后的附件，见 components/md/attachments/attach-common 的
 * normAttachment；字段来自服务端清单，按索引放行）。
 */
export interface MentionAttachment {
  name?: string;
  title?: string;
  locator?: string;
  kind?: string;
  isImage?: boolean;
  id?: string | number;
  url?: any;
  href?: string;
  taskId?: string | number;
  refId?: string;
  repoKey?: string;
  [k: string]: any;
}

/**
 * 附件 → 正文引用语法（与 shared/attach.js 的 embedMarkdown 同一口径）：
 * 图片 ![名](fileId)、文件 [名](fileId)、URL [名](url)、
 * 任务/文档引用 [名](nxkv://task/<id> | nxkv://ref/<id>)。
 * @param a 归一化后的附件（attach-common.normAttachment）
 */
export function embedForAttachment(a?: MentionAttachment | null): string {
  if (!a) return '';
  const name = String(a.name || a.title || a.locator || '附件').replace(/[[\]]/g, '');
  // 附件 id 是外部数据：服务端可能给字符串或数字，embedMarkdown 按模板串接
  // （这里保留原值，避免数字 id 被 String 化后改变真值判断）
  const id = a.id as string | undefined;
  if (a.kind === 'image' || a.isImage) return embedMarkdown({ name, id, kind: 'image' });
  if (a.kind === 'file') return embedMarkdown({ name, id, kind: 'file' });
  if (a.kind === 'url') {
    const u = a.url || a.href || '';
    return u ? `[${name}](${u})` : '';
  }
  if (a.kind === 'task') {
    const tid = a.taskId ?? a.meta?.taskId ?? '';
    return tid ? `[${name}](nxkv://task/${tid})` : (a.href ? `[${name}](${a.href})` : '');
  }
  if (a.kind === 'ref') {
    const rid = a.refId ?? a.meta?.refId ?? a.targetKey ?? '';
    return rid ? `[${name}](nxkv://ref/${rid})` : (a.href ? `[${name}](${a.href})` : '');
  }
  if (a.kind === 'repo') {
    const key = normalizeKey(a.repoKey ?? a.meta?.repoKey ?? a.targetKey ?? '');
    return key ? `[${name}](nxkv://repo/${key})` : '';
  }
  return '';
}

/**
 * 引用与正文之间补空格（#111：「@ 的语法前后隔一空」）——
 * 贴着中文或相邻字符会黏连，markdown 行内元素需要边界。
 * @returns text = 带补位的插入串；caretAt = 插入后光标相对起点
 */
export function padEmbed(embed: string, beforeCh?: string | null, afterCh?: string | null): { text: string; caretAt: number } {
  const pre = beforeCh && !/\s/.test(beforeCh) ? ' ' : '';
  const post = afterCh && !/\s/.test(afterCh) ? ' ' : '';
  return { text: pre + embed + post, caretAt: pre.length + embed.length + post.length };
}

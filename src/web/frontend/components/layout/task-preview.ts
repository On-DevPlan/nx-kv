// 任务预览卡的数据层（#297/#298）：把正文解析成卡片要的纯数据。
//
// 单独成文件的原因：面包屑下拉、侧栏任务子行、任务行三处共用同一份口径
// （task-hover-card 只渲染），与面包屑的寻址逻辑无关——放一起会把两个域搅成一坨。
import type { LocalTask } from '../../types.js';

/** 任务预览卡的内容（#297）：只放展示所需的纯数据，渲染交给组件。 */
export interface TaskPreview {
  id: string;
  /** 标题：首个 markdown 标题，没有就用首行 */
  title: string;
  /** 正文全文（已去 markdown 标记，换行保留；卡片内滚动阅读） */
  excerpt: string;
  status: string;
  /** 状态中文（待领取 / 草稿 / 进行中 / 已完成），未知态回落原始 status */
  statusLabel: string;
  createdAt: string;
  doneAt: string;
  round: number;
  /** 正文内嵌图片数（![](...) 的个数）——卡片只报数，不拉附件 */
  images: number;
}

const STATUS_LABEL: Record<string, string> = {
  pending: '待领取',
  plan: '草稿',
  claimed: '进行中',
  done: '已完成',
};

/**
 * markdown → 近似纯文本（#297 摘要用）：保留换行与文字，去掉标记本身。
 * 图片退化成 `[图:名字]`（原文里的图片是附件引用，卡片不拉图，只留占位）。
 */
export function taskPlainText(src: unknown): string {
  let text = String(src ?? '').replace(/\r\n?/g, '\n');
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  text = text.replace(/```[^\n]*\n?/g, '');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_m, name: string) => {
    // 图名当占位，但别让一长串文件名独占一行
    const n = String(name || '').trim();
    return n ? `[图:${n.length > 16 ? n.slice(0, 16) + '…' : n}]` : '[图]';
  });
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/^\s{0,3}>\s?/gm, '');
  text = text.replace(/^\s{0,3}[-*+]\s+\[[ xX]\]\s*/gm, '');
  text = text.replace(/^\s{0,3}[-*+]\s+/gm, '');
  text = text.replace(/^\s{0,3}\d+[.)]\s+/gm, '');
  text = text.replace(/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/gm, ''); // 表格分隔行
  text = text.replace(/^\s*[-*_]{3,}\s*$/gm, '');
  text = text.replace(/`{1,3}/g, '');
  text = text.replace(/(\*\*|__)([\s\S]*?)\1/g, '$2');
  text = text.replace(/~~([\s\S]*?)~~/g, '$1');
  text = text
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, '').replace(/^[ \t]+/, ''))
    .join('\n');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

/** 拆出标题（首个 markdown 标题行；没有就用首个非空行）与「剩下的正文」。 */
function splitTitle(raw: string): { title: string; rest: string } {
  const text = raw.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = (lines[i] ?? '').match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (m) {
      return {
        title: taskPlainText(m[1]).slice(0, 80),
        rest: [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n'),
      };
    }
  }
  const idx = lines.findIndex((l) => l.trim() !== '');
  if (idx < 0) return { title: '', rest: '' };
  return {
    title: taskPlainText(lines[idx]).slice(0, 80),
    rest: [...lines.slice(0, idx), ...lines.slice(idx + 1)].join('\n'),
  };
}

/**
 * 任务 → 预览卡数据（#297）。纯函数：卡片只吃这份结果，不自己碰正文。
 *
 * 默认给**整篇**正文（#298：卡片内可滚动看全文，不再按字数截断）——卡片有
 * `max-height` + 正文区 `overflow-y:auto` 兜着，长任务只是让正文里多出滚动条。
 * `maxLen` 仍保留给「只要开头几行」的调用方做硬上限。
 */
export function taskPreviewOf(t: LocalTask | null | undefined, maxLen = Infinity): TaskPreview | null {
  if (!t || t.id == null) return null;
  const raw = String(t.text ?? '');
  const { title, rest } = splitTitle(raw);
  const plain = taskPlainText(rest);
  return {
    id: String(t.id),
    title,
    excerpt: plain.length > maxLen ? plain.slice(0, maxLen).trimEnd() : plain,
    status: String(t.status || ''),
    statusLabel: STATUS_LABEL[String(t.status || '')] || String(t.status || ''),
    createdAt: String(t.createdAt || ''),
    doneAt: String(t.doneAt || t.completedAt || ''),
    round: Number(t.round) > 0 ? Number(t.round) : 1,
    images: (raw.match(/!\[/g) || []).length,
  };
}

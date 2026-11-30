// 通用的 Markdown callout 首行解析（`> [!NOTE] 第 1 轮 · 完成总结`）。
//
// 只做**语法**：拆出 type / title / 轮次数字，不带任何业务语义判定。
// 谁用谁定义自己的「这段是不是我要的」——ack 在 ack-nodes 里判，反馈在插件里判，
// 两者互不 import（2026-11-30：ack 与反馈完全解耦）。
//
// 为什么单独一个文件：这段正则原来在 shared/feedback/legacy.ts 里，
// ack 定位轨为了读 callout 不得不 import 反馈模块，属于反向耦合。

export interface CalloutHead {
  /** callout 类型（大写，如 NOTE / WARNING） */
  type: string;
  /** `[!X]` 之后的标题文本 */
  title: string;
  /** 标题里的「第 N 轮」轮次号；没有则 0 */
  round: number;
}

const ROUND_NUM_RE = /第\s*(\d+)\s*轮/;
const CALLOUT_HEAD_RE = /^>\s*\[!([A-Za-z][\w-]*)\][ \t]*(.*)$/;

/** 解析 callout 首行 → { type, title, round }；不是 callout 返回 null */
export function parseCalloutHead(line: unknown): CalloutHead | null {
  const m = String(line ?? '').match(CALLOUT_HEAD_RE);
  if (!m) return null;
  const title = String(m[2] ?? '').trim();
  const r = title.match(ROUND_NUM_RE);
  return {
    type: String(m[1] ?? '').toUpperCase(),
    title,
    round: r ? Number(r[1]) || 0 : 0,
  };
}

/** callout 块 → { head, body }（body 已剥掉 `> ` 前缀与空行）；不是 callout 返回 null */
export function parseCalloutBlock(block: unknown): { head: CalloutHead; body: string } | null {
  const lines = String(block ?? '').split('\n');
  const head = parseCalloutHead(lines[0]);
  if (!head) return null;
  const body = lines
    .slice(1)
    .map((l) => l.replace(/^>[ \t]?/, ''))
    .filter((l) => l.trim() !== '')
    .join('\n');
  return { head, body };
}

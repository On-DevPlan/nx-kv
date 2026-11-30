// 旧正文形态的**只读**解析（2026-11 反馈信封重构的兼容层）。
//
// 重构前正文是「历史前置 + 轮次 callout 追加在末尾」：
//   > [!NOTE] 第 1 轮 · 完成总结 …
//   > [!WARNING] 第 1 轮 · 验收反馈 …
// 重构后新正文是信封形态（本轮在前 + 父任务引用行），历史不再进正文。
//
// 这个文件只保留**读**的能力，唯一消费者是 scripts/migrate-feedback-body.mjs
// （把旧正文一次性改写成信封形态）。ack 定位轨曾经也用它，2026-11-30 解耦后
// 改走 shared/callout.ts（自带一份）——ack 与反馈不再互相 import。
//
// 写的能力全部搬到 envelope.ts（唯一写入口径），这里**不再有任何拼装函数**——
// 这正是「清理干净」的含义：以后不可能再有人从这里拼出一段旧格式。
//
// 注：shared 层禁止跨文件引用（eslint no-restricted-imports），所以这里的
// callout 解析是本文件自带的一份，与 shared/callout.ts 的通用版互不依赖。

/** 旧段名：上一轮完成总结 */
export const ACK_SUMMARY_HEADING = '## 上一轮完成总结';
/** 旧段名：验收反馈 */
export const FEEDBACK_HEADING = '## 验收反馈';
/** 旧段名：反馈修改（非 ack 场景） */
export const PLAIN_FEEDBACK_HEADING = '## 反馈修改';

/** 完成总结 callout 类型 */
export const ACK_CALLOUT_TYPE = 'NOTE';
/** 验收反馈 callout 类型 */
export const FEEDBACK_CALLOUT_TYPE = 'WARNING';

/** 一轮 callout 的语义角色：summary=上轮完成总结 / feedback=验收反馈 */
export type CalloutRole = 'summary' | 'feedback';

/** callout 首行的解析结果 */
export interface CalloutHead {
  type: string;
  title: string;
  round: number;
}

const ROUND_NUM_RE = /第\s*(\d+)\s*轮/;
const CALLOUT_HEAD_RE = /^>\s*\[!([A-Za-z][\w-]*)\][ \t]*(.*)$/;
const SUMMARY_TITLE_RE = /完成总结/;
const FEEDBACK_TITLE_RE = /反馈/;

const ROLE_OF_TYPE: Record<string, CalloutRole> = {
  [ACK_CALLOUT_TYPE.toUpperCase()]: 'summary',
  [FEEDBACK_CALLOUT_TYPE.toUpperCase()]: 'feedback',
};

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

function roleOfTitle(title: string): CalloutRole | null {
  if (SUMMARY_TITLE_RE.test(title)) return 'summary';
  if (FEEDBACK_TITLE_RE.test(title)) return 'feedback';
  return null;
}

/** 语义角色：类型为主判据，标题文本为回退（类型不认识时才看标题） */
export function calloutRoleOf(head: CalloutHead | null | undefined): CalloutRole | null {
  if (!head) return null;
  return ROLE_OF_TYPE[head.type] ?? roleOfTitle(head.title);
}

/** 类型与标题语义是否冲突（守卫用）：正常正文恒为 false。 */
export function calloutTypeTitleConflict(head: CalloutHead | null | undefined): boolean {
  if (!head) return false;
  const byType = ROLE_OF_TYPE[head.type];
  const byTitle = roleOfTitle(head.title);
  return !!byType && !!byTitle && byType !== byTitle;
}

/** 正文里已有多少轮 ack（旧段名各算一轮；callout 取数量与最大轮次号的较大者）。 */
export function countAckRounds(base: unknown): number {
  const text = String(base ?? '');
  let n = 0;
  let max = 0;
  const legacy = text.match(/^## 上一轮完成总结\s*$/gm);
  n += legacy ? legacy.length : 0;
  for (const line of text.split('\n')) {
    const head = parseCalloutHead(line);
    if (!head || calloutRoleOf(head) !== 'summary') continue;
    n += 1;
    if (head.round) max = Math.max(max, head.round);
  }
  return Math.max(n, max);
}

/** 正文里出现过旧形态的轮次段（迁移脚本的筛选条件）。 */
export function hasLegacyRounds(text: unknown): boolean {
  const s = String(text ?? '');
  if (!s) return false;
  return /^##\s*(上一轮完成总结|验收反馈|反馈修改)\s*$/m.test(s)
    || s.split('\n').some((l) => {
      const head = parseCalloutHead(l);
      return !!head && !!calloutRoleOf(head);
    });
}

/** 旧正文里拆出的一轮。 */
export interface LegacyRound {
  round: number;
  ack: string;
  feedback: string;
}

/** callout / 旧段名的块体 → 纯文本（剥掉 `> ` 前缀与标题行）。 */
function blockBodyOf(block: string): string {
  return block
    .split('\n')
    .filter((l) => !parseCalloutHead(l))
    .map((l) => l.replace(/^>[ \t]?/, ''))
    .join('\n')
    .trim();
}

/**
 * 把旧正文拆成轮次（迁移脚本用；不依赖前端 md 解析器，纯行扫描）。
 *
 * 兼容两种旧形态：轮次 callout（#144 之后）与 `## 上一轮完成总结` 旧段名。
 * 返回按出现顺序排列的轮次；孤儿反馈块（前面没有总结块）忽略。
 */
export function parseLegacyRounds(text: unknown): LegacyRound[] {
  const blocks = String(text ?? '').split(/\n{2,}/);
  const out: LegacyRound[] = [];
  let cur: LegacyRound | null = null;
  let phase: '' | 'ack' | 'feedback' = '';

  for (const raw of blocks) {
    const block = String(raw ?? '').trim();
    if (!block) continue;
    const first = block.split('\n')[0] ?? '';
    const head = parseCalloutHead(first);
    const role = calloutRoleOf(head);

    if (role === 'summary' || first === ACK_SUMMARY_HEADING) {
      cur = {
        round: head?.round || out.length + 1,
        ack: role === 'summary' ? blockBodyOf(block) : block.split('\n').slice(1).join('\n').trim(),
        feedback: '',
      };
      out.push(cur);
      phase = 'ack';
      continue;
    }
    if (role === 'feedback' || first === FEEDBACK_HEADING || first === PLAIN_FEEDBACK_HEADING) {
      if (!cur) continue;
      const body = role === 'feedback' ? blockBodyOf(block) : block.split('\n').slice(1).join('\n').trim();
      cur.feedback = body;
      phase = 'feedback';
      continue;
    }
    // 无标题的连续块：接到当前轮（迁移时用来兜住手工粘贴的内容）
    if (!cur) continue;
    if (phase === 'feedback') cur.feedback = `${cur.feedback}\n${block}`.trim();
    else cur.ack = `${cur.ack}\n${block}`.trim();
  }
  return out;
}

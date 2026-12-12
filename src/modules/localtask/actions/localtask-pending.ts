// localtask.pending —— 一次拿到「全部主题的待领取任务 + 各自的主题与 cwd」，外加正在跑的任务。
//
// 给调度方用：一条 SQL join 任务与主题直接出结果，不走「加载全部主题的全部任务再过滤」。
// ready 不在这里重算 —— 服务层对查出来的行调用 isReadyToClaim，口径与 localtask tasks 一致。
// claimed 段是防幻觉的：只看 pending 会以为手上没活，于是把上一条永远留在 claimed。
// 出参里的 `text` 是本命令输出的逐字原文——外部消费方引用它，就不会自己拼一套会漂的行格式。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { listPendingTasks } from '../service.js';

const input = z.object({
  cwd: z.string().optional().describe('只看一个主题（主题绑定的工作目录）；不给 = 全部主题'),
  limit: z.coerce.number().int().min(1).optional().describe('只取前 N 条（按输出顺序）；不给 = 全部'),
  claimed: z.boolean().optional().describe('是否带正在跑（已领取未完成）的任务；默认带，--claimed=false 可关'),
  'no-claimed': z.boolean().optional().describe('不带正在跑的任务（同 --claimed=false）'),
});

const row = z.object({
  topic: z.string().describe('主题名'),
  topicKey: z.string().describe('主题键'),
  cwd: z.string().describe('主题绑定的工作目录；全局共享池为空串'),
  global: z.boolean().describe('主题没有绑定目录（全局共享池）'),
  id: z.int().describe('任务编号（主题内 seq）'),
  rowId: z.int().describe('全局行主键（nxkv://task/<rowId> 用）'),
  title: z.string().describe('正文首个 # 标题（没有则首行，截 80 字）'),
  round: z.int().describe('第几轮'),
  ready: z.boolean().describe('当前是否可领取（依赖 / 闸门未满足为 false）'),
  createdAt: z.string().describe('创建时间（YYYY-MM-DD HH:MM:SS）'),
});

const claimedRow = z.object({
  topic: z.string().describe('主题名'),
  topicKey: z.string().describe('主题键'),
  cwd: z.string().describe('主题绑定的工作目录；全局共享池为空串'),
  global: z.boolean().describe('主题没有绑定目录（全局共享池）'),
  id: z.int().describe('任务编号（主题内 seq）'),
  rowId: z.int().describe('全局行主键'),
  title: z.string().describe('正文首个 # 标题'),
  round: z.int().describe('第几轮'),
  claimedAt: z.string().describe('领取时间（YYYY-MM-DD HH:MM:SS）'),
  claimedBy: z.string().describe('领取方 key（旧数据为空串）'),
  claimedByName: z.string().describe('领取方名称（旧数据为空串）'),
});

const output = z.object({
  total: z.int().describe('命中的待领取总数（未截断）'),
  tasks: z.array(row),
  claimedTotal: z.int().describe('正在跑的任务总数（未截断）'),
  claimed: z.array(claimedRow).describe('正在跑的任务（按领取时间倒序，最多 20 条）'),
  text: z.string().describe('与 CLI 输出逐字一致的文本（外部消费方直接引用，不必自己拼一套行格式）'),
});

/** pending 的逐字文本：CLI 输出与出参 `text` 共用这一份实现。 */
export function renderPendingText(d: {
  total: number;
  tasks: Array<{
    ready: boolean;
    topic: string;
    topicKey: string;
    id: number;
    round: number;
    createdAt: string;
    cwd: string;
    title: string;
  }>;
  claimedTotal: number;
  claimed: Array<{
    topic: string;
    topicKey: string;
    id: number;
    round: number;
    claimedAt: string;
    claimedBy: string;
    claimedByName: string;
    title: string;
  }>;
}): string {
  const lines: string[] = [];
  if (!d.tasks.length) lines.push('（没有待领取任务）');
  else {
    // 截断只在给了 --limit 时发生；默认输出保持「一行一条任务」，方便按行解析。
    if (d.total > d.tasks.length) lines.push(`共 ${d.total} 条待领取，只显示前 ${d.tasks.length} 条`);
    for (const t of d.tasks) {
      lines.push(
        `${t.ready ? '可领' : '被挡'} ${t.topic}（${t.topicKey}） #${t.id} 第${t.round}轮 ${t.createdAt} ${t.cwd || '（全局池）'} · ${t.title}`,
      );
    }
  }
  const claimed = Array.isArray(d.claimed) ? d.claimed : [];
  if (claimed.length) {
    // 正在跑的任务单独一段：提醒「这些还没 done」，别只看 pending 就以为手上没活。
    lines.push('', `正在跑 ${d.claimedTotal} 条（先回执再领新的，别忘 localtask done）：`);
    for (const t of claimed) {
      const who = t.claimedByName || t.claimedBy || '未知';
      lines.push(
        `进行中 ${t.topic}（${t.topicKey}） #${t.id} 第${t.round}轮 领于 ${t.claimedAt || '—'} 由 ${who} · ${t.title}`,
      );
    }
    if (d.claimedTotal > claimed.length) lines.push(`（只显示最近 ${claimed.length} 条）`);
  }
  return lines.join('\n');
}

export class LocaltaskPendingAction extends ActionBase<typeof input> {
  @action({
    id: 'localtask.pending',
    cli: ['localtask', 'pending'],
    http: ['GET', '/api/localtasks/pending'],
    summary:
      '全部主题的待领取任务（一条 SQL）+ 正在跑的任务：每行带主题名 / 主题键 / cwd / 编号 / 标题 / 轮次 / 时间；--cwd 只看一个主题、--limit 只取前 N 条、--no-claimed 不带正在跑的',
    input,
    output,
    render: (d: any) => renderPendingText(d),
  })
  override async run(ctx: ActionInput<this['_input']>) {
    const r = listPendingTasks({ cwd: ctx.cwd, limit: ctx.limit ?? null });
    // claimed 默认带；--no-claimed / --claimed=false 只是不展示，查询照跑（一条 join 很便宜）。
    const off = ctx['no-claimed'] === true || ctx.claimed === false;
    const base = off ? { ...r, claimedTotal: 0, claimed: [] } : r;
    // text 与 CLI 输出同源：外部消费方（调度插件等）逐字取这段原文，不必自己拼行格式。
    return { ...base, text: renderPendingText(base) };
  }
}

// localtask.pending —— 一次拿到「全部主题的待领取任务 + 各自的主题与 cwd」。
//
// 给调度方用：一条 SQL join 任务与主题直接出结果，不走「加载全部主题的全部任务再过滤」。
// ready 不在这里重算 —— 服务层对查出来的行调用 isReadyToClaim，口径与 localtask tasks 一致。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { listPendingTasks } from '../service.js';

const input = z.object({
  cwd: z.string().optional().describe('只看一个主题（主题绑定的工作目录）；不给 = 全部主题'),
  limit: z.coerce.number().int().min(1).optional().describe('只取前 N 条（按输出顺序）；不给 = 全部'),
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

const output = z.object({
  total: z.int().describe('命中的待领取总数（未截断）'),
  tasks: z.array(row),
});

export class LocaltaskPendingAction extends ActionBase<typeof input> {
  @action({
    id: 'localtask.pending',
    cli: ['localtask', 'pending'],
    http: ['GET', '/api/localtasks/pending'],
    summary: '全部主题的待领取任务（一条 SQL）：每行带主题名 / 主题键 / cwd / 编号 / 标题 / 轮次 / 是否可领 / 创建时间；--cwd 只看一个主题、--limit 只取前 N 条',
    input,
    output,
    render: (d: any) => {
      if (!d.tasks.length) return '（没有待领取任务）';
      const lines = d.tasks.map(
        (t: any) =>
          `${t.ready ? '可领' : '被挡'} ${t.topic}（${t.topicKey}） #${t.id} 第${t.round}轮 ${t.createdAt} ${t.cwd || '（全局池）'} · ${t.title}`,
      );
      // 截断只在给了 --limit 时发生；默认输出保持「一行一条任务」，方便按行解析。
      if (d.total > d.tasks.length) lines.unshift(`共 ${d.total} 条待领取，只显示前 ${d.tasks.length} 条`);
      return lines.join('\n');
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return listPendingTasks({ cwd: ctx.cwd, limit: ctx.limit ?? null });
  }
}

// localtask.search —— 主题任务的关键字搜索（SQL 过滤 + 最新排序 + 取前 N 条）。
//
// 给 @ 引用面板用：只回轻量行，不拉整主题正文。与 localtask.tasks 的差别是
// 这里不做 ready 图计算、不构造完整 task view——搜索只需要编号/标题/状态。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { searchTopicTasks } from '../service.js';

const input = z.object({
  key: z.string().optional().describe('主题键（不给 --key 时用 --cwd 定位）'),
  cwd: z.string().optional().describe('主题绑定的工作目录'),
  q: z.string().optional().describe('关键字：空格分词 AND；正文模糊匹配，数字 token 同时匹配编号前缀；* 为通配'),
  status: z.string().optional().describe('只看某个状态：pending / claimed / done / cancelled / plan'),
  sort: z.enum(['latest', 'queue']).optional().describe('latest=按创建时间倒序（默认）；queue=按队列编号正序'),
  limit: z.coerce.number().int().min(1).max(100).optional().describe('最多返回几条（默认 20，上限 100）'),
});

const row = z.object({
  id: z.int().describe('任务编号（主题内 seq）'),
  rowId: z.int().describe('全局 tasks.id（nxkv://task/<id> 用）'),
  status: z.string(),
  title: z.string().describe('正文首个 # 标题（没有则首行，截 80 字）'),
  round: z.int(),
  board: z.string().describe('组任务标注（组队列 key；纯项目任务为空串）'),
  createdAt: z.string(),
});

const output = z.object({
  key: z.string(),
  name: z.string(),
  cwd: z.string(),
  total: z.int().describe('关键字命中的总条数（未截断）'),
  limit: z.int(),
  sort: z.enum(['latest', 'queue']),
  tasks: z.array(row),
});

export class LocaltaskSearchAction extends ActionBase<typeof input> {
  @action({
    id: 'localtask.search',
    cli: ['localtask', 'search'],
    http: ['GET', '/api/localtasks/search'],
    summary: '按关键字搜索一个主题的任务（SQL 过滤 + 最新排序 + 取前 N 条；只回轻量行，不拉整主题正文）',
    input,
    output,
    render: (d: any) => {
      const head = `${d.name}（${d.key}）· ${d.tasks.length}/${d.total} 条 · ${d.sort === 'latest' ? '最新优先' : '队列序'}`;
      const rows = d.tasks.map((t: any) => `  #${t.id} [${t.status}] 第${t.round}轮 ${t.title}`);
      return [head, ...rows].join('\n');
    },
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return searchTopicTasks(ctx);
  }
}
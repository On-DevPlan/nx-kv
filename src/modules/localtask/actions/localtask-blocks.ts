// localtask.blocks —— 任务正文的块索引（P3 评论锚的读路径）。
//
// 为什么单独一条而不是塞进 task JSON：块索引是**派生物**，跟着每次任务列表走
// 会把列表撑肥；只有「评论定位 / PM 编辑器挂载」这两个场合需要它。
// 块身份的语义见 src/shared/blocks/（reconcile 让 ID 跟内容走），
// 写路径在 tasksRepo.insertTask / updateTask（与正文同事务重算）。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import { notFound } from '../../../core/errors.js';
import { listBodyBlocks, replaceBodyBlocks } from '../../../core/attachmentdb/blocks.js';
import { openLocaltaskStore, topics as topicsRepo, tasks as tasksRepo } from '../infra/repo/index.js';
import { resolveTaskKey } from '../paths.js';
import { tx } from '../../../core/db/tx.js';
import { liveBodyBlocks, reconcileBlocks } from '../../../shared/blocks/index.js';

/** localtask.blocks 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  id: z.number().describe("任务编号"),
  cwd: z.string().optional(),
  key: z.string().optional(),
});

export class LocaltaskBlocksAction extends ActionBase<typeof input> {
  @action({
    id: 'localtask.blocks',
    cli: ['localtask', 'blocks'],
    http: ['GET', '/api/localtasks/blocks'],
    summary: '读一条任务正文的块索引（blockId/指纹/摘要）：评论「定位」跳转与 PM 编辑器挂载 savedIndex 用',
    args: ['id'],
    input,
    render: (d: any) => `#${d.id}：${d.blocks.length} 块`,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    const key = resolveTaskKey({ key: ctx.key, cwd: ctx.cwd });
    const t = topicsRepo.getTopic(key);
    if (!t) throw notFound('主题不存在: ' + key);
    const row = tasksRepo.getTaskRow(t.id, Number(ctx.id));
    if (!row) throw notFound('任务不存在: #' + Number(ctx.id));
    const bodyId = String(row.row.id);
    let blocks = listBodyBlocks(openLocaltaskStore(), 'task', bodyId);
    // 惰性补建：v26 建表无回填，存量正文在首次保存前没有索引行——此时划选评论造锚
    // 会因拿不到 blockId 安静退化成 quote-only（评论永不标注）。读端点顺手把派生物
    // 补上（按当前正文发号，与正文同真相可随时重建）；只读连接下失败不拦读路径。
    if (!blocks.length && String(row.task?.text ?? '').trim()) {
      try {
        const minted = reconcileBlocks([], liveBodyBlocks(String(row.task.text)));
        if (minted.length) {
          tx((conn) => replaceBodyBlocks(conn, 'task', bodyId, minted), { mode: 'IMMEDIATE' });
          blocks = minted;
        }
      } catch {
        /* 只读 / 并发冲突：退回空索引（锚安静退化，读路径不受影响） */
      }
    }
    return {
      id: Number(ctx.id),
      // taskId = tasks.id（权威身份；锚的 target.id 用它——seq 会随搬队列变）
      taskId: Number(row.row.id),
      blocks,
    };
  }
}

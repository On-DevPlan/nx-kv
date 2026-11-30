// 反馈引用块语法：独占一行的 `<nxkv.plugin.feedback task="12" round="2" kind="reopen"/>`
// → 一张「承接自 #12 · 第 1 轮」的引用卡。
//
// 为什么要这条规则：重构后正文里**只有**本轮反馈，历史靠这条自闭合标签指向父任务。
// 不加规则的话，渲染器会把它当普通文本转义成 `&lt;nxkv…/&gt;`（见 md-render 的
// angle-autolink 只认 https?/mailto），用户在任务页会看到一串裸露的尖括号。
//
// 卡片只讲「接的是谁」，不复述历史：历史正文在父任务里，点卡片按任务号跳过去
// （`data-task` 由上层点击处理读取）。
import type { BlockMatch, BlockRule } from '../types.js';
import { parseFeedbackRef, taskSeqOf } from '../../../../../../shared/feedback/envelope.js';

export const feedbackRefSyntax: BlockRule = {
  id: 'feedback-ref',
  // 与引用块（quote）同区间：先于段落兜底，且不与其他块级语法抢行首
  priority: 30,
  match(lines, i, ctx): BlockMatch | null {
    const ref = parseFeedbackRef(lines[i]);
    if (!ref) return null;
    const seq = taskSeqOf(ref.task);
    const round = ref.round > 1 ? ref.round - 1 : 0;
    const label = [
      seq ? `承接自 #${seq}` : '承接上一条任务',
      round ? `第 ${round} 轮` : '',
      ref.kind === 'comment' ? '批注' : '反馈',
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      html:
        `<div class="mdw-feedback-ref" data-task="${ctx.esc(ref.task)}" data-kind="${ref.kind}">` +
        `<span class="tag">历史</span><span class="label">${ctx.esc(label)}</span>` +
        '</div>',
      next: i + 1,
    };
  },
};

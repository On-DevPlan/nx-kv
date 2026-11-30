// 反馈链展开：把正文里的**父任务引用行**展开成交付用的 `<nxkv.plugin.feedback>` 块。
//
// 为什么放在 localtask 而不是 claim/assemble：展开要读库（父任务的标题 / 完成总结），
// 而 claim/assemble.ts 的边界是「不 import 任何业务模块」。所以由宿主取数层
// （claim/host.ts）在把 task 交给 assembleDelivery 之前展开一次，交付与预览共用
// 同一份文本——所见即所得。
//
// 展开口径（默认**不内联历史正文**）：
//   <nxkv.plugin.feedback task="12" round="2" kind="reopen">
//   父任务 #12 · 第 1 轮 · <父任务标题>
//   完成总结：<父任务 roundSummary 首段>
//   历史全文：localtask show --id 12
//   </nxkv.plugin.feedback>
//
// 不放全文的三个理由：正文体积与轮次解耦（不再 O(N²)）；父任务的 roundSummary 已经
// 是「上一轮做到哪」的浓缩；agent 本来就有 `localtask show --id` 能把全文取回来。
import {
  firstLineOf,
  parseFeedbackRef,
  taskKeyOf,
  taskSeqOf,
  type FeedbackRef,
} from '../../../shared/feedback/envelope.js';
import { openLocaltaskStore as openStore, topics as topicsRepo } from '../infra/repo/index.js';

/** 单个块里内联的完成总结上限（超出截断，提示去 show 取全文）。 */
const SUMMARY_MAX = 200;

/** 父任务定位结果（取不到时只留引用本身，不阻断交付）。 */
interface ParentInfo {
  title: string;
  summary: string;
  round: number;
}

function parentInfoOf(ref: FeedbackRef, topicKey: string): ParentInfo | null {
  const key = taskKeyOf(ref.task) || topicKey;
  const seq = taskSeqOf(ref.task);
  if (!key || !seq) return null;
  try {
    const topic = topicsRepo.getTopic(key);
    const row = topic?.tasks?.find((x: any) => Number(x.id) === seq);
    if (!row) return null;
    return {
      title: firstLineOf(row.text),
      summary: String(row.roundSummary || '').trim(),
      round: (Number(row.reopenCount) || 0) + 1,
    };
  } catch {
    return null;
  }
}

/** 一个引用 → 一个交付块（取不到父任务时块仍出，只少标题与总结）。 */
function renderBlock(ref: FeedbackRef, topicKey: string): string {
  const seq = taskSeqOf(ref.task);
  const parent = parentInfoOf(ref, topicKey);
  const round = parent?.round || (ref.round > 1 ? ref.round - 1 : 0);
  const head = [`父任务 #${seq}`, round ? `第 ${round} 轮` : '', parent?.title || '']
    .filter(Boolean)
    .join(' · ');
  const body: string[] = [head];
  if (parent?.summary) {
    const oneLine = parent.summary.replace(/\s*\n+\s*/g, ' ').trim();
    body.push(`完成总结：${oneLine.length > SUMMARY_MAX ? `${oneLine.slice(0, SUMMARY_MAX)}…` : oneLine}`);
  }
  body.push(`历史全文：localtask show --id ${seq}`);
  return `<nxkv.plugin.feedback task="${ref.task}" round="${ref.round || 0}" kind="${ref.kind}">\n${body.join('\n')}\n</nxkv.plugin.feedback>`;
}

/**
 * 展开正文里的所有父任务引用行。
 *
 * 无引用行（首轮任务 / 已迁移的口径）→ 原样返回，零影响。
 * 整条链只在**当前这一跳**展开：父任务的历史由父任务自己的引用行表达，不需要在
 * 这里递归——递归会把历史重新变成长文本，等于绕回拷贝。
 */
export function expandFeedbackChain(text: unknown, topicKey: string): string {
  const src = String(text ?? '');
  if (!src) return src;
  const lines = src.split('\n');
  if (!lines.some((l) => parseFeedbackRef(l))) return src;
  openStore();
  return lines
    .map((line) => {
      const ref = parseFeedbackRef(line);
      return ref ? renderBlock(ref, topicKey) : line;
    })
    .join('\n');
}

// shared/delivery-text.ts —— 交付载荷的人读正文（**唯一出处**）。
// 同构纯函数：CLI 与面板、claim 与 localtask 共用同一份排版——所见即所得。
//
// 谁会用到：
//   - CLI `localtask get` 的人读输出（localtask/action-render.ts 的 renderWait）
//   - CLI `localtask preview` 与面板「预览提示词」（claim/preview.ts）
//
// 为什么单独抽出来：预览的全部价值在于「所见即所得」——如果面板自己拼一遍排版，
// 迟早与 CLI 漂移，用户看到的就不是 agent 收到的那一份。同一份代码 = 同一份文本。
//
// 排版口径：instruction 自包含正文（模板含 {{task.text}}，服务端给出 coversBody）
// 时直接替掉正文块（否则正文会出现两遍）；否则「正文 + ── 收尾指令 ──」两段。
// 正文**不再重排**：反馈信封把「本轮在前、历史靠引用」固化进正文本身（存储形态 =
// 交付形态），交付期只做缩进。#157 的 reorderRoundsForDelivery 已随重构删除。

/** 交付载荷（取任务/等待返回值里与人读排版相关的部分） */
export interface DeliveryPayload {
  task?: { text?: string } | null;
  instruction?: string;
  coversBody?: boolean;
  [k: string]: any;
}

export function deliveryBodyText(r: DeliveryPayload | null | undefined): string {
  const indent = (s: unknown): string => String(s).replace(/\n/g, '\n  ');
  const taskText = (r && r.task && r.task.text) || '';
  if (r && r.instruction && r.coversBody) return `  ${indent(r.instruction)}`;
  const body = `  ${indent(taskText)}`;
  return r && r.instruction ? `${body}\n  ── 收尾指令 ──\n  ${indent(r.instruction)}` : body;
}

/** 去缩进版本（面板 <pre> 用；CLI 保留两格缩进贴合既有输出）。 */
export function deliveryPlainText(r: DeliveryPayload | null | undefined): string {
  return deliveryBodyText(r).replace(/^ {2}/gm, '');
}

// 评论的**编辑面板**启动器（#104）。
//
// 用户口径：评论不该是浮层里的一个输入框弹窗，而要**新开一块 md 编辑页面**——
// 顶部带引用信息（被评论的那段话），下面是完整的 md 编辑器。
//
// 2026-11-30：反馈已做成插件（packages/plugin-feedback，占任务页 dock 槽位），
// 这里只剩「划选评论」这一种用法——它必须贴着正文选区，属于宿主编辑器的一部分。
//
// 面板要回调任务页的提交逻辑（评论 = 就地回写原任务），
// 但那套逻辑带着会话状态（doc / topic / taskRow / 草稿判定），搬不动，也不该
// 复制一份——于是用**模块级登记表**：启动时登记 token → 回调，面板按 token
// 取回；面板提交或关闭后销号（否则登记表随开关面板无限增长）。
import { openPanel, currentMainPanel } from '../../../workspace.js';
import type { Model } from 'flexlayout-react';
import type { PanelSpec } from '../../../types.js';
import type { Attachment } from '../attachments/attach-common.js';

/** 原文定位（点引用区在右侧并排打开原文时用）。 */
export interface ComposerSrc {
  dirKey?: string;
  task?: number | string;
  name?: string;
  [k: string]: any;
}

/** 提交给任务页的载荷（评论 = 回写本任务）。 */
export interface ComposerSubmitPayload {
  text: string;
  attachments: Attachment[];
  inserts: string;
}

/** 登记表里的一条：两个回调 + 主区**来源面板**（关掉评论页要放回去）。 */
export interface ComposerHandler {
  onSubmit: ((p: ComposerSubmitPayload) => Promise<void> | void) | null;
  onFiles: ((files: File[]) => Promise<void> | void) | null;
  prev: PanelSpec | null;
}

/** openComposer 的入参。 */
export interface ComposerSpec {
  quote?: string;
  src?: ComposerSrc | null;
  onSubmit?: ((p: ComposerSubmitPayload) => Promise<void> | void) | null;
  onFiles?: ((files: File[]) => Promise<void> | void) | null;
}

const handlers = new Map<string, ComposerHandler>();

/**
 * 打开评论编辑面板。
 * @param {object} model 工作区模型
 * @param {object} spec
 *   - quote: 引用的那段话（页面里的引用段）
 *   - src: 原文定位（{dirKey, task, name}）——点引用区在右侧并排打开原文（#107）
 *   - onSubmit(payload): 提交回调（{text, attachments, inserts}）
 *   - onFiles(files): 附件通道（面板默认自带，可覆盖）
 * @returns {string|null} token（面板按它取回回调）
 */
export function openComposer(model: Model | null | undefined, spec: ComposerSpec = {}) {
  if (!model) return null;
  const { quote = '', src = null, onSubmit = null, onFiles = null } = spec;
  const token = 'cmp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // 记住主区**来源面板**（主区是单面板位：这块评论页会把任务页顶掉，
  // 关掉它必须把任务页放回去，否则主区空掉只剩侧边栏——#106 验收反馈）
  const prev = currentMainPanel(model);
  handlers.set(token, { onSubmit, onFiles, prev });
  openPanel(model, {
    component: 'compose',
    name: '评论',
    config: { token, quote, src },
    location: 'center',
  });
  return token;
}

/**
 * 关闭 / 提交后的收尾：销号 + 把**来源面板**放回主区。
 *
 * 放回用 openPanel：主区分支是「先加后清」（加新的 → 清别的），所以主区
 * 不会出现空 tabset 被 FlexLayout 自动删掉的空窗（#106）。
 * 主区若已经是别的面板（例如反馈提交后自动打开了新任务页）→ 不抢。
 */
export function restoreComposerSource(model: Model | null | undefined, token: string) {
  const h = handlers.get(token);
  handlers.delete(token);
  if (!h || !h.prev || !model) return null;
  const cur = currentMainPanel(model);
  if (cur && cur.component !== 'compose') return null;
  return openPanel(model, h.prev);
}

/** 面板侧取回登记的回调（token 失效/已销号时返回 null） */
export function composerOf(token: string) {
  return handlers.get(token) || null;
}

// 任务预览 Hover Card（#297）：鼠标在面板里的任务行上停住 → 浮出一张卡片，
// 直接给「这条任务到底讲什么」：标题 + 正文摘要 + 状态/轮次/时间，省掉点进去再退出来。
//
// 三条硬约束：
//   1. 只是**读**——卡片不吃 hover 计时器，鼠标挪进卡片时由宿主取消关闭（onEnter/onLeave）；
//   2. 数据是快照（TaskPreview），不在卡片里解析 markdown、不拉附件；
//   3. 位置相对**行**算：默认放行右侧，右侧放不下翻到左侧，两侧都放不下就落到行下方。
import type { RefObject } from 'react';
import type { TaskPreview } from './vsc-crumbs-model.js';
import './task-hover-card.css';

export interface HoverRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 卡片宽度（正文按 12px 排，这个宽度一行约 26 个汉字）。 */
const CARD_W = 340;
/** 与行的间距 / 视口安全边距。 */
const GAP = 8;
const EDGE = 8;
/** 估算高度上限（实际由 CSS max-height 兜住），用于纵向夹取。 */
const CARD_H = 320;

export interface TaskHoverCardProps {
  /** 触发行在视口里的位置 */
  anchor: HoverRect;
  preview: TaskPreview;
  /** 目录名（卡片右上角标识「这条任务属于哪个队列」） */
  dirName?: string;
  /** 鼠标进入卡片：宿主取消「离开行 → 关卡片」的计时 */
  onEnter: () => void;
  onLeave: () => void;
  /** 点卡片：打开这条任务（与点行同一条路） */
  onOpen?: () => void;
  cardRef?: RefObject<HTMLDivElement | null>;
}

/** `2026-11-29 15:20:02` → `11-29 15:20`（卡片上只到分钟）。 */
function stamp(v: string): string {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[2]}-${m[3]} ${m[4]}:${m[5]}` : String(v || '');
}

export default function TaskHoverCard({
  anchor,
  preview,
  dirName,
  onEnter,
  onLeave,
  onOpen,
  cardRef,
}: TaskHoverCardProps) {
  // 位置优先级：行右侧 → 行左侧 → 行下方。
  // 整行很宽（任务列表的行，不是下拉面板里的窄条目）时直接走「下方」，否则卡片会飞到
  // 侧栏或屏幕外——宽行的左右都腾不出 340px。
  const wideRow = anchor.right - anchor.left > 520;
  const candRight = anchor.right + GAP;
  const candLeft = anchor.left - CARD_W - GAP;
  const rightFits = !wideRow && candRight + CARD_W + EDGE <= window.innerWidth;
  const leftFits = !wideRow && candLeft >= EDGE;
  const below = !rightFits && !leftFits;
  const clampX = (x: number) => Math.max(EDGE, Math.min(x, window.innerWidth - CARD_W - EDGE));
  const left = rightFits ? candRight : leftFits ? candLeft : clampX(anchor.left);
  const maxTop = Math.max(EDGE, window.innerHeight - CARD_H - EDGE);
  const top = below ? Math.min(anchor.bottom + GAP, maxTop) : Math.max(EDGE, Math.min(anchor.top - 2, maxTop));

  const created = stamp(preview.createdAt);
  const done = stamp(preview.doneAt);

  return (
    <div
      className="vsc-hc"
      style={{ left, top, width: CARD_W }}
      role="tooltip"
      ref={cardRef}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={onOpen}
      title={onOpen ? '点击打开这条任务' : undefined}
    >
      <div className="vsc-hc-head">
        <span className="vsc-hc-id">#{preview.id}</span>
        <span className={'vsc-hc-st is-' + (preview.status || 'unknown')}>{preview.statusLabel}</span>
        {preview.round > 1 ? <span className="vsc-hc-round">第 {preview.round} 轮</span> : null}
        {dirName ? <span className="vsc-hc-dir">{dirName}</span> : null}
      </div>
      {preview.title ? <div className="vsc-hc-title">{preview.title}</div> : null}
      <div className="vsc-hc-body">{preview.excerpt || '（这条任务没有正文）'}</div>
      <div className="vsc-hc-foot">
        {created ? <span>创建 {created}</span> : null}
        {done ? <span>完成 {done}</span> : null}
        {preview.images ? <span>图 {preview.images}</span> : null}
        {onOpen ? <span className="vsc-hc-more">点开看全文</span> : null}
      </div>
    </div>
  );
}

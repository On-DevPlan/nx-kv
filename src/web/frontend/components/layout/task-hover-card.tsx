// 任务预览 Hover Card（#297）：鼠标在任务行上停住 → 浮出一张卡片，
// 直接给「这条任务到底讲什么」，省掉点进去再退出来。
//
// 四条硬约束：
//   1. 只是**读**——卡片不吃 hover 计时器，鼠标挪进卡片时由宿主取消关闭（onEnter/onLeave）；
//   2. 数据是快照（TaskPreview），不在卡片里解析 markdown、不拉附件；
//   3. 位置相对**行**算：默认放行右侧，放不下翻到左侧，两侧都放不下落到行下方；
//   4. 正文区**自己滚**（#298）：卡片封顶高度、正文区 overflow-y:auto，滚到底不把页面带走
//      （overscroll-behavior:contain），滚卡片也不算「页面滚动」。
//
// **所有任务预览共用这一份**：面包屑下拉、任务列表行、侧栏任务子行都走
// `useTaskHoverPreview()` + `<TaskHoverCard>`，别各自再写一遍计时器与版面。
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { TaskPreview } from './vsc-crumbs-model.js';
import { ScrollArea } from '../scroll/index.js';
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
/**
 * #303：宽行（任务列表）下方卡片要避开左侧交互列（拖把 + 勾选框）。
 * 否则鼠标从上一行标题挪下来时卡片正好盖住下一行勾选框，批量勾选点不中。
 */
const WIDE_ROW_OFFSET = 180;
/** 卡片最高占视口的多少 / 绝对上限：两个都算进纵向夹取，样式里用同一个值。 */
const CARD_VH = 0.7;
const CARD_H_MAX = 460;
/** 停在行上多久才浮出 / 离开后多久收起（给鼠标挪进卡片的时间）。 */
const OPEN_DELAY = 320;
const CLOSE_DELAY = 140;

/** 一次预览的定位锚：`key` 是业务身份（任务号 / 行键），内容由宿主按它现取。 */
export interface HoverState {
  key: string;
  rect: HoverRect;
}

export interface HoverOptions {
  /** 目录名（卡片右上角标识「这条任务属于哪个队列」） */
  dirName?: string;
  /** false = 这行没有可预览的内容（例如没正文的草稿），别起表 */
  enabled?: boolean;
}

/**
 * 任务行 hover → 预览卡的共用逻辑（#297/#298）。
 *
 * 三个宿主的差别只在「按 key 怎么取到 preview」，取数与渲染都留在宿主里；
 * 计时、离开延迟、滚动关闭（含**忽略卡片内部滚动**）都在这里，避免各处写偏。
 */
export function useTaskHoverPreview() {
  const [hover, setHover] = useState<HoverState | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const inTimer = useRef<number | null>(null);
  const outTimer = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (inTimer.current != null) {
      window.clearTimeout(inTimer.current);
      inTimer.current = null;
    }
    if (outTimer.current != null) {
      window.clearTimeout(outTimer.current);
      outTimer.current = null;
    }
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  /** 停在行上：起表（默认 320ms）；`enabled=false` 或没有锚点时什么都不做。 */
  const open = useCallback(
    (key: string, el: HTMLElement | null, opts: HoverOptions = {}) => {
      if (!el || opts.enabled === false) return;
      clearTimers();
      const r = el.getBoundingClientRect();
      const rect: HoverRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      inTimer.current = window.setTimeout(() => setHover({ key, rect }), OPEN_DELAY);
    },
    [clearTimers],
  );

  /** 离开行：延迟关（鼠标可能正挪进卡片）。 */
  const end = useCallback(() => {
    clearTimers();
    outTimer.current = window.setTimeout(() => setHover(null), CLOSE_DELAY);
  }, [clearTimers]);

  /** 鼠标进了卡片：取消这次关闭。 */
  const keep = useCallback(() => {
    if (outTimer.current != null) {
      window.clearTimeout(outTimer.current);
      outTimer.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearTimers();
    setHover(null);
  }, [clearTimers]);

  // 行一滚（含列表容器内滚，capture 兜住）卡片就贴错了行：直接关。
  // 但**卡片正文自己滚**不算——那正是「滚动看全文」，按 target 排除掉，
  // 否则读长任务时一滚卡片就没了。
  useEffect(() => {
    if (!hover) return undefined;
    const onScroll = (e: Event) => {
      const t = e.target as Node | null;
      const card = cardRef.current;
      if (t && card && (t === card || card.contains(t))) return;
      setHover(null);
    };
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [hover]);

  return { hover, open, end, keep, close, cardRef };
}

export interface TaskHoverCardProps {
  /** 触发行在视口里的位置 */
  anchor: HoverRect;
  preview: TaskPreview;
  /** 目录名（卡片右上角标识「这条任务属于哪个队列」） */
  dirName?: string;
  /** 鼠标进入卡片：宿主取消「离开行 → 关卡片」的计时 */
  onEnter: () => void;
  onLeave: () => void;
  /** 点标题行 / footer 的「打开任务」：与点行同一条路 */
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
  // 宽行走「下方」时整体右移，把行首的拖把 / 勾选列留空（#303）
  const left = rightFits ? candRight : leftFits ? candLeft : below ? clampX(anchor.left + WIDE_ROW_OFFSET) : clampX(anchor.left);
  // 高度上限与 CSS 用同一个数（内联 max-height）：卡片再长也整块落在视口里，
  // 纵向夹取才不会按旧估算（320）把底部顶出去。
  const capH = Math.min(window.innerHeight * CARD_VH, CARD_H_MAX);
  const maxTop = Math.max(EDGE, window.innerHeight - capH - EDGE);
  const top = below ? Math.min(anchor.bottom + GAP, maxTop) : Math.max(EDGE, Math.min(anchor.top - 2, maxTop));

  const created = stamp(preview.createdAt);
  const done = stamp(preview.doneAt);

  return (
    <div
      className="vsc-hc"
      style={{ left, top, width: CARD_W, maxHeight: capH }}
      role="dialog"
      aria-label={`任务 #${preview.id} 预览`}
      ref={cardRef}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      // 卡片是**任务行**的 DOM 子节点（列表行里）：卡内的点击不能冒泡到行上——
      // 否则「点正文选中一段话」会把任务打开。打开只走标题行 / 底部按钮。
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDragStart={(e) => e.stopPropagation()}
    >
      <div
        className={'vsc-hc-head' + (onOpen ? ' is-openable' : '')}
        onClick={onOpen}
        role={onOpen ? 'button' : undefined}
        tabIndex={onOpen ? -1 : undefined}
        title={onOpen ? '点击打开这条任务' : undefined}
      >
        <span className="vsc-hc-id">#{preview.id}</span>
        <span className={'vsc-hc-st is-' + (preview.status || 'unknown')}>{preview.statusLabel}</span>
        {preview.round > 1 ? <span className="vsc-hc-round">第 {preview.round} 轮</span> : null}
        {dirName ? <span className="vsc-hc-dir">{dirName}</span> : null}
      </div>
      {preview.title ? <div className="vsc-hc-title">{preview.title}</div> : null}
      {/* 正文区可滚：整篇正文都在这里，滚到底不会带动页面（overscroll-behavior），
          也不触发「滚动关卡片」（hook 里按 target 排除了卡片内部）。
          滚动容器走统一的 <ScrollArea>：滚动条平时透明、滚的时候才渐显。 */}
      <ScrollArea className="vsc-hc-body">{preview.excerpt || '（这条任务没有正文）'}</ScrollArea>
      <div className="vsc-hc-foot">
        {created ? <span>创建 {created}</span> : null}
        {done ? <span>完成 {done}</span> : null}
        {preview.images ? <span>图 {preview.images}</span> : null}
        {onOpen ? (
          <button type="button" className="vsc-hc-open" onClick={onOpen}>
            打开任务 ›
          </button>
        ) : null}
      </div>
    </div>
  );
}

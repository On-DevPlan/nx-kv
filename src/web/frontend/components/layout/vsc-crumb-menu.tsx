// 面包屑下拉面板（#294 / #295）：**在一列面板内部树形展开**，不再弹第二层浮层。
//
// 结构对齐 VS Code 的资源管理器 / 大纲：
//   · 面板只有一列（宽度 CRUMB_MENU_W），列出该段的同级；
//   · 带任务的**目录行**，行首有展开箭头「›」，点它（或键盘激活）在原位展开——
//     该目录队列的任务缩进列在下面（#id + 状态），再点收起；
//   · 点行的其余部分是「跳过去」（目录页 / 命名空间切换 / 任务页），与展开互不干扰。
//
// 为什么不用右侧浮层（#295 用户反馈）：鼠标一挪就换内容、位置乱跳，且两列并排看着像两个弹窗。
// 展开状态按**业务 key**（topicKey / hash）记，不按下标——数据每 15s 刷新会重建 siblings 数组，
// 按下标记会让展开项错位、按对象判等会自己收起（vsc-crumbs.tsx 也按段类型记面板）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import { useDismiss } from '../popup/dismiss.js';
import TaskHoverCard from './task-hover-card.jsx';
import type { HoverRect } from './task-hover-card.jsx';
import { taskCopyPayload } from './vsc-crumbs-model.js';
import type { VscSibling } from './vsc-crumbs-model.js';

/** 面板宽度（单列，含子层缩进）；比 #259 的 150 宽——长目录名 + 子任务行都截不短。 */
export const CRUMB_MENU_W = 300;
/** 面板与触发段的间距（视觉上「贴住」但不相连）。 */
const GAP = 6;
/** 视口安全边距。 */
const EDGE = 8;

export interface CrumbAnchor {
  left: number;
  bottom: number;
}

export interface VscCrumbMenuProps {
  /** 触发段的位置（按钮的 client rect：left / bottom） */
  anchor: CrumbAnchor;
  /** 面板标题（段名，如组名 / 目录名） */
  title: string;
  items: VscSibling[];
  /** 复制偏好：raw = 路径 + 任务号；prompt = CLI 指令块 */
  style: 'raw' | 'prompt';
  /** 一级项点击（父组件决定：切命名空间 / 跳目录 / 跳任务） */
  onPick: (s: VscSibling) => void;
  /** 展开出的任务条目点击（落该目录的任务页） */
  onPickChild: (parent: VscSibling, child: VscSibling) => void;
  onCopy: (text: string, toast: string) => void;
  /** 只有**当前队列**的任务能旁路预览原文（别的目录要先把页面切过去） */
  onPreviewTask?: ((taskId: string) => void) | null;
  /** 当前队列 key：决定任务行要不要亮「预览」 */
  currentTopicKey: string;
  onClose: () => void;
}

/** 一行的稳定身份：优先业务 key（topicKey），退回 hash / nsId，最后才用下标。 */
function rowKeyOf(s: VscSibling, i: number): string {
  return s.topicKey || s.hash || s.nsId || s.taskId || 'row-' + i;
}

/** 预览卡的查找键：**队列 + 任务号**（跨目录同名任务号不会串）。 */
function taskKeyOf(s: VscSibling): string {
  return s.taskId ? (s.topicKey || '') + '|' + s.taskId : '';
}

/**
 * 按预览卡键找回当前行（含展开出的子行）——卡片内容始终从**当前 items** 现取，
 * 15s 刷新重建数组后卡片不会指到旧对象上。
 */
function findTaskRow(items: VscSibling[], key: string): { item: VscSibling; parent?: VscSibling } | null {
  for (const it of items) {
    if (it.taskId && taskKeyOf(it) === key) return { item: it };
    for (const c of it.children || []) {
      if (c.taskId && taskKeyOf(c) === key) return { item: c, parent: it };
    }
  }
  return null;
}

/** 行尾操作：复制（+ 仅当前队列可用的预览）。 */
function RowActions({
  s,
  style,
  currentTopicKey,
  onCopy,
  onPreviewTask,
}: {
  s: VscSibling;
  style: 'raw' | 'prompt';
  currentTopicKey: string;
  onCopy: (text: string, toast: string) => void;
  onPreviewTask?: ((taskId: string) => void) | null;
}) {
  if (!s.taskId) return null;
  const previewable = !!onPreviewTask && s.topicKey === currentTopicKey;
  return (
    <>
      <span
        role="button"
        title={style === 'prompt' ? '复制该任务的访问提示词' : '复制该任务的路径 + 任务号'}
        onClick={(e) => {
          e.stopPropagation();
          onCopy(
            taskCopyPayload(s.cwd || '', s.dirName || '', s.taskId || '', style),
            style === 'prompt' ? '已复制访问提示词' : '已复制路径'
          );
        }}
      >
        <Icon name="copy" size={12} />
      </span>
      {previewable ? (
        <span
          role="button"
          title="预览原文（旁路打开）"
          onClick={(e) => {
            e.stopPropagation();
            onPreviewTask?.(s.taskId || '');
          }}
        >
          <Icon name="eye" size={12} />
        </span>
      ) : null}
    </>
  );
}

export default function VscCrumbMenu({
  anchor,
  title,
  items,
  style,
  onPick,
  onPickChild,
  onCopy,
  onPreviewTask,
  currentTopicKey,
  onClose,
}: VscCrumbMenuProps) {
  // 展开中的目录（业务 key 列表）——可同时展开多个，便于并排比较两个目录的任务
  const [open, setOpen] = useState<string[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // #297 预览卡：停在任务行上 320ms 出卡片；离开行后留 140ms 让鼠标挪进卡片
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<{ key: string; rect: HoverRect } | null>(null);
  const hoverIn = useRef<number | null>(null);
  const hoverOut = useRef<number | null>(null);

  const clearHoverTimers = useCallback(() => {
    if (hoverIn.current != null) {
      window.clearTimeout(hoverIn.current);
      hoverIn.current = null;
    }
    if (hoverOut.current != null) {
      window.clearTimeout(hoverOut.current);
      hoverOut.current = null;
    }
  }, []);
  useEffect(() => clearHoverTimers, [clearHoverTimers]);

  const isInside = useCallback(
    (e: MouseEvent) =>
      (!!boxRef.current && boxRef.current.contains(e.target as Node)) ||
      (!!cardRef.current && cardRef.current.contains(e.target as Node)),
    []
  );
  useDismiss({ onDismiss: onClose, capture: true, stopProp: true, isInside });

  // 位置：贴被点段下方，左右夹在视口内
  const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - CRUMB_MENU_W - EDGE));
  const top = Math.max(EDGE, anchor.bottom + GAP);

  // 打开即把焦点交给首行：↑/↓ 才有落点（Esc 仍由 useDismiss 收，回车选当前行）
  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, []);

  // 清单换了（15s 刷新会重建数组）：只剔除**已经不存在的目录**，别整体重置
  useEffect(() => {
    setOpen((cur) => {
      if (!cur.length) return cur;
      const alive = new Set(items.map((s, i) => rowKeyOf(s, i)));
      const next = cur.filter((k) => alive.has(k));
      return next.length === cur.length ? cur : next;
    });
  }, [items]);

  const toggle = (key: string) =>
    setOpen((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : cur.concat(key)));

  /** 停在任务行上 → 起表（没预览数据 / 不是任务行就不起）。 */
  const startHover = (s: VscSibling, el: HTMLElement | null) => {
    if (!el || !s.taskId || !s.preview) return;
    clearHoverTimers();
    const r = el.getBoundingClientRect();
    const rect: HoverRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    const key = taskKeyOf(s);
    hoverIn.current = window.setTimeout(() => setHover({ key, rect }), 320);
  };

  /** 离开任务行 → 延迟关（给鼠标挪进卡片的时间；卡片 onEnter 会取消这次关闭）。 */
  const endHover = () => {
    clearHoverTimers();
    hoverOut.current = window.setTimeout(() => setHover(null), 140);
  };

  const keepHover = () => {
    if (hoverOut.current != null) {
      window.clearTimeout(hoverOut.current);
      hoverOut.current = null;
    }
  };

  const hoverHit = hover ? findTaskRow(items, hover.key) : null;

  // ↑/↓ 在面板内换焦点（含展开出的子行）——VS Code 下拉的键盘手感；展开/收起用 ←/→ 或回车
  const moveFocus = (e: { key: string; preventDefault: () => void }) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = Array.from(boxRef.current ? boxRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]') : []);
    if (!rows.length) return;
    e.preventDefault();
    const cur = rows.indexOf(document.activeElement as HTMLElement);
    const i = e.key === 'ArrowDown' ? Math.min(rows.length - 1, cur + 1) : Math.max(0, cur - 1);
    rows[i]?.focus();
  };

  return (
    <>
    <div
      className="pp-menu vsc-menu"
      style={{ left, top, width: CRUMB_MENU_W }}
      ref={boxRef}
      role="menu"
      aria-label={title}
      onKeyDown={moveFocus}
      onScroll={() => setHover(null)}
    >
      <div className="pp-menu-heading vsc-menu-head">
        <span className="vsc-menu-title">{title}</span>
        {items.some((s) => s.children && s.children.length) ? (
          <span className="vsc-menu-count">点 › 展开目录任务</span>
        ) : null}
      </div>
      {items.length === 0 ? (
        <div className="pp-menu-item is-empty">（没有同级）</div>
      ) : (
        items.map((s, i) => {
          const key = rowKeyOf(s, i);
          const kids = s.children || [];
          const isOpen = open.includes(key) && kids.length > 0;
          return (
            <div className="vsc-tree" key={key}>
              <div
                className={'pp-menu-item vsc-menu-row' + (isOpen ? ' is-open' : '')}
                role="menuitem"
                tabIndex={0}
                title={s.label + (s.note || '') + (kids.length ? `（${kids.length} 条任务，点 › 展开）` : '')}
                onClick={() => onPick(s)}
                onMouseEnter={(e) => startHover(s, e.currentTarget)}
                onMouseLeave={() => { if (s.taskId) endHover(); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPick(s);
                  } else if (kids.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
                    e.preventDefault();
                    setOpen((cur) =>
                      e.key === 'ArrowRight'
                        ? cur.includes(key) ? cur : cur.concat(key)
                        : cur.includes(key) ? cur.filter((k) => k !== key) : cur
                    );
                  }
                }}
              >
                {kids.length ? (
                  <span
                    role="button"
                    className={'vsc-menu-twisty' + (isOpen ? ' is-open' : '')}
                    title={isOpen ? `收起「${s.label}」的任务` : `展开「${s.label}」的任务`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(key);
                    }}
                  >
                    <span className="vsc-menu-caret" aria-hidden>
                      ›
                    </span>
                  </span>
                ) : (
                  <span className="vsc-menu-twisty is-leaf" aria-hidden />
                )}
                {s.iconName ? (
                  <span className="pp-menu-item-ico">
                    <Icon name={s.iconName} size={12} />
                  </span>
                ) : null}
                <span className="vsc-menu-label">{s.label}</span>
                {s.note ? <span className="vsc-menu-note">{s.note}</span> : null}
                {kids.length ? <span className="vsc-menu-count vsc-menu-num">{kids.length}</span> : null}
                <span className="pp-menu-acts">
                  <RowActions
                    s={s}
                    style={style}
                    currentTopicKey={currentTopicKey}
                    onCopy={onCopy}
                    onPreviewTask={onPreviewTask}
                  />
                </span>
              </div>
              {isOpen ? (
                <div className="vsc-tree-kids" role="group" aria-label={s.label + ' 的任务'}>
                  {kids.map((c, j) => (
                    <div
                      key={c.hash + j}
                      className="pp-menu-item vsc-menu-row is-child"
                      role="menuitem"
                      tabIndex={0}
                      title={c.label + (c.note || '')}
                      onClick={() => onPickChild(s, c)}
                      onMouseEnter={(e) => startHover(c, e.currentTarget)}
                      onMouseLeave={() => endHover()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPickChild(s, c);
                        }
                      }}
                    >
                      <span className="vsc-menu-label">{c.label}</span>
                      <span className="pp-menu-acts">
                        <RowActions
                          s={c}
                          style={style}
                          currentTopicKey={currentTopicKey}
                          onCopy={onCopy}
                          onPreviewTask={onPreviewTask}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </div>
    {/* #297：任务行 hover 320ms 浮出的预览卡——内容按「队列+任务号」从当前 items 现取 */}
    {hover && hoverHit && hoverHit.item.preview ? (
      <TaskHoverCard
        anchor={hover.rect}
        preview={hoverHit.item.preview}
        dirName={hoverHit.item.dirName}
        cardRef={cardRef}
        onEnter={keepHover}
        onLeave={() => setHover(null)}
        onOpen={() => {
          const { item, parent } = hoverHit;
          setHover(null);
          if (parent) onPickChild(parent, item);
          else onPick(item);
        }}
      />
    ) : null}
    </>
  );
}

// 面包屑下拉面板（#294）：两列结构，对齐 VS Code 的面包屑下拉。
//
// 第一列 = 该段的同级清单（段名当标题）。带 children 的**目录项**右侧有「›」，
// hover 就在右邻展开第二列——该目录队列里的任务（#id + 状态），点击落该任务页。
// 这是 #294 的核心诉求：「展开对应的目录，显示对应目录下的 topic 任务」。
//
// 位置上：贴在**被点的段**下方（不再跟着鼠标坐标），两列都按视口夹取；
// 第二列右侧放不下时翻到左侧。宽度比 #259 的 150 宽一档（224 / 248），
// 并沿用 .pp-menu 的内滚上限（长清单不顶出视口）。
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../icons.jsx';
import { useDismiss } from '../popup/dismiss.js';
import { taskCopyPayload } from './vsc-crumbs-model.js';
import type { VscSibling } from './vsc-crumbs-model.js';

/** 第一列宽度（同级清单）；#294 验收：150 太窄，长目录名全被截断。 */
export const CRUMB_MENU_W = 224;
/** 第二列宽度（目录展开出的任务清单）——比第一列再宽一点，容得下「#269（已完成）」。 */
export const CRUMB_SUB_W = 248;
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
  /** 第二列（目录展开出的任务）点击 */
  onPickChild: (parent: VscSibling, child: VscSibling) => void;
  onCopy: (text: string, toast: string) => void;
  /** 只有**当前队列**的任务能旁路预览原文（别的目录要先把页面切过去） */
  onPreviewTask?: ((taskId: string) => void) | null;
  /** 当前队列 key：决定第二列要不要亮「预览」 */
  currentTopicKey: string;
  onClose: () => void;
}

/** 一行的行尾操作：复制（+ 仅当前队列可用的预览）。 */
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
  // 展开的目录项：i = 第一列下标，top = 该行在视口里的顶边（第二列与它对齐）
  const [open, setOpen] = useState<{ i: number; top: number } | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);

  const isInside = useCallback(
    (e: MouseEvent) =>
      (mainRef.current && mainRef.current.contains(e.target as Node)) ||
      (subRef.current && subRef.current.contains(e.target as Node)),
    []
  );
  useDismiss({ onDismiss: onClose, capture: true, stopProp: true, isInside });

  // 位置：贴被点段下方，左右都夹在视口内
  const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - CRUMB_MENU_W - EDGE));
  const top = Math.max(EDGE, anchor.bottom + GAP);

  const active = open ? items[open.i] : null;
  const kids = active && active.children ? active.children : [];
  // 第二列：优先放右侧；右侧放不下就翻到左侧（面板本身也可能被顶到视口外）
  const subLeft =
    left + CRUMB_MENU_W + 2 + CRUMB_SUB_W + EDGE <= window.innerWidth
      ? left + CRUMB_MENU_W + 2
      : Math.max(EDGE, left - CRUMB_SUB_W - 2);
  const subTop = open ? Math.max(EDGE, Math.min(open.top, window.innerHeight - 220)) : top;

  // 清单换了（数据每 15s 刷新一次会重建数组）不该把展开状态清掉：
  // 只在该下标的目录项已经没有 children 时才收起第二列。
  useEffect(() => {
    setOpen((cur) => {
      if (!cur) return cur;
      const it = items[cur.i];
      return it && it.children && it.children.length ? cur : null;
    });
  }, [items]);

  return (
    <>
      <div className="pp-menu vsc-menu" style={{ left, top, width: CRUMB_MENU_W }} ref={mainRef} role="menu">
        <div className="pp-menu-heading vsc-menu-head">{title}</div>
        {items.length === 0 ? (
          <div className="pp-menu-item is-empty">（没有同级）</div>
        ) : (
          items.map((s, i) => {
            const hasKids = !!(s.children && s.children.length);
            return (
              <button
                key={(s.nsId || '') + s.hash + s.label + i}
                type="button"
                role="menuitem"
                className={'pp-menu-item vsc-menu-row' + (open && open.i === i ? ' is-open' : '')}
                title={s.label + (s.note ? s.note : '') + (hasKids ? '（悬停展开该目录的任务）' : '')}
                onMouseEnter={(e) => {
                  if (!hasKids) { setOpen(null); return; }
                  const r = e.currentTarget.getBoundingClientRect();
                  setOpen({ i, top: r.top });
                }}
                onFocus={(e) => {
                  if (!hasKids) { setOpen(null); return; }
                  const r = e.currentTarget.getBoundingClientRect();
                  setOpen({ i, top: r.top });
                }}
                onClick={() => onPick(s)}
              >
                {s.iconName ? <span className="pp-menu-item-ico"><Icon name={s.iconName} size={12} /></span> : null}
                <span className="vsc-menu-label">{s.label}</span>
                {s.note ? <span className="vsc-menu-note">{s.note}</span> : null}
                {hasKids ? (
                  <span className="vsc-menu-caret" aria-hidden>
                    ›
                  </span>
                ) : null}
                <span className="pp-menu-acts">
                  <RowActions
                    s={s}
                    style={style}
                    currentTopicKey={currentTopicKey}
                    onCopy={onCopy}
                    onPreviewTask={onPreviewTask}
                  />
                </span>
              </button>
            );
          })
        )}
      </div>
      {active && (
        <div className="pp-menu vsc-menu is-sub" style={{ left: subLeft, top: subTop, width: CRUMB_SUB_W }} ref={subRef} role="menu">
          <div className="pp-menu-heading vsc-menu-head">
            {active.label}
            <span className="vsc-menu-count">{kids.length ? kids.length + ' 条任务' : '无任务'}</span>
          </div>
          {kids.length === 0 ? (
            <div className="pp-menu-item is-empty">（该目录还没有任务）</div>
          ) : (
            kids.map((c, j) => (
              <button
                key={c.hash + j}
                type="button"
                role="menuitem"
                className="pp-menu-item vsc-menu-row"
                title={c.label + (c.note || '')}
                onClick={() => onPickChild(active, c)}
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
              </button>
            ))
          )}
        </div>
      )}
    </>
  );
}

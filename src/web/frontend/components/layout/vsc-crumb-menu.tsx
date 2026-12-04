// 面包屑下拉面板（#294 / #295 / #302）：**在一列面板内部树形展开**，不再弹第二层浮层。
//
// 结构对齐 VS Code 的资源管理器 / 大纲：
//   · 面板只有一列（宽度 CRUMB_MENU_W），列出该段的同级；
//   · 带下级的行，行首有展开箭头「›」，点它（或键盘激活）在原位展开——**逐层**：
//     组 / 队列 → 该条 topic 的任务（#id + 状态）；再点收起；
//   · 点行的其余部分是「跳过去」（组页 / 队列页 / 任务页 / 命名空间切换），与展开互不干扰；
//     容器行（多队列仓库、没有落点的行）没有可跳处，点整行就等同于展开。
//
// 为什么不用右侧浮层（#295 用户反馈）：鼠标一挪就换内容、位置乱跳，且两列并排看着像两个弹窗。
// 展开状态按**业务 key + 层级路径**记（topicKey / hash），不按下标——数据每 15s 刷新会重建
// siblings 数组，按下标记会让展开项错位、按对象判等会自己收起（vsc-crumbs.tsx 也按段类型记面板）。
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '../icons.jsx';
import { useDismiss } from '../popup/dismiss.js';
import TaskHoverCard, { useTaskHoverPreview } from './task-hover-card.jsx';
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
  /** 一级项点击（父组件决定：切命名空间 / 跳组页 / 跳队列 / 跳任务） */
  onPick: (s: VscSibling) => void;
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
 * 收集面板内所有行的展开键（`层级:路径`）。
 * 层级要进键里：同一 topicKey 既可能出现在顶层（当前仓库行），也可能出现在组子层，
 * 只按业务 key 记会让「展开组的某条队列」连带展开顶层那一行。
 */
function collectRowKeys(list: VscSibling[], depth: number, prefix: string, out: Set<string>): void {
  list.forEach((s, i) => {
    const base = prefix + '|' + rowKeyOf(s, i);
    out.add(depth + ':' + base);
    if (s.children && s.children.length) collectRowKeys(s.children, depth + 1, base, out);
  });
}

/**
 * 按预览卡键找回当前行（含展开出的各层子行）——卡片内容始终从**当前 items** 现取，
 * 15s 刷新重建数组后卡片不会指到旧对象上。
 */
function findTaskRow(items: VscSibling[], key: string): { item: VscSibling; parent?: VscSibling } | null {
  const walk = (list: VscSibling[], parent?: VscSibling): { item: VscSibling; parent?: VscSibling } | null => {
    for (const it of list) {
      if (it.taskId && taskKeyOf(it) === key) return parent ? { item: it, parent } : { item: it };
      const sub = walk(it.children || [], it);
      if (sub) return sub;
    }
    return null;
  };
  return walk(items);
}

/** 行尾操作：复制（+ 仅当前队列可用的预览）。复制给**带状态的访问提示词**：
    队首可领任务给 get，其余任务只给 show。 */
function RowActions({
  s,
  currentTopicKey,
  onCopy,
  onPreviewTask,
}: {
  s: VscSibling;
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
        title="复制该任务的访问提示词（带状态）"
        onClick={(e) => {
          e.stopPropagation();
          onCopy(
            taskCopyPayload(
              s.cwd || '',
              s.dirName || '',
              s.taskId || '',
              s.claimable === true,
              s.preview?.statusLabel || ''
            ),
            '已复制访问提示词'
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
  onPick,
  onCopy,
  onPreviewTask,
  currentTopicKey,
  onClose,
}: VscCrumbMenuProps) {
  // 展开中的行（**层级路径**为键）——可同时展开多个，便于并排比较（组 → 队列 → 任务）
  const [open, setOpen] = useState<string[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // #297/#298 预览卡：停在任务行上 320ms 出卡片（计时/滚动关闭都在共用 hook 里）
  const hp = useTaskHoverPreview();

  const isInside = useCallback(
    (e: MouseEvent) =>
      (!!boxRef.current && boxRef.current.contains(e.target as Node)) ||
      (!!hp.cardRef.current && hp.cardRef.current.contains(e.target as Node)),
    [hp.cardRef]
  );
  useDismiss({ onDismiss: onClose, capture: true, stopProp: true, isInside });

  // 位置：贴被点段下方，左右夹在视口内
  const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - CRUMB_MENU_W - EDGE));
  const top = Math.max(EDGE, anchor.bottom + GAP);

  // 打开即把焦点交给首行：↑/↓ 才有落点（Esc 仍由 useDismiss 收，回车选当前行）
  useEffect(() => {
    boxRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, []);

  // 清单换了（15s 刷新会重建数组）：只剔除**已经不存在的行**，别整体重置
  useEffect(() => {
    setOpen((cur) => {
      if (!cur.length) return cur;
      const alive = new Set<string>();
      collectRowKeys(items, 0, '', alive);
      const next = cur.filter((k) => alive.has(k));
      return next.length === cur.length ? cur : next;
    });
  }, [items]);

  const toggle = (key: string) =>
    setOpen((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : cur.concat(key)));

  const hoverHit = hp.hover ? findTaskRow(items, hp.hover.key) : null;

  // ↑/↓ 在面板内换焦点（含各层子行）——VS Code 下拉的键盘手感；展开/收起用 ←/→ 或回车
  const moveFocus = (e: { key: string; preventDefault: () => void }) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = Array.from(boxRef.current ? boxRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]') : []);
    if (!rows.length) return;
    e.preventDefault();
    const cur = rows.indexOf(document.activeElement as HTMLElement);
    const i = e.key === 'ArrowDown' ? Math.min(rows.length - 1, cur + 1) : Math.max(0, cur - 1);
    rows[i]?.focus();
  };

  /** 一行（任意层级）：点整行跳转（容器行没有落点 → 就地展开），行首箭头只管展开。 */
  const renderRows = (list: VscSibling[], depth: number, prefix: string): ReactNode[] =>
    list.map((s, i) => {
      const base = prefix + '|' + rowKeyOf(s, i);
      const key = depth + ':' + base;
      const kids = s.children || [];
      const isOpen = open.includes(key) && kids.length > 0;
      const jumpable = !!s.hash;
      const rowTitle =
        s.label + (s.note || '') + (kids.length ? `（${kids.length} 项，点 › 展开）` : '') +
        (!jumpable && kids.length ? '（点行展开）' : '');
      return (
        <div className="vsc-tree" key={key}>
          <div
            className={'pp-menu-item vsc-menu-row' + (depth ? ' is-child' : '') + (isOpen ? ' is-open' : '')}
            role="menuitem"
            tabIndex={0}
            title={rowTitle}
            onClick={() => {
              // 容器行（组里有队列，但本行没有落点）点整行就是展开/收起
              if (!jumpable && kids.length) toggle(key);
              else onPick(s);
            }}
            onMouseEnter={(e) => hp.open(taskKeyOf(s), e.currentTarget, { enabled: !!s.taskId && !!s.preview, dirName: s.dirName })}
            onMouseLeave={() => { if (s.taskId) hp.end(); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!jumpable && kids.length) toggle(key);
                else onPick(s);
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
                title={isOpen ? `收起「${s.label}」` : `展开「${s.label}」`}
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
                currentTopicKey={currentTopicKey}
                onCopy={onCopy}
                onPreviewTask={onPreviewTask}
              />
            </span>
          </div>
          {isOpen ? (
            <div className="vsc-tree-kids" role="group" aria-label={s.label}>
              {renderRows(kids, depth + 1, base)}
            </div>
          ) : null}
        </div>
      );
    });

  return (
    <>
    <div
      className="pp-menu vsc-menu"
      style={{ left, top, width: CRUMB_MENU_W }}
      ref={boxRef}
      role="menu"
      aria-label={title}
      onKeyDown={moveFocus}
      onScroll={() => hp.close()}
    >
      <div className="pp-menu-heading vsc-menu-head">
        <span className="vsc-menu-title">{title}</span>
        {items.some((s) => s.children && s.children.length) ? (
          <span className="vsc-menu-count">点 › 逐层展开</span>
        ) : null}
      </div>
      {items.length === 0 ? (
        <div className="pp-menu-item is-empty">（没有同级）</div>
      ) : (
        renderRows(items, 0, '')
      )}
    </div>
    {/* #297/#298：任务行 hover 320ms 浮出的预览卡——内容按「队列+任务号」从当前 items 现取 */}
    {hp.hover && hoverHit && hoverHit.item.preview ? (
      <TaskHoverCard
        anchor={hp.hover.rect}
        preview={hoverHit.item.preview}
        dirName={hoverHit.item.dirName}
        cardRef={hp.cardRef}
        onEnter={hp.keep}
        onLeave={hp.close}
        onOpen={() => {
          hp.close();
          onPick(hoverHit.item);
        }}
      />
    ) : null}
    </>
  );
}

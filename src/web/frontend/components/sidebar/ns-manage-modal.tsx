// 分区管理弹窗（#179）：命名空间是**切换器**——重命名 / 排序 / 删除 / 新建统一收进这里，
// 侧栏不叠分区头行做管理入口。每行可展开「成员」清单（增删），重命名走表单弹窗；
// 排序统一**拖拽**（行首把手，插入线指示落点），行动作纯 icon + title 气泡（#264）。
import { useRef, useState } from 'react';
import { Modal } from '../popup/index.jsx';
import { Button } from '../button/index.js';
import { Icon } from '../icons.jsx';
import { ACTIVE_KEY, ALL_TOPICS_KEY, BUILTIN_NS, DEFAULT_ACTIVE_DAYS, nsVisible, RECENT_KEY } from './model.js';
import type { SidebarNs } from '../../types.js';

export interface NsManageModalProps {
  namespaces: SidebarNs[];
  /** 当前聚焦的命名空间 id（高亮） */
  focusNs?: string;
  onClose: () => void;
  /** 重命名：打开标准表单弹窗（宿主负责关本弹窗；不用原生 prompt） */
  onEditName: (id: string, name: string) => void;
  /** #264：拖拽排序——下标语义同 moveBlockInList（源先抽走再插入，to 为最终位） */
  onReorder: (from: number, to: number) => void;
  onRemove: (id: string) => void;
  onNew: () => void;
  onFocus: (id: string) => void;
  /** #256：呼出「向该分区添加成员」弹窗（宿主负责关本弹窗） */
  onAddItems: (id: string) => void;
  /** #256：从该分区移除一个条目（items 键形：'board:<id>' | '<仓库key>'） */
  onRemoveItem: (nsId: string, itemKey: string) => void;
  /** 条目键 → 显示名（宿主的 labelOf） */
  labelOf: (key: string) => string;
  /** #275：可见性开关（内置视图 + 自定义分区；false = 下拉里隐藏，不删配置） */
  visiblePrefs?: Record<string, boolean>;
  onToggleVisible: (key: string) => void;
  /** #275：「近期活跃」窗口天数 */
  activeDays?: number;
  onActiveDays: (days: number) => void;
}

interface DropAt {
  index: number;
  edge: 'before' | 'after';
}

export default function NsManageModal({
  namespaces, focusNs, onClose, onEditName, onReorder, onRemove, onNew, onFocus,
  onAddItems, onRemoveItem, labelOf, visiblePrefs, onToggleVisible, activeDays, onActiveDays,
}: NsManageModalProps) {
  const list = Array.isArray(namespaces) ? namespaces : [];
  const vis = { nsVisible: visiblePrefs } as any;
  const [filter, setFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const q = filter.trim().toLowerCase();
  const shown = filterNs(list, q);
  const expanded = expandedId ? list.find((n) => n.id === expandedId) : null;

  // ── 拖拽排序（#264）：源下标放 ref（dragover 期间不重渲染），落点用 state 画插入线 ──
  const dragFrom = useRef<number | null>(null);
  const [dropAt, setDropAt] = useState<DropAt | null>(null);
  const clearDrag = () => {
    dragFrom.current = null;
    setDropAt(null);
  };

  return (
    <Modal title="管理命名空间（分区）" onClose={onClose}>
      {/* #256：按名称 / id 搜索分区——分区一多，扫列表比搜索慢得多 */}
      <label className="sbox ns-manage-search">
        <input
          value={filter}
          placeholder="搜索命名空间…"
          autoFocus
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); }}
        />
      </label>
      {q ? <div className="ns-add-filter-note">{shown.length} / {list.length} 个分区匹配</div> : null}
      {/* #275：内置视图（不可删除，但可关可视；近期活跃窗口可调） */}
      {!q ? (
        <div className="ns-manage-builtins">
          <div className="ns-manage-section-title">内置视图</div>
          {[ALL_TOPICS_KEY, ACTIVE_KEY, RECENT_KEY].map((k) => (
            <div key={k} className={'ns-manage-row builtin' + (k === focusNs ? ' is-on' : '')}>
              <span className="ns-manage-grip"><Icon name={k === ALL_TOPICS_KEY ? 'list' : k === ACTIVE_KEY ? 'progress' : 'clock'} size={12} /></span>
              <button type="button" className="ns-manage-name" title="切换到这个视图"
                onClick={() => { onFocus(k); onClose(); }}>
                {BUILTIN_NS[k]}
              </button>
              {k === RECENT_KEY ? (
                <label className="ns-manage-days" title="近多少天算活跃（默认 7 天）">
                  <input type="number" min={1} max={365} value={activeDays || DEFAULT_ACTIVE_DAYS}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => { const n = Number(e.target.value); if (n >= 1 && n <= 365) onActiveDays(n); }} />
                  天
                </label>
              ) : null}
              <EyeToggle on={nsVisible(vis, k)} onClick={() => onToggleVisible(k)} />
            </div>
          ))}
        </div>
      ) : null}
      <div className="ns-add-list">
        {shown.length ? (
          shown.map((n, i) => {
            const isExpanded = expandedId === n.id;
            const dropCls = dropAt && dropAt.index === i ? (dropAt.edge === 'before' ? ' drop-before' : ' drop-after') : '';
            return (
              <div key={n.id} className={'ns-manage-cell' + (n.id === focusNs ? ' is-on' : '')}>
                <div
                  className={'ns-manage-row' + (n.id === focusNs ? ' is-on' : '') +
                    (dragFrom.current === i ? ' is-dragging' : '') + dropCls}
                  draggable={!q}
                  data-i={i}
                  onDragStart={(e) => {
                    dragFrom.current = i;
                    e.dataTransfer.effectAllowed = 'move';
                    try { e.dataTransfer.setData('text/plain', n.id); } catch { /* IE 兼容忽略 */ }
                  }}
                  onDragOver={(e) => {
                    if (dragFrom.current == null) return;
                    // preventDefault 是「允许放下」的唯一开关
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    const r = e.currentTarget.getBoundingClientRect();
                    const edge: DropAt['edge'] = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
                    setDropAt((cur) => (cur && cur.index === i && cur.edge === edge ? cur : { index: i, edge }));
                  }}
                  onDrop={(e) => {
                    const from = dragFrom.current;
                    const at = dropAt;
                    clearDrag();
                    if (from == null || !at) return;
                    e.preventDefault();
                    let to = at.edge === 'before' ? at.index : at.index + 1;
                    if (from < to) to -= 1;
                    if (to !== from) onReorder(from, to);
                  }}
                  onDragEnd={clearDrag}
                >
                  <span className="ns-manage-grip" title="拖拽排序">
                    <Icon name="grip" size={12} />
                  </span>
                  <button type="button" className="ns-manage-name" title="切换到这个命名空间"
                    onClick={() => { onFocus(n.id); onClose(); }}>
                    {n.pinned ? '★ ' : ''}{n.name}
                    <span className="ns-manage-count">{n.items.length} 项</span>
                  </button>
                  <span className="ns-manage-acts">
                    <button type="button" className="ns-manage-act" title={nsVisible(vis, n.id) ? '关闭可视（从下拉隐藏，不删除）' : '打开可视'}
                      onClick={() => onToggleVisible(n.id)}>
                      <Icon name={nsVisible(vis, n.id) ? 'eye' : 'eye-off'} size={13} />
                    </button>
                    <button type="button" className="ns-manage-act" title={isExpanded ? '收起成员' : '管理成员（增删）'}
                      onClick={() => setExpandedId(isExpanded ? null : n.id)}>
                      <Icon name="users" size={13} />
                    </button>
                    <button type="button" className="ns-manage-act" title="重命名"
                      onClick={() => onEditName(n.id, n.name)}>
                      <Icon name="rename" size={13} />
                    </button>
                    <button type="button" className="ns-manage-act is-danger" title="删除命名空间（其它命名空间不受影响）"
                      onClick={() => onRemove(n.id)}>
                      <Icon name="trash" size={13} />
                    </button>
                  </span>
                </div>
                {isExpanded && expanded ? (
                  <div className="ns-manage-items">
                    {expanded.items.length ? (
                      expanded.items.map((k) => (
                        <div key={k} className="ns-manage-item" title={k}>
                          <span className={'ns-add-kind ' + (k.startsWith('board:') ? 'board' : 'repo')}>
                            {k.startsWith('board:') ? '分组' : '仓库'}
                          </span>
                          <span className="ns-manage-item-name">{labelOf(k)}</span>
                          <button type="button" className="ns-manage-item-del" title="从该分区移除（登记与其它分区不受影响）"
                            onClick={() => onRemoveItem(n.id, k)}>
                            <Icon name="x" size={12} />
                          </button>
                        </div>
                      ))
                    ) : (
                      <div className="setp-note">空分区</div>
                    )}
                    <Button small variant="secondary" onClick={() => onAddItems(n.id)}>＋ 添加成员</Button>
                  </div>
                ) : null}
              </div>
            );
          })
        ) : (
          <div className="setp-note">{q ? '没有匹配的命名空间' : '还没有命名空间'}</div>
        )}
      </div>
      <div className="form-acts">
        <Button variant="secondary" onClick={onClose}>关闭</Button>
        <Button onClick={onNew}>＋ 新建命名空间</Button>
      </div>
    </Modal>
  );
}

/** 可视开关（内置视图行）：关掉只在下拉隐藏，不删配置/不丢 focus。 */
function EyeToggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ns-manage-act" title={on ? '关闭可视（从下拉隐藏）' : '打开可视'}
      aria-label={on ? '关闭可视' : '打开可视'} onClick={onClick}>
      <Icon name={on ? 'eye' : 'eye-off'} size={13} />
    </button>
  );
}

/** 搜索过滤（名称 / id，大小写不敏感）；抽出来避免与拖拽状态互相搅。 */
function filterNs(list: SidebarNs[], q: string) {
  return q
    ? list.filter((n) => (n.name || '').toLowerCase().includes(q) || n.id.toLowerCase().includes(q))
    : list;
}

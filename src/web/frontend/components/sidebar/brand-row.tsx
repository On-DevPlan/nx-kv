// 侧栏第一行：左侧 = 命名空间切换器（#251 按反馈从底部控制行移回左上），
// 右侧只留窗口控制钮（收起 / 隐藏 / 展开，#323 三态直达）。
// 设置与「更多」仍在底部 sfoot 控制行；ns 切换的拖拽落点（加入当前空间）也在这里。
// 展开态宿主追加「隐藏目录」（onHide），隐藏态浮出面板追加「展开目录」（onExpand）——
// 回调给了才渲染；rail 态不经此行。
import { Icon } from '../icons.jsx';
import NsPicker from './ns-picker.js';
import type { SidebarNs } from '../../types.js';

export interface BrandRowProps {
  namespaces?: SidebarNs[];
  focusNs?: string;
  onFocusNs: (focus: string) => void;
  onNewNs: () => void;
  onManage: () => void;
  onAddCurrent: () => void;
  onDropHere: (key: string) => void;
  onCollapse?: () => void;
  /** 展开态宿主：一键完全隐藏（左缘 hover 可再唤出） */
  onHide?: () => void;
  /** 隐藏态浮出面板：一键回展开态 */
  onExpand?: () => void;
}

export default function BrandRow(p: BrandRowProps) {
  return (
    <div className='brandrow ns-brandrow'>
      <NsPicker
        namespaces={p.namespaces}
        focusNs={p.focusNs}
        onFocus={p.onFocusNs}
        onNewNs={p.onNewNs}
        onManage={p.onManage}
        onAddCurrent={p.onAddCurrent}
        onDropHere={p.onDropHere}
      />
      <span className='grow' />
      {p.onExpand && (
        <button className='iconbtn' title='展开目录' aria-label='展开目录' onClick={p.onExpand}>
          <Icon name='chevron' size={14} />
        </button>
      )}
      <button className='iconbtn collapse' title='收起目录' aria-label='收起目录' onClick={p.onCollapse}>
        <Icon name='back' size={14} />
      </button>
      {p.onHide && (
        <button className='iconbtn' title='隐藏目录（鼠标移到屏幕左缘可再唤出）' aria-label='隐藏目录' onClick={p.onHide}>
          <Icon name='sidebar' size={14} />
        </button>
      )}
    </div>
  );
}
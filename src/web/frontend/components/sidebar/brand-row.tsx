// 侧栏第一行 = **横排图标栏**：左侧命名空间切换器，右侧一排同尺寸图标钮。
// 「更多」留在左下角（拖条目进去 = 收起）；ns 切换的拖拽落点（加入当前空间）也在这里。
// 面板控制（隐藏 / 收起）成组排在设置钮之后：收起贴最右缘，隐藏退到内侧。
// 回调给了才渲染对应按钮；rail 态不经此行。浮出面板不给 onCollapse——
// 浮层里同时出现「展开」与「收起」两个反向箭头，用户不知道该点哪个。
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
  /** 收起回 icon 轨；浮出面板不给（浮层只留「展开」） */
  onCollapse?: () => void;
  /** 展开态宿主：一键完全隐藏（左缘 hover 可再唤出） */
  onHide?: () => void;
  /** 隐藏态浮出面板：一键回展开态 */
  onExpand?: () => void;
  /** 设置（浮动面板）：与窗口控制钮同排 */
  onSettings?: () => void;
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
          <Icon name='panel-expand' size={14} />
        </button>
      )}
      {p.onSettings && (
        <button className='iconbtn' title='设置（浮动面板）' aria-label='设置' onClick={p.onSettings}>
          <Icon name='gear' size={14} />
        </button>
      )}
      {(p.onHide || p.onCollapse) && (
        <span className='ctrl-group'>
          {p.onHide && (
            <button className='iconbtn hide' title='隐藏目录（鼠标移到屏幕左缘可再唤出）' aria-label='隐藏目录' onClick={p.onHide}>
              <Icon name='eye-off' size={14} />
            </button>
          )}
          {p.onCollapse && (
            <button className='iconbtn collapse' title='收起目录' aria-label='收起目录' onClick={p.onCollapse}>
              <Icon name='panel-collapse' size={14} />
            </button>
          )}
        </span>
      )}
    </div>
  );
}

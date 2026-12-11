// 侧栏第一行 = **横排图标栏**（#254）：左侧命名空间切换器，右侧一排同尺寸图标钮
// （设置 / 收起 / 隐藏，#323 三态直达）。设置从底部控制行搬上来——原先底部只剩两枚
// 孤立图标、头部又是「pill + 另一种尺寸的钮」混排，两头都不成栏。
// 「更多」留在左下角（拖条目进去 = 收起）；ns 切换的拖拽落点（加入当前空间）也在这里。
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
  /** 设置（浮动面板）：#254 从底部控制行上移，与窗口控制钮同排 */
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
          <Icon name='chevron' size={14} />
        </button>
      )}
      {p.onSettings && (
        <button className='iconbtn' title='设置（浮动面板）' aria-label='设置' onClick={p.onSettings}>
          <Icon name='gear' size={14} />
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

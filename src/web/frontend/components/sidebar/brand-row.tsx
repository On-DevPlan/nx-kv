// 侧栏第一行：右侧只留窗口控制钮（收起 / 隐藏 / 展开，#323 三态直达）。
// #353：namespace 切换器与设置钮挪到侧栏底部的 sfoot 控制行（见 foot.tsx）——
// 顶部不再承担功能入口，参考 Notion 式「顶上只有折叠」的布局。
// 展开态宿主追加「隐藏目录」（onHide），隐藏态浮出面板追加「展开目录」（onExpand）——
// 回调给了才渲染；rail 态不经此行。
import { Icon } from '../icons.jsx';

export interface BrandRowProps {
  onCollapse?: () => void;
  /** 展开态宿主：一键完全隐藏（左缘 hover 可再唤出） */
  onHide?: () => void;
  /** 隐藏态浮出面板：一键回展开态 */
  onExpand?: () => void;
}

export default function BrandRow(p: BrandRowProps) {
  return (
    <div className='brandrow ns-brandrow'>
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

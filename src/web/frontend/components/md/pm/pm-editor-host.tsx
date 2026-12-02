// 文档正文编辑器宿主：**PM 内核是默认**（2026-12-02 起），`?kernel=legacy` 回退旧双态。
//
// 决策口径：URL 带 `?kernel=legacy` 时用旧双态编辑器（MdPanes）；否则用单一实时文档
// 编辑器（PmEditor）。开关判定放在这里而不是页面里——页面只管传参。
//
// 两个编辑器的对外契约一致（title/body 双向、EditorApi 命令面同形），
// 所以切换对页面其余部分透明。
import { forwardRef } from 'react';
import type { RefObject } from 'react';
import { MdPanes } from '../panes/md-panes.jsx';
import type { MdPanesProps } from '../panes/md-panes-root.jsx';
import type { EditorApi } from '../panes/md-panes-helpers.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import PmEditor, { pmKernelEnabled } from './pm-editor.jsx';
import type { AnchorMark } from './pm-editor.jsx';

export interface PmEditorHostProps extends MdPanesProps {
  /** 文档是否可写（只读文档一律走旧渲染视图，不进 PM 编辑器）。 */
  writable: boolean;
  /** 服务端现行块索引（docs get 的 blocks）：PM 挂载时把持久块 ID 挂回节点 */
  savedIndex?: BlockIndexRow[];
  /** 原文里被评论的文字（虚线下划线标记 + 点击回那条评论） */
  anchorMarks?: AnchorMark[];
  /** 点到被评论的文字 → 跳到那条评论 */
  onAnchorClick?: (cid: number) => void;
}

const PmEditorHost = forwardRef<HTMLDivElement, PmEditorHostProps>(function PmEditorHost(
  { writable, savedIndex, anchorMarks, onAnchorClick, ...rest },
  ref,
) {
  if (pmKernelEnabled() && writable) {
    return (
      <PmEditor
        title={rest.title || ''}
        body={rest.body || ''}
        onTitle={rest.onTitle}
        onBody={rest.onBody}
        editorApiRef={rest.editorApiRef as RefObject<EditorApi | null> | null | undefined}
        docKey={rest.docKey}
        savedIndex={savedIndex}
        onTextSel={rest.onTextSel ?? undefined}
        onFiles={rest.onFiles ?? undefined}
        rootRef={ref as RefObject<HTMLDivElement | null> | undefined}
        anchorMarks={anchorMarks}
        onAnchorClick={onAnchorClick}
      />
    );
  }
  return <MdPanes {...rest} ref={ref as RefObject<HTMLElement | null> | undefined} />;
});

export default PmEditorHost;

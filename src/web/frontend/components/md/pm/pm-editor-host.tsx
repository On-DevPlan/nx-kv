import { forwardRef, lazy, Suspense } from 'react';
import type { ForwardedRef, RefObject } from 'react';
import MarkdownReader from '../editor/markdown-reader.js';
import type { EditorApi, FileDropCtx, SelectionInfo } from '../editor/types.js';
import type { AnchorMark } from './crepe-ext/anchor.js';
import type { BlockIndexRow } from '../../../../../shared/blocks/index.js';
import type { AttachHost } from '../attachments/attach-picker.jsx';
import type { Attachment } from '../attachments/attach-common.js';

// crepe 整包（+CodeMirror）约 1.1M：懒加载，编辑态用到才拉
const CrepeEditor = lazy(() => import('./crepe-editor.js'));

/** 编辑宿主：可写走 crepe（M6 起唯一编辑栈），只读走 MarkdownReader。 */
export interface PmEditorHostProps {
  writable: boolean;
  previewHtml?: string;
  title?: string;
  body?: string;
  onTitle?: (v: string, kind?: string) => void;
  onBody?: (b: string, kind?: string) => void;
  docKey?: string;
  editorApiRef?: RefObject<EditorApi | null> | null;
  savedIndex?: BlockIndexRow[];
  anchorMarks?: AnchorMark[];
  onAnchorClick?: (cid: number) => void;
  /** 点评论正文里的「> 锚定：」引用块（打开引用原文子面板） */
  onQuoteClick?: (() => void) | null;
  attachments?: Attachment[];
  attachHost?: AttachHost | null;
  onFiles?: ((files: File[], ctx?: FileDropCtx) => void) | null;
  onSave?: (() => void) | null;
  onTextSel?: ((info: SelectionInfo | null) => void) | null;
  onCloseSelMenu?: (() => void) | null;
  hideTitle?: boolean;
  /** 点正文里的 nxkv://task|ref 链接时交给页面跳转 */
  onOpenMention?: ((href: string) => void) | null;
}

function asRefObject<T>(ref: ForwardedRef<T>): RefObject<T | null> | null {
  return ref && typeof ref !== 'function' ? ref : null;
}

const PmEditorHost = forwardRef<HTMLDivElement, PmEditorHostProps>(function PmEditorHost(
  { writable, previewHtml = '', title = '', body = '', ...rest }, ref,
) {
  const rootRef = asRefObject(ref) ?? undefined;
  if (!writable) return <MarkdownReader title={title} body={body} previewHtml={previewHtml} rootRef={rootRef} />;
  return (
    <Suspense fallback={<div className="mdw-crepe-loading">编辑器加载中…</div>}>
      <CrepeEditor
        body={body}
        title={title}
        hideTitle={rest.hideTitle}
        onTitle={rest.onTitle}
        onBody={rest.onBody}
        docKey={rest.docKey}
        editorApiRef={rest.editorApiRef}
        savedIndex={rest.savedIndex}
        anchorMarks={rest.anchorMarks}
        onAnchorClick={rest.onAnchorClick}
        onQuoteClick={rest.onQuoteClick}
        attachments={rest.attachments}
        attachHost={rest.attachHost}
        onFiles={rest.onFiles}
        onSave={rest.onSave}
        onTextSel={rest.onTextSel}
        onCloseSelMenu={rest.onCloseSelMenu}
        onOpenMention={rest.onOpenMention}
      />
    </Suspense>
  );
});

export default PmEditorHost;

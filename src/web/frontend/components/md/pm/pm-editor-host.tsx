import { forwardRef, lazy, Suspense } from 'react';
import type { ForwardedRef, RefObject } from 'react';
import PmEditor from './pm-editor.jsx';
import type { PmEditorProps } from './pm-editor.jsx';
import MarkdownReader from '../editor/markdown-reader.js';

// crepe 整包（+CodeMirror）约 1.1M：懒加载，编辑态用到才拉
const CrepeEditor = lazy(() => import('./crepe-editor.js'));

export interface PmEditorHostProps extends Omit<PmEditorProps, 'readOnly' | 'rootRef'> {
  writable: boolean;
  previewHtml?: string;
  /** 标题是独立字段（文档页）：crepe 宿主据此在正文之上渲染标题区 */
  separateTitle?: boolean;
}

/** 面板 URL hash 带 ?ed=crepe 时编辑态走 crepe（任务页与文档页共用宿主开关）。 */
function crepeEdActive(): boolean {
  return /(?:^|[?&])ed=crepe(?:&|$)/.test(window.location.hash.split('?')[1] || '');
}

function asRefObject<T>(ref: ForwardedRef<T>): RefObject<T | null> | null {
  return ref && typeof ref !== 'function' ? ref : null;
}

const PmEditorHost = forwardRef<HTMLDivElement, PmEditorHostProps>(function PmEditorHost(
  { writable, previewHtml = '', ...rest }, ref,
) {
  const rootRef = asRefObject(ref) ?? undefined;
  if (!writable) return <MarkdownReader title={rest.title} body={rest.body} previewHtml={previewHtml} rootRef={rootRef} />;
  // M6：?ed=crepe 时编辑态挂 crepe 整包
  if (crepeEdActive()) {
    return (
      <Suspense fallback={<div className="mdw-crepe-loading">编辑器加载中…</div>}>
        <CrepeEditor
          body={rest.body}
          docKey={rest.docKey}
          onBody={rest.onBody}
          separateTitle={rest.separateTitle}
          title={rest.title}
          onTitle={rest.onTitle}
          onFiles={rest.onFiles}
          onSave={rest.onSave}
          editorApiRef={rest.editorApiRef}
          onTextSel={rest.onTextSel}
          onCloseSelMenu={rest.onCloseSelMenu}
          anchorMarks={rest.anchorMarks}
          savedIndex={rest.savedIndex}
          onAnchorClick={rest.onAnchorClick}
          attachments={rest.attachments}
          attachHost={rest.attachHost}
        />
      </Suspense>
    );
  }
  return <PmEditor {...rest} rootRef={rootRef} />;
});

export default PmEditorHost;

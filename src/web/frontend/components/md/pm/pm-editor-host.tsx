import { forwardRef } from 'react';
import type { ForwardedRef, RefObject } from 'react';
import PmEditor from './pm-editor.jsx';
import type { PmEditorProps } from './pm-editor.jsx';
import MarkdownReader from '../editor/markdown-reader.js';
import CrepeEditor, { crepeEdActive } from './crepe-editor.js';

export interface PmEditorHostProps extends Omit<PmEditorProps, 'readOnly' | 'rootRef'> {
  writable: boolean;
  previewHtml?: string;
  /** 标题是独立字段（文档页）：crepe 宿主据此在正文之上渲染标题区 */
  separateTitle?: boolean;
}

function asRefObject<T>(ref: ForwardedRef<T>): RefObject<T | null> | null {
  return ref && typeof ref !== 'function' ? ref : null;
}

const PmEditorHost = forwardRef<HTMLDivElement, PmEditorHostProps>(function PmEditorHost(
  { writable, previewHtml = '', ...rest }, ref,
) {
  const rootRef = asRefObject(ref) ?? undefined;
  if (!writable) return <MarkdownReader title={rest.title} body={rest.body} previewHtml={previewHtml} rootRef={rootRef} />;
  // M6：?ed=crepe 时编辑态挂 crepe 整包；锚/选区菜单属 E3 续
  if (crepeEdActive()) {
    return (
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
      />
    );
  }
  return <PmEditor {...rest} rootRef={rootRef} />;
});

export default PmEditorHost;

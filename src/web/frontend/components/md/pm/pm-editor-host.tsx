import { forwardRef } from 'react';
import type { ForwardedRef, RefObject } from 'react';
import PmEditor from './pm-editor.jsx';
import type { PmEditorProps } from './pm-editor.jsx';
import MarkdownReader from '../editor/markdown-reader.js';
import CrepeEditor, { crepeEdActive } from './crepe-editor.js';

export interface PmEditorHostProps extends Omit<PmEditorProps, 'readOnly' | 'rootRef'> {
  writable: boolean;
  previewHtml?: string;
}

function asRefObject<T>(ref: ForwardedRef<T>): RefObject<T | null> | null {
  return ref && typeof ref !== 'function' ? ref : null;
}

const PmEditorHost = forwardRef<HTMLDivElement, PmEditorHostProps>(function PmEditorHost(
  { writable, previewHtml = '', ...rest }, ref,
) {
  const rootRef = asRefObject(ref) ?? undefined;
  if (!writable) return <MarkdownReader title={rest.title} body={rest.body} previewHtml={previewHtml} rootRef={rootRef} />;
  // M6 E1：?ed=crepe 时编辑态挂 crepe 整包（仅 body/onBody；锚/菜单 E3 接）
  if (crepeEdActive()) return <CrepeEditor body={rest.body} docKey={rest.docKey} onBody={rest.onBody} />;
  return <PmEditor {...rest} rootRef={rootRef} />;
});

export default PmEditorHost;

import type { RefObject } from 'react';
import TitleArea from './title-area.js';

interface MarkdownReaderProps {
  title: string;
  body: string;
  previewHtml: string;
  rootRef?: RefObject<HTMLDivElement | null>;
}

export default function MarkdownReader({ title, body, previewHtml, rootRef }: MarkdownReaderProps) {
  const hasH1 = (() => {
    let text = String(body || '').replace(/^\uFEFF/, '').trimStart();
    if (text.startsWith('---')) {
      const end = text.indexOf('\n---', 3);
      if (end > 0) text = text.slice(end + 4).trimStart();
    }
    return /^#[ \t]+\S/.test(text);
  })();
  return (
    <div className="mdw-lp" ref={rootRef}>
      <div className="mdw-lp-sheet">
        {!hasH1 && <TitleArea className="mdw-lp-title" value={title} placeholder="无标题" readOnly />}
        <article className="mdw-reader" dangerouslySetInnerHTML={{ __html: previewHtml }} />
      </div>
    </div>
  );
}

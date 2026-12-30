import type { MouseEvent, RefObject } from 'react';
import { useLocalPathOpener } from '../local-path-link.js';
import TitleArea from './title-area.js';

interface MarkdownReaderProps {
  title: string;
  body: string;
  previewHtml: string;
  rootRef?: RefObject<HTMLDivElement | null>;
}

export default function MarkdownReader({ title, body, previewHtml, rootRef }: MarkdownReaderProps) {
  const openLocalPath = useLocalPathOpener();
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const hit = (e.target as HTMLElement | null)?.closest?.('[data-local-path]');
    const target = hit?.getAttribute('data-local-path');
    if (target) void openLocalPath(target);
  };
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
        <article className="mdw-reader" onClick={onClick} dangerouslySetInnerHTML={{ __html: previewHtml }} />
      </div>
    </div>
  );
}

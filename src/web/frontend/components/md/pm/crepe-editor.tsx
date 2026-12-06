// M6 E1 spike：crepe 整包宿主。最小对接面（body/onBody + docKey 重挂）；
// 块 ID 锚、评论、菜单桥接、外部 setMarkdown 属 E3。挂载开关 ?ed=crepe（hash 参数）。
import { useEffect, useRef } from 'react';
import { Crepe } from '@milkdown/crepe';
import '@milkdown/crepe/theme/frame.css';
import { highlightInputRule, highlightSchema, remarkHighlight } from './crepe-ext/highlight.js';

/** 面板 URL hash 带 ?ed=crepe 时编辑态走 crepe（任务页与文档页共用宿主开关）。 */
export function crepeEdActive(): boolean {
  return /(?:^|[?&])ed=crepe(?:&|$)/.test(window.location.hash.split('?')[1] || '');
}

interface CrepeEditorProps {
  body: string;
  docKey?: string;
  onBody?: (b: string, kind?: string) => void;
}

export default function CrepeEditor({ body, docKey = '', onBody }: CrepeEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const onBodyRef = useRef(onBody);
  onBodyRef.current = onBody;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const crepe = new Crepe({
      root,
      defaultValue: bodyRef.current,
      features: { [Crepe.Feature.TopBar]: false, [Crepe.Feature.AI]: false },
      featureConfigs: { [Crepe.Feature.Placeholder]: { text: '输入正文，“/” 唤起菜单' } },
    });
    // nx-kv 专有语法扩展（E2）：==高亮==
    crepe.editor.use(remarkHighlight).use(highlightSchema).use(highlightInputRule);
    crepe.on((api) => {
      // listener 插件自带 200ms debounce；md 相同不回写（外部刷新不发 echo）
      api.markdownUpdated((_ctx, md, prev) => {
        if (md !== prev) onBodyRef.current?.(md, 'op');
      });
    });
    let alive = true;
    void crepe.create().catch(() => undefined).then(() => { if (!alive) crepe.destroy(); });
    return () => {
      alive = false;
      crepe.destroy();
    };
  }, [docKey]);

  return <div className="mdw-crepe" ref={rootRef} />;
}

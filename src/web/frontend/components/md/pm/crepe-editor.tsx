// M6 E1 spike：crepe 整包宿主。最小对接面（body/onBody + docKey 重挂）；
// 块 ID 锚、评论、菜单桥接、外部 setMarkdown 属 E3。挂载开关 ?ed=crepe（hash 参数）。
import { useEffect, useRef } from 'react';
import { Crepe } from '@milkdown/crepe';
// frame=变量表，common=全部组件样式（toolbar/CodeMirror/slash/图片块…）——缺一不可
import '@milkdown/crepe/theme/frame.css';
import '@milkdown/crepe/theme/frame-dark.css';
import '@milkdown/crepe/theme/common/style.css';
import { looksLikeFileId } from '../../../../../shared/attach.js';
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
    // StrictMode（dev）会 mount→unmount→mount：前一个实例的 create 是异步的，
    // 两个实例往同一 root 写 DOM 会互相破坏。每次挂载用私有容器承载 crepe，
    // 清理时整棵拔掉——竞态发生在已脱离的 DOM 上，互不相碰。
    const host = document.createElement('div');
    root.replaceChildren(host);
    const crepe = new Crepe({
      root: host,
      defaultValue: bodyRef.current,
      features: { [Crepe.Feature.TopBar]: false, [Crepe.Feature.AI]: false },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: '输入正文，“/” 唤起菜单' },
        // 附件图：正文里 src 是裸 fileId（nx-kv 约定），展示层映射成取文件接口，
        // attrs.src 仍是 fileId——序列化字节不动（E3 附件集成前的最小兜底）
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url) => (looksLikeFileId(url) ? `/api/file/content/${url}` : url),
        },
      },
    });
    // nx-kv 专有语法扩展（E2）：==高亮==
    crepe.editor.use(remarkHighlight).use(highlightSchema).use(highlightInputRule);
    crepe.on((api) => {
      // listener 插件自带 200ms debounce；md 相同不回写（外部刷新不发 echo）
      api.markdownUpdated((_ctx, md, prev) => {
        if (md !== prev) onBodyRef.current?.(md, 'op');
      });
    });
    const settled = crepe.create().catch(() => undefined);
    settled.then(() => { if (!host.isConnected) void crepe.destroy(); });
    return () => {
      host.remove();
      settled.then(() => { void crepe.destroy(); });
    };
  }, [docKey]);

  return <div className="mdw-crepe" ref={rootRef} />;
}

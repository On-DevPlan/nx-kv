import type { SelectionInfo } from '../editor/types.js';

const FMT = [
  { op: 'bold', label: 'B', title: '粗体', cls: 'b' },
  { op: 'italic', label: 'I', title: '斜体', cls: 'i' },
  { op: 'code', label: '</>', title: '代码', cls: 'code' },
  { op: 'link', label: '链', title: '链接', cls: 'link' },
];

interface SelMenuProps {
  at: SelectionInfo | null;
  onFormat?: (op: string) => void;
  onCopy?: () => void;
  onCompose?: () => void;
  onDelete?: () => void;
}

export default function SelMenu({ at, onFormat, onCopy, onCompose, onDelete }: SelMenuProps) {
  if (!at) return null;
  return (
    <div
      id="mdw-sel-menu"
      className="mdw-sel-menu open kind-format"
      style={{ left: at.x, top: at.y }}
      role="menu"
      onMouseDown={(e) => {
        if ((e.target as Element).closest?.('textarea, input, button')) return;
        e.preventDefault();
      }}
    >
      <div className="mdw-sel-fmt" role="group" aria-label="选区格式">
        {FMT.map((f) => (
          <button key={f.op} type="button" className={`mdw-sel-fmt-btn ${f.cls}`} title={f.title} onClick={() => onFormat?.(f.op)}>
            {f.label}
          </button>
        ))}
        <span className="mdw-sel-sep" aria-hidden />
        <button type="button" className="mdw-sel-fmt-btn" title="复制" onClick={onCopy}>复制</button>
        {onDelete && (
          <>
            <span className="mdw-sel-sep" aria-hidden />
            <button type="button" className="mdw-sel-fmt-btn danger" title="删除选区" onClick={onDelete}>删除</button>
          </>
        )}
        <span className="mdw-sel-sep" aria-hidden />
        <button type="button" className="mdw-sel-fmt-btn comment" title="评论 → 打开 md 编辑面板" onClick={onCompose}>评论</button>
      </div>
    </div>
  );
}

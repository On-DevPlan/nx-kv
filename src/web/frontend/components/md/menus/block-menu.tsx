// 块右键菜单：结构块转换 + 顺序/复制/删除，兜底块再给「编辑源码」，图片块另有「查看大图」。
// 单独成文件：pm-editor 已顶到 600 行门禁，而菜单项只会继续长（每加一条就是一行 JSX）。
import type { ReactNode } from 'react';

/** kind：普通文本块只给结构转换与增删；raw 是兜底块（代码/表格/公式），image 是图片块。 */
export type BlockMenuKind = 'plain' | 'raw' | 'image';

const TURNS: Array<[string, string]> = [
  ['text', '正文'],
  ['h2', '标题'],
  ['h3', '小标题'],
  ['ul', '列表'],
  ['todo', '待办'],
  ['quote', '引用'],
];

const OPS: Array<[string, string]> = [
  ['up', '上移'],
  ['down', '下移'],
  ['duplicate', '复制块'],
];

interface Props {
  kind: BlockMenuKind;
  x: number;
  y: number;
  onTurn: (turnId: string) => void;
  onOp: (op: string) => void;
  /** 'source' 编辑源码 / 'preview' 查看大图（图片块） */
  onRaw: (action: 'source' | 'preview') => void;
  onDelete: () => void;
}

function Item({ onClick, children, danger }: { onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" className={danger ? 'danger' : undefined} onClick={onClick}>
      {children}
    </button>
  );
}

export default function BlockMenu({ kind, x, y, onTurn, onOp, onRaw, onDelete }: Props) {
  return (
    <div
      className="mdw-pm-block-menu"
      style={{ left: x, top: y }}
      role="menu"
      onMouseDown={(e) => e.preventDefault()}
    >
      {TURNS.map(([id, label]) => <Item key={id} onClick={() => onTurn(id)}>{label}</Item>)}
      {kind === 'raw' || kind === 'image' ? <Item onClick={() => onRaw('source')}>编辑源码</Item> : null}
      {kind === 'image' ? <Item onClick={() => onRaw('preview')}>查看大图</Item> : null}
      {OPS.map(([op, label]) => <Item key={op} onClick={() => onOp(op)}>{label}</Item>)}
      <Item onClick={onDelete} danger>删除块</Item>
    </div>
  );
}

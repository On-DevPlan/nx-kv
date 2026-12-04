// 文档描述：作为 DocHead 工具行的左段，右段由 DocHead 渲染保存/更多。
// min-width:0 + nowrap 让长描述只省略自己，不挤走右侧工具按钮。
export interface DocDescProps {
  desc: string;
  draft: string;
  writable?: boolean;
  busy?: boolean;
  onDraft: (value: string) => void;
  onSave: () => void;
}

export default function DocDesc({
  desc,
  draft,
  writable = false,
  busy = false,
  onDraft,
  onSave,
}: DocDescProps) {
  const placeholder = '未填写——写一句这篇讲什么，列表与提示词里用它快速定位';
  return (
    <div className={'docp-desc' + (desc ? '' : ' empty')}>
      <span className="k">描述</span>
      {writable ? (
        <input
          className="docp-desc-input"
          value={draft}
          disabled={busy}
          spellCheck={false}
          placeholder={placeholder}
          aria-label="文档描述（失焦或回车保存）"
          onChange={(e) => onDraft(e.target.value)}
          onBlur={onSave}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              onDraft(desc);
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <span className="v">{desc || placeholder}</span>
      )}
    </div>
  );
}

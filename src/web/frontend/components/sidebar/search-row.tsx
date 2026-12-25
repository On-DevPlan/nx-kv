// 侧栏搜索行（#179 抽出）：命名空间切换器 + 搜索框 + 添加入口。
// 从 index.tsx 抽出的纯渲染块——状态与回调全部由 Sidebar 传入。
import { useRef } from 'react';
import { Icon } from '../icons.jsx';
import { SvgIcon } from '../../svghub/icon.jsx';

export interface SearchRowProps {
  kw: string;
  onKw: (v: string) => void;
  matchCount: number;
  onAddMenu: (e: React.MouseEvent<HTMLButtonElement>) => void;
  /** 一键收起全部 topic：折叠所有展开的仓库 / 分组行 */
  onCollapseAll?: () => void;
}

export default function SearchRow(p: SearchRowProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // 点 × 不把焦点带走：清空后直接接着输入
  const clear = () => {
    p.onKw('');
    inputRef.current?.focus();
  };
  return (
    <div className='searchrow'>
      <label className='sbox'>
        <Icon name='search' />
        <input
          ref={inputRef}
          value={p.kw}
          placeholder='搜索仓库'
          onChange={(e) => p.onKw(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') p.onKw(''); }}
        />
        {p.kw ? (
          <button
            type='button'
            className='sbox-clear'
            title='清空搜索'
            aria-label='清空搜索'
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
          >
            <SvgIcon name='x' size={11} />
          </button>
        ) : null}
      </label>
      {p.kw ? <span className='kwcount'>{p.matchCount} 个匹配</span> : null}
      <button className='iconbtn add' title='添加目录 / 新建分组' aria-label='添加目录或新建分组' onClick={p.onAddMenu}>
        <Icon name='plus' />
      </button>
      {p.onCollapseAll ? (
        <button className='iconbtn collapse-all' title='收起全部 topic' aria-label='收起全部 topic' onClick={p.onCollapseAll}>
          <Icon name='collapse-all' />
        </button>
      ) : null}
    </div>
  );
}

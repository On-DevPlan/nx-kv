// 「更多 → 命名空间详情观察」（#181）：在筛选行点「更多」打开——
// 一屏看清每个命名空间里有哪些仓库/分组、各多少项，可直接点某行切过去。
import { Modal } from '../popup/index.jsx';
import type { SidebarNs } from '../../types.js';

export interface NsObserveModalProps {
  namespaces: SidebarNs[]
  focusNs?: string
  /** key → 显示名（仓库 / 分组） */
  labelOf: (key: string) => string
  onClose: () => void
  onFocus: (id: string) => void
}

export default function NsObserveModal({ namespaces, focusNs, labelOf, onClose, onFocus }: NsObserveModalProps) {
  const list = Array.isArray(namespaces) ? namespaces : [];
  return (
    <Modal title='命名空间详情' onClose={onClose}>
      <div className='ns-observe-list'>
        {list.length ? list.map((n) => (
          // #322 反馈第3轮：整块可点切换（原先只有 head 标题行是 button 可点）。
          // onClick 收敛在行容器一层，head 保留 button 语义负责键盘可达（click 冒泡只会触发一次）。
          <div
            key={n.id}
            className={'ns-observe-row' + ((focusNs || list[0]?.id) === n.id ? ' is-current' : '')}
            role='button'
            title={`点击切换到「${n.name}」`}
            onClick={() => { onFocus(n.id); onClose(); }}
          >
            <button type='button' className='ns-observe-head'>
              <span className='ns-observe-name'>{n.pinned ? '★ ' : ''}{n.name}</span>
              <span className='ns-observe-count'>{n.items.length} 项</span>
            </button>
            <div className='ns-observe-items'>
              {n.items.length
                ? n.items.map((k) => <span key={k} className='ns-observe-chip'>{labelOf(k)}</span>)
                : <span className='ns-observe-empty'>（空）</span>}
            </div>
          </div>
        )) : <div className='setp-note'>还没有命名空间——点切换器里的「＋ 新建分组」开始。</div>}
      </div>
    </Modal>
  );
}

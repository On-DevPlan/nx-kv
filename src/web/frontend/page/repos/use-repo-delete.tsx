// 「删仓库登记」的一次确认接线：行内 del → 记下 target → 弹 DeleteQueuesModal → 回调刷新。
//
// 抽成钩子是因为页面本体（index.tsx）已经顶到行数门禁：这段职责单一（一个 state +
// 一张卡 + 一句 toast），放在页面里只是把 600 行撑到 620，看不出任何页面结构。
import { useState } from 'react';
import { useToast } from '../../components/toast/index.jsx';
import DeleteQueuesModal, { type DeleteQueuesTarget } from './delete-queues-modal.jsx';

export function useRepoDelete(onDeleted: () => Promise<unknown> | unknown) {
  const toast = useToast();
  const [target, setTarget] = useState<DeleteQueuesTarget | null>(null);
  const node = target ? (
    <DeleteQueuesModal
      target={target}
      onClose={() => setTarget(null)}
      onDone={async (r) => {
        setTarget(null);
        toast(r && r.queues
          ? `已移除登记；连带删掉 ${r.queues} 条队列、${r.tasks || 0} 条任务`
          : '已移除登记');
        await onDeleted();
      }}
    />
  ) : null;
  return {
    /** 行内「删除」：把仓库行折成确认框的 target（计数缺省按 0） */
    openRepo: (r: { id: string; name: string; queueCount?: number; taskCount?: number }) =>
      setTarget({
        kind: 'repo',
        id: r.id,
        name: r.name,
        queueCount: Number(r.queueCount) || 0,
        taskCount: Number(r.taskCount) || 0,
      }),
    node,
  };
}

// 删仓库 / 删分组的确认框：把「会连带删掉多少队列与任务」一次说清。
//
// 为什么不用 dialog()：一句 message 装不下两层意思（删的是什么 / 底下的活怎么办），
// 而这两层正是这次要解决的痛点——旧文案只说「先解绑再删」，用户得先自己去找队列。
// 现在同一张卡里给出计数，确认即连带删除（repo.remove / board.remove 的 force）。
import { useState } from 'react';
import { Modal } from '../../components/popup/index.jsx';
import { Button } from '../../components/button/index.jsx';
import './delete-queues.css';

export interface DeleteQueuesTarget {
  kind: 'repo' | 'board';
  /** 传给 DELETE 接口的 id（repo 用 id、分组用 id） */
  id: string;
  name: string;
  /** 名下队列数 / 任务数（来自 /api/repos、/api/boards 的计数） */
  queueCount: number;
  taskCount: number;
  /** 附加一行说明（仓库：磁盘文件不受影响；分组：成员回未分组） */
  detail?: string;
}

export default function DeleteQueuesModal({ target, onClose, onDone }: {
  target: DeleteQueuesTarget;
  onClose: () => void;
  onDone: (r: { queues?: number; tasks?: number }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const isBoard = target.kind === 'board';
  const hasQueues = target.queueCount > 0;
  const queues = target.queueCount;
  const tasks = target.taskCount;

  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      // 懒加载：删这两类对象只在这一次点击里发生，页面首屏不必带上服务层
      const api = await import('./api.js');
      const r = isBoard
        ? await api.deleteBoard(target.id, hasQueues)
        : await api.removeRepo(target.id, hasQueues);
      onDone((r || {}) as { queues?: number; tasks?: number });
    } catch (e) {
      setErr(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      size="sm"
      title={isBoard ? '删除分组' : '删除仓库登记'}
      busy={busy}
      onClose={busy ? null : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>取消</Button>
          <Button danger disabled={busy} onClick={submit}>
            {busy ? '删除中…' : (isBoard ? '删除分组' : '删除登记')}
          </Button>
        </>
      }
    >
      <div className="rp-del-confirm">
        <p className="rp-del-lead">
          {isBoard ? '即将删除分组' : '即将移除登记'}「<b>{target.name}</b>」。
        </p>

        {hasQueues ? (
          <div className="rp-del-queues">
            <p className="rp-del-queues-head">
              {`会一并删除${isBoard ? '它产生的' : '它名下的'} `}
              <b>{queues}</b>
              {' 条队列'}
              {tasks > 0 ? (
                <>
                  {'与其中的 '}
                  <b>{tasks}</b>
                  {' 条任务'}
                </>
              ) : (
                '（其中还没有任务）'
              )}
            </p>
            <p className="rp-del-queues-hint">
              {`队列是任务的容器：${isBoard ? '分组' : '登记'}删掉之后这些队列没有宿主，` +
                '任务也不会再出现在任何列表里。这一步不可恢复。'}
            </p>
          </div>
        ) : (
          <p className="rp-del-none">
            {isBoard ? '这个分组还没有产生队列，' : '名下没有队列，'}删除不影响任何任务。
          </p>
        )}

        <p className="rp-del-detail">
          {target.detail || (isBoard
            ? '组里的仓库仍留在中心清单里，只是少了一份归属。'
            : '仅移除登记，磁盘文件不受影响；各分组里的归属同步摘除。')}
        </p>

        {err ? <p className="rp-del-err">{err}</p> : null}
      </div>
    </Modal>
  );
}

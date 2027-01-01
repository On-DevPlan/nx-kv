// 任务链（history / fork 派生）状态与导航。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getTaskChain } from './api.js';
import type { LocalTask, LocalTopic } from '../../types.js';
import type { AppSlice, ChainApi, ChainApiItem, HistorySnapshot } from './task-utils.js';

interface UseChainArgs {
  task: string;
  taskRow: LocalTask | null;
  topicKey: string;
  topic: LocalTopic | null;
  groupAnchored: boolean;
  groupId?: string;
  app: AppSlice;
  historyId: number | null;
}

export function useChain({
  task, taskRow, topicKey, topic, groupAnchored, groupId,
  app, historyId,
}: UseChainArgs) {
  const [chainApi, setChainApi] = useState<ChainApi | null>(null);
  // 链请求是否已定论（成功或失败）：页面据此决定要不要自己兜底再拉一次。
  const [chainSettled, setChainSettled] = useState(false);
  useEffect(() => {
    if (task == null) {
      setChainApi(null);
      setChainSettled(false);
      return undefined;
    }
    let cancelled = false;
    // 换任务 → 上一次的链不作数（标记页据此知道「页面那条链还没定论」）
    setChainSettled(false);
    // 寻址用 key 不用 cwd：cwd 可能为空（组队列），会解析到别的队列而 404；
    // 用 key 也让本页与「评论锚」那条链请求**逐字同一个 URL**（同一条反馈链只拉一次）。
    const q = topicKey
      ? `key=${encodeURIComponent(topicKey)}&id=${Number(task)}`
      : `cwd=${encodeURIComponent(topic?.cwd || '')}&id=${Number(task)}`;
    getTaskChain(q)
      .then((d) => {
        if (!cancelled) setChainApi(d);
      })
      .catch(() => {
        if (!cancelled) setChainApi(null);
      })
      .finally(() => {
        if (!cancelled) setChainSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [task, topicKey, topic?.cwd, taskRow?.history?.length, taskRow?.forkOf, taskRow?.reopenCount]);

  const historyNode = useMemo<HistorySnapshot | null>(() => {
    if (historyId == null || !taskRow) return null;
    const want = Number(historyId);
    return (taskRow.history || []).find((h: HistorySnapshot) => Number(h.id) === want) || null;
  }, [historyId, taskRow]);

  // #144 反馈只在链尖：已有任何派生子任务（后续轮次 / 评论派生）就不再是最新一轮，
  // 反馈入口收起并指到最新一轮——在过去的轮次上反馈会把链分叉。
  const chainChildren: ChainApiItem[] = Array.isArray(chainApi?.children) ? chainApi.children : [];
  const isChainTip = chainChildren.length === 0;
  const latestChild = chainChildren.length ? chainChildren[chainChildren.length - 1] ?? null : null;

  const openLatestRound = useCallback(() => {
    if (!latestChild || !app.openPage) return;
    // 组锚定页保持组锚（任务还在本组，只是看最新一轮）
    if (groupAnchored) app.openPage({ groupId, task: String(latestChild.id), name: `#${latestChild.id}` });
    else app.openPage({
      dirKey: String(latestChild.key || topicKey || ''),
      task: String(latestChild.id),
      name: `#${latestChild.id}`,
    });
  }, [latestChild, app.openPage, groupAnchored, groupId, topicKey]);

  return {
    chainApi, chainSettled, historyNode, chainChildren, isChainTip, latestChild, openLatestRound,
  };
}

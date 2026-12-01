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
  useEffect(() => {
    if (task == null) {
      setChainApi(null);
      return undefined;
    }
    let cancelled = false;
    const q = `cwd=${encodeURIComponent(topic?.cwd || '')}&id=${Number(task)}`;
    getTaskChain(q)
      .then((d) => {
        if (!cancelled) setChainApi(d);
      })
      .catch(() => {
        if (!cancelled) setChainApi(null);
      });
    return () => {
      cancelled = true;
    };
  }, [task, topic?.cwd, taskRow?.history?.length, taskRow?.forkOf, taskRow?.reopenCount]);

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
    chainApi, historyNode, chainChildren, isChainTip, latestChild, openLatestRound,
  };
}

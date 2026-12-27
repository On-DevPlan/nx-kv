// 列表（lite 模式）不带回填正文：任务详情按需单独取一条（渐进式加载）。
// 打开任务页 / 评论页时只拉这一条，全文由 localtask.show（GET /api/localtasks/item）给。
import { useEffect, useState } from 'react';
import { findTaskItem } from '../../api/tasks.js';
import type { LocalTask } from '../../types.js';

/** 按 (topicKey, taskId) 取单条任务的完整视图；未就绪 / 取不到返回 null。 */
export function useTaskDetail(topicKey: string, taskId: string | number | null | undefined): LocalTask | null {
  const id = /^\d+$/.test(String(taskId ?? '')) ? Number(taskId) : 0;
  const [detail, setDetail] = useState<LocalTask | null>(null);
  useEffect(() => {
    setDetail(null);
    if (!id || !topicKey) return undefined;
    let alive = true;
    findTaskItem(`key=${encodeURIComponent(topicKey)}&id=${id}`).then((d) => {
      if (alive) setDetail((d as LocalTask) || null);
    });
    return () => { alive = false; };
  }, [id, topicKey]);
  return detail;
}

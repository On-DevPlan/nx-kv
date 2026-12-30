// 文档页的 @ 引用导航与搜索范围：
//   · 范围 = 当前文档的归属（仓库 / 组）——文档按 docs.bindings 宿主视图，任务取面板快照；
//   · 点击正文里的 nxkv://task|ref|repo → 开对应任务页 / 文档页 / 仓库队列。
// 从 page/doc/index.tsx 抽出（单文件行数门禁）。
import { useCallback, useMemo } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { useApp } from '../../app-context.jsx';
import { useToast } from '../../components/toast/index.jsx';
import { parseMentionHref } from '../../modules/md/attach-mention.js';
import { tasksForScope } from '../../modules/md/mention-scope.js';
import type { MentionScope, TaskOption } from '../../components/md/attachments/attach-common.js';
import type { WikiNav } from './use-wiki-nav.js';

export interface DocMentionNav {
  scope: MentionScope;
  taskOptions: TaskOption[];
  openMention: (href: string) => void;
  onShellClick: (e: ReactMouseEvent<HTMLElement>) => void;
  openTask: (topicKey: string, seq: number) => void;
  openDoc: (refId: string) => void;
}

export function useDocMention({
  repoKey,
  boardKey,
  docId,
  docRefId,
  openByDocId,
  onNavClick,
}: {
  repoKey?: string;
  boardKey?: string;
  docId?: string;
  docRefId?: string;
  openByDocId: WikiNav['openByDocId'];
  onNavClick: WikiNav['onClick'];
}): DocMentionNav {
  const app = useApp();
  const toast = useToast();

  // 搜索范围：仓库自己的文档 / 组域文档集；任务从面板快照里按主题取。
  const scope = useMemo(() => {
    const boards = (app.repoData && app.repoData.boards) || [];
    const board = boardKey
      ? boards.find((b: { id?: string; key?: string; name?: string }) =>
          String(b.id) === boardKey ||
          String(b.key || '') === boardKey ||
          String(b.name || '').toLowerCase() === boardKey.toLowerCase())
      : null;
    const groupKey = repoKey ? '' : String((board && board.key) || boardKey || '');
    const topicKey = repoKey
      ? String(((app.rows || []).find((t: any) => String(t.repo?.key || '') === repoKey) || {}).key || '')
      : '';
    const excludeRefId = String(docRefId || docId || '').replace(/^ref:/, '');
    return {
      repoKey: repoKey || undefined,
      groupKey: groupKey || undefined,
      topicKey: topicKey || undefined,
      excludeRefId: excludeRefId || undefined,
    };
  }, [app.rows, app.repoData, repoKey, boardKey, docRefId, docId]);

  const taskOptions = useMemo(
    () => tasksForScope(
      (app.rows || []) as never,
      ((app.repoData && app.repoData.boards) || []) as never,
      scope,
    ),
    [app.rows, app.repoData, scope],
  );

  const openTask = useCallback((topicKey: string, seq: number) => {
    if (!topicKey || !seq) return;
    if (app.openPage) app.openPage({ dirKey: topicKey, task: String(seq), name: `#${seq}` });
    else app.onNavigate?.(`#/dir/${encodeURIComponent(topicKey)}?task=${encodeURIComponent(String(seq))}`);
  }, [app]);

  const openDoc = useCallback((refId: string) => {
    if (refId) void openByDocId('ref:' + refId);
  }, [openByDocId]);

  const openMention = useCallback((href: string) => {
    const target = parseMentionHref(href);
    if (!target) return;
    if (target.kind === 'repo') {
      const topicHit = (app.rows || []).find((t: any) => String(t.repo?.key || '') === target.id);
      app.onNavigate?.(topicHit?.key ? `#/dir/${encodeURIComponent(topicHit.key)}` : '#/repos');
      return;
    }
    if (target.kind === 'ref') {
      openDoc(target.id);
      return;
    }
    for (const t of app.rows || []) {
      const hit = (t.tasks || []).find((x: any) => Number(x.rowId) === target.id);
      if (!hit) continue;
      openTask(t.key, Number(hit.id));
      return;
    }
    toast('引用指向的任务已不存在');
  }, [app.rows, openDoc, openTask, toast]);

  // 预览容器的事件委托：[data-nxkv] 走 @ 引用跳转，其余（双链）交给 wiki 导航。
  const onShellClick = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    const el = e.target as HTMLElement;
    const a = el.closest?.('[data-nxkv]');
    if (a) {
      e.preventDefault();
      openMention(a.getAttribute('data-nxkv') || '');
      return;
    }
    onNavClick(e);
  }, [onNavClick, openMention]);

  return { scope, taskOptions, openMention, onShellClick, openTask, openDoc };
}
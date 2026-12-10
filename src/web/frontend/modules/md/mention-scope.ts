// @ 引用面板的搜索范围：把面板快照（主题 + 任务）折成「当前主题的任务 / 文档」。
// 纯函数，零 IO——任务搜索沿用 topic 页同一份 filterTasks 口径（调用方自己筛）。
import type { MentionScope, TaskOption } from '../../components/md/attachments/attach-common.js';

/** 面板快照里够用的主题行（LocalTopic 的最小投影）。 */
export interface MentionTopicRow {
  key: string;
  name?: string;
  repo?: { key?: string; name?: string } | null;
  tasks?: MentionTaskRow[];
}

/** 面板快照里够用的任务行（seq / 全局 id / 组标记）。 */
export interface MentionTaskRow {
  id: number;
  rowId?: number;
  text?: string;
  status?: string;
  boardMark?: string;
  boardKey?: string;
  deletedAt?: string;
}

/** 面板快照里够用的组行。 */
export interface MentionBoardRow {
  id?: string;
  key?: string;
  name?: string;
  repos?: Array<{ key?: string }>;
}

const boardMatches = (task: MentionTaskRow, board: MentionBoardRow): boolean => {
  const mark = String(task.boardMark || task.boardKey || '');
  if (!mark) return false;
  return [board.id, board.key, board.name]
    .filter(Boolean)
    .some((v) => String(v) === mark);
};

const toOption = (t: MentionTaskRow, topicKey: string): TaskOption => ({
  id: t.id,
  text: t.text,
  status: t.status,
  taskId: Number(t.rowId) || 0,
  topicKey,
});

/**
 * 当前主题可引用的任务：topicKey 优先；组按成员仓库 + 组标记筛；最后回落到 repoKey。
 * 排除本任务自己与被软删的条目。
 */
export function tasksForScope(
  rows: readonly MentionTopicRow[] | null | undefined,
  boards: readonly MentionBoardRow[] | null | undefined,
  scope?: MentionScope | null,
): TaskOption[] {
  const topics: readonly MentionTopicRow[] = Array.isArray(rows) ? rows : [];
  const allBoards: readonly MentionBoardRow[] = Array.isArray(boards) ? boards : [];
  let picked: Array<{ topicKey: string; task: MentionTaskRow }> = [];
  if (scope?.topicKey) {
    const t = topics.find((x) => x.key === scope.topicKey);
    const key = t?.key || scope.topicKey;
    picked = (t?.tasks || []).map((task) => ({ topicKey: key, task }));
  } else if (scope?.groupKey) {
    const board = allBoards.find((b) => [b.id, b.key, b.name].some((v) => String(v || '') === scope.groupKey));
    const members = new Set((board?.repos || []).map((r) => String(r.key || '')).filter(Boolean));
    for (const t of topics) {
      const rk = String(t.repo?.key || '');
      if (!rk || !members.has(rk)) continue;
      for (const task of t.tasks || []) {
        if (board && boardMatches(task, board)) picked.push({ topicKey: t.key, task });
      }
    }
  } else if (scope?.repoKey) {
    const t = topics.find((x) => String(x.repo?.key || '') === scope.repoKey);
    const key = t?.key || '';
    picked = (t?.tasks || []).map((task) => ({ topicKey: key, task }));
  }
  const exclude = scope?.excludeTaskId == null ? '' : String(scope.excludeTaskId);
  return picked
    .filter(({ task }) => !task.deletedAt && String(task.id) !== exclude)
    .map(({ topicKey, task }) => toOption(task, topicKey));
}
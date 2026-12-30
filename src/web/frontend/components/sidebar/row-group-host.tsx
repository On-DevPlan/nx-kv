// 侧栏行菜单的成组入口：仓库行「快速成组」「快速加入某个组」+ 看板行「添加成员」。
// 状态与弹窗挂载收在这里（index.tsx 只留一行接线，守住行数门禁）；
// 「添加成员」直接复用组面板同款 MemberPicker。
import { useState } from 'react';
import MemberPicker from '../board/member-picker.jsx';
import QuickGroupModal from '../board/quick-group-modal.jsx';
import QuickJoinModal from '../board/quick-join-modal.jsx';
import type { BoardRow, RepoRow } from '../../types.js';
import type { BoardRecord } from '../../page/repos/repo-table.js';

export interface RowGroupTarget {
  key?: string;
  id?: string;
  name?: string;
}

export interface RowGroupHostDeps {
  repos?: RepoRow[] | null;
  boards?: BoardRow[] | null;
  refreshRepos?: () => Promise<void>;
  refreshLocal?: () => Promise<void>;
}

export function useRowGroupHost({ repos, boards, refreshRepos, refreshLocal }: RowGroupHostDeps) {
  const [quickGroup, setQuickGroup] = useState<{ key: string; name: string } | null>(null);
  const [quickJoin, setQuickJoin] = useState<{ key: string; name: string } | null>(null);
  const [memberBoardId, setMemberBoardId] = useState('');
  const board = memberBoardId ? (boards || []).find((b) => b.id === memberBoardId) : undefined;

  // 归属 / 队列都变了：看板清单与本机 topic 一起刷
  const refresh = async (): Promise<void> => {
    await Promise.all([refreshRepos?.(), refreshLocal?.()]);
  };

  const node = (
    <>
      {quickGroup ? (
        <QuickGroupModal
          source={quickGroup}
          repos={repos || []}
          onClose={() => setQuickGroup(null)}
          onDone={refresh}
        />
      ) : null}
      {quickJoin ? (
        <QuickJoinModal
          source={quickJoin}
          boards={boards || []}
          onClose={() => setQuickJoin(null)}
          onDone={refresh}
        />
      ) : null}
      {board ? (
        <MemberPicker
          board={board as unknown as BoardRecord}
          boards={(boards || []) as unknown as never[]}
          repos={(repos || []) as unknown as never[]}
          onClose={() => setMemberBoardId('')}
          onChanged={refresh}
        />
      ) : null}
    </>
  );

  return {
    node,
    onQuickGroup: (row: RowGroupTarget) => {
      const key = String(row.key || '');
      if (key) setQuickGroup({ key, name: String(row.name || key) });
    },
    onQuickJoin: (row: RowGroupTarget) => {
      const key = String(row.key || '');
      if (key) setQuickJoin({ key, name: String(row.name || key) });
    },
    onAddMembers: (row: RowGroupTarget) => {
      const id = String(row.id || '');
      if (id) setMemberBoardId(id);
    },
  };
}

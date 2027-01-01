// 侧边栏的菜单装配：行菜单（⋯ / 右键）+「＋」菜单。
// （设置在**浮动设置面板** modules/settings/panel.jsx，不在这里）
//
// 只回答「菜单里有什么」——怎么弹、怎么关、键盘怎么走，在 components/popup 的 PopMenu；
// 菜单项点了之后改什么，由调用方传进来的回调决定。
import { api } from '../../api/client.js';
import type { Prefs, RepoRow } from '../../types.js';
import type { DialogFn, PopMenuItem } from '../popup/index.js';
import type { SideRow } from './model.js';
import { ensureQueueAndGo } from './queue-nav.js';
import { isPinned, pinPatch, unpinPatch } from './pin.js';

/** rowMenuItems 的入参（菜单内容按行类型装配）。 */
export interface RowMenuArgs {
  row: SideRow;
  prefs?: Partial<Prefs>;
  patchPrefs?: (patch: Partial<Prefs> | ((prev: Prefs) => Partial<Prefs>)) => void;
  onNavigate?: (hash: string) => void;
  onDataChanged?: () => void;
  refreshLocal?: () => Promise<void>;
  toast: (msg: string) => void;
  dialog: DialogFn;
  /** 仓库行「快速成组」：父级弹建组表单（名称 + 仓库勾选） */
  onQuickGroup?: (row: SideRow) => void;
  /** 仓库行「快速加入某个组」：父级弹已有看板选择器 */
  onQuickJoin?: (row: SideRow) => void;
  /** 看板行「添加成员」：父级弹成员选择器 */
  onAddMembers?: (row: SideRow) => void;
  /** 侧栏仓库清单：看板行菜单列成员仓库的快速跳转用 */
  repos?: RepoRow[] | null;
}

async function openInExplorer(row: SideRow, toast: (msg: string) => void): Promise<void> {
  const id = String(row.repoId || row.key || '');
  if (!id) {
    toast('这个仓库没有可打开的目录');
    return;
  }
  try {
    await api('/api/repos/open', { method: 'POST', body: { id } });
  } catch (err) {
    toast('打开目录失败: ' + (err as Error).message);
  }
}

/** 仓库行 / 看板行的菜单项 */
export function rowMenuItems({ row, prefs = {}, patchPrefs, onNavigate, onDataChanged, refreshLocal, toast, dialog, onQuickGroup, onQuickJoin, onAddMembers, repos }: RowMenuArgs): PopMenuItem[] {
  if (row.type === 'repo') {
    const pinned = isPinned(prefs, row);
    // 快速跳转：跳到所属各分组的 topic 页（组页）；超过上限只列前几个
    const groupJumps: PopMenuItem[] = (row.boards || [])
      .filter((b) => b && (b.id || b.key))
      .slice(0, 6)
      .map((b) => ({
        label: `分组 topic · ${b.name || b.key || b.id}`,
        icon: 'board',
        onClick: () => onNavigate?.('#/group/' + encodeURIComponent(String(b.id || b.key))),
      }));
    return [
      { label: '查看仓库属性', icon: row.repoType === 'ref' ? 'repo-ref' : 'repo', onClick: () => onNavigate?.('#/repo/' + encodeURIComponent(String(row.key || row.repoId || ''))) },
      // 没队列的仓库也能进详情：先建队列再跳（幂等，见 queue-nav.js）
      { label: '打开工作台（topic）', icon: 'folder', onClick: () => ensureQueueAndGo({ row, onNavigate, refreshLocal, toast }) },
      { label: '在文件资源管理器中打开', icon: 'open', onClick: () => void openInExplorer(row, toast) },
      ...(groupJumps.length ? [{ kind: 'heading' as const, label: '快速跳转到分组 topic' }, ...groupJumps] : []),
      // 参考仓库不进组（与成员选择器同一口径）
      ...(row.repoType === 'ref'
        ? []
        : [
            { label: '快速成组（拉入其他仓库）…', icon: 'board', onClick: () => onQuickGroup?.(row) },
            { label: '快速加入某个组…', icon: 'users', onClick: () => onQuickJoin?.(row) },
          ]),
      'sep',
      {
        label: pinned ? '取消置顶' : '置顶',
        icon: pinned ? 'pin-filled' : 'pin',
        onClick: () => patchPrefs?.((prev) => (pinned ? unpinPatch(prev, row) : pinPatch(prev, row))),
      },
    ];
  }

  if (row.type === 'board') {
    const repoName = new Map((repos || []).map((r) => [r.key, r.name]));
    const memberJumps: PopMenuItem[] = (row.members || [])
      .filter(Boolean)
      .slice(0, 8)
      .map((k) => ({
        label: `仓库属性 · ${repoName.get(k) || k}`,
        icon: 'repo',
        onClick: () => onNavigate?.('#/repo/' + encodeURIComponent(k)),
      }));
    return [
      { label: '打开该组 topic', icon: 'board', onClick: () => onNavigate?.('#/group/' + encodeURIComponent(String(row.id || row.key))) },
      { label: '添加成员…', icon: 'users', onClick: () => onAddMembers?.(row) },
      { label: '在仓库页打开该看板', icon: 'repo', onClick: () => onNavigate?.('#/repos?board=' + encodeURIComponent(String(row.id || row.key))) },
      ...(memberJumps.length ? [{ kind: 'heading' as const, label: '快速跳转到成员仓库' }, ...memberJumps] : []),
      'sep',
      {
        label: '删除看板（成员仓库回到未分组）', icon: 'trash', danger: true, onClick: async () => {
          const ok = await dialog({
            title: `删除看板「${row.name}」`,
            message: `它的 ${row.count} 个仓库会回到未分组（登记不动）。`,
            danger: true,
            okText: '删除',
          });
          if (!ok) return;
          try {
            await api(`/api/boards/${encodeURIComponent(String(row.id))}`, { method: 'DELETE', body: {} });
            if (onDataChanged) onDataChanged();
          } catch (err) {
            // catch 变量是 unknown：只取 message
            toast('删除失败: ' + (err as Error).message);
          }
        },
      },
    ];
  }

  return []; // #190 全局任务池已删除
}

/** addMenuItems 的入参：三个入口都交给调用方弹自己的表单（#193 对齐 repos 页）。 */
export interface AddMenuArgs {
  /** 登记仓库：打开 repos 页同款的添加仓库表单弹窗（path 探测 / key 归一 / 名称描述） */
  onAddRepo?: () => void;
  /** 新建看板：打开带「名称 + 初始描述」的表单弹窗 */
  onNewBoard?: () => void;
  /** #167：新建侧栏分区（namespace） */
  onNewNs?: () => void;
}

/** 搜索框右侧「＋」的菜单项（#193：不再用单输入对话框——登记仓库少 key 必挂） */
export function addMenuItems({ onAddRepo, onNewBoard, onNewNs }: AddMenuArgs): PopMenuItem[] {
  return [
    { label: '登记仓库…', icon: 'folder', onClick: () => onAddRepo?.() },
    { label: '新建看板（项目组）…', icon: 'plus', onClick: () => onNewBoard?.() },
    'sep',
    { label: '新建分区（namespace）…', icon: 'flow', onClick: () => onNewNs?.() },
  ];
}

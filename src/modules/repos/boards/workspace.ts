// board.workspace：把一个组导出成 VSCode 多根工作区（.code-workspace）。
//
// 为什么是「导出文件」而不是「往本机写文件」：VSCode 工作区本来就是给人双击打开的
// 本地文件，面板点一下直接下载最顺手；CLI 侧打印全文，`> x.code-workspace` 即可落盘。
//
// 覆盖范围与「这个组在面板上看到的」一致：
//   folders    = 组成员的本地路径（占位成员没有本地路径 → 进 missing，不编造路径）
//   refFolders = 组级参考仓库 + 每个成员自己绑定的参考仓库（includeRefs 时才带），
//                按路径去重（同一个参考仓库同时挂在组和仓库上是合法的，文件里只出现一次）
import { badInput } from '../../../core/errors.js';
import { getBoard } from './core.js';
import { refReposOfBoard, refReposOfRepo } from '../ref.js';

/** 工作区里的一根文件夹。 */
export interface WorkspaceFolder {
  /** VSCode 侧栏显示名 */
  name: string;
  /** 本地绝对路径 */
  path: string;
}

export interface WorkspaceExportResult {
  board: { id: string; name: string };
  /** 下载文件名（组名去掉 Windows 非法字符 + .code-workspace） */
  fileName: string;
  /** 文件全文（JSON 字符串，2 空格缩进；CLI 直接打印它） */
  content: string;
  folders: WorkspaceFolder[];
  refFolders: WorkspaceFolder[];
  /** 没有本地路径、因此没进工作区的成员（占位成员 / 已丢登记） */
  missing: Array<{ key: string; name: string; reason: string }>;
  includeRefs: boolean;
}

/** 路径去重键：大小写与分隔符归一（VSCode 自己也会去重，但文件里不该出现两遍）。 */
const pathKey = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/**
 * @param idOrKey 组 id / key / 名称（与 board.get 同一套定位）
 * @param opts.includeRefs 是否把参考仓库一并导出
 */
export async function exportBoardWorkspace(
  idOrKey: unknown,
  { includeRefs = false }: { includeRefs?: unknown } = {},
): Promise<WorkspaceExportResult> {
  const board = await getBoard(idOrKey);
  const wantRefs = includeRefs === true || includeRefs === '1' || includeRefs === 'true';

  const folders: WorkspaceFolder[] = [];
  const refFolders: WorkspaceFolder[] = [];
  const missing: WorkspaceExportResult['missing'] = [];
  const seen = new Set<string>();
  const collect = (into: WorkspaceFolder[], name: string, rawPath: string): void => {
    const p = String(rawPath || '').trim();
    if (!p) return;
    const k = pathKey(p);
    if (seen.has(k)) return;
    seen.add(k);
    into.push({ name: name || p, path: p });
  };

  for (const m of board.repos) {
    if (!String(m.path || '').trim()) {
      missing.push({ key: m.key, name: m.name, reason: '本机没有这条仓库的登记（占位成员）' });
      continue;
    }
    collect(folders, m.name, m.path);
  }

  if (wantRefs) {
    // 组级参考仓库（组内共享）
    const boardRefs = await refReposOfBoard(board.id).catch(() => null);
    for (const r of boardRefs?.refRepos || []) collect(refFolders, r.name, r.path);
    // 成员自己直接绑定的参考仓库（与「组级」互相独立，两处都真实存在就都收，按路径去重）
    for (const m of board.repos) {
      if (!m.id) continue;
      const own = await refReposOfRepo(m.id).catch(() => null);
      for (const r of own?.direct || []) collect(refFolders, r.name, r.path);
    }
  }

  if (!folders.length && !refFolders.length) {
    throw badInput(
      `组「${board.name}」没有可导出的本地路径：成员要么是占位成员，要么没登记 path。`
      + '先在仓库管理页把成员补齐（或 clone）再导出。',
    );
  }

  const ws = {
    folders: [...folders, ...refFolders].map((f) => ({ name: f.name, path: f.path })),
    settings: {},
  };
  const safeName = board.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'workspace';
  return {
    board: { id: board.id, name: board.name },
    fileName: `${safeName}.code-workspace`,
    content: JSON.stringify(ws, null, 2) + '\n',
    folders,
    refFolders,
    missing,
    includeRefs: wantRefs,
  };
}

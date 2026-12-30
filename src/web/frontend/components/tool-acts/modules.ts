// group / dir / task / doc 工具区模块表（#139/#143，参考 nx-ft toolbar-modules）。
// 判定只此一处：栏渲染与编排面板共用，零 React 依赖。
//
// 规则：数组次序 = 工具栏渲染次序；visible=false → 收入「更多」；
// more 与主按钮 noHide；section='more' 默认进更多（visible 缺省 false）。
//
// #216：工具栏按「作用域」共享配置——dir 与 group 的 topic 主页共用一份（topic），
// 开发仓库行与参考仓库行共用一份（repos-row）。作用域内是**并集**模块表：
// 某项只在部分 kind 存在（only），编排时照样保存，只是别的 kind 不渲染。

/** 工具区的种类（kind）。 */
export type ToolActsKind = 'dir' | 'group' | 'task' | 'doc' | 'repos' | 'repos-row' | 'repos-row-ref';

/** 模块表的一项（静态声明）。 */
export interface ToolModule {
  id: string;
  label: string;
  /** 按钮/菜单项前的图标（资产名，见 svghub 目录）；空 = 纯文字 */
  icon?: string;
  section?: string;
  noHide?: boolean;
  menuGroup?: string;
  danger?: boolean;
  /** 锁末位（主按钮之类不可被挪到后面） */
  lockLast?: boolean;
  /** 固定位（#383）：不可隐藏、不可拖走，编排面板里显示锁（仓库行的 编辑 / 打开 / ⋯） */
  pinned?: boolean;
  /** 锁进「更多」（#383）：不可上栏、不可隐藏——删除这类危险动作不和主操作并排 */
  lockMore?: boolean;
  /** 「更多」按钮渲染成纯图标（文案由 titles.more 给，如「行内操作：仓库名」） */
  iconOnly?: boolean;
  /** 显式默认进「更多」 */
  defaultInMore?: boolean;
  /** 只在这些 kind 存在（缺省 = 本作用域所有 kind 都有）；#216 共享配置用 */
  only?: string[];
  /** 按 kind 覆盖文案（共享模块表时保留各页叫法）；#216 */
  labelByKind?: Record<string, string>;
  /** 插件贡献的动作：所属插件 id（宿主模块没有）。 */
  pluginId?: string;
  /** 插件贡献的动作：所属插件名（编排面板里标注来源）。 */
  pluginName?: string;
  /** 插件贡献的动作：说明文案（悬浮提示）。 */
  description?: string;
}

/** 编排后的一项（存 localStorage 的布局条目）。 */
export interface LayoutItem {
  id: string;
  visible?: boolean;
}

/** topic 主页（repo 主题页 = dir / 组主题页 = group）共用的模块表。 */
export const TOPIC_MODULES: ToolModule[] = [
  { id: 'new', label: '新建页', labelByKind: { group: '新增任务' }, icon: 'plus', section: 'primary', noHide: true },
  { id: 'import', label: '导入', icon: 'import', section: 'bar' },
  { id: 'progress', label: '进程', icon: 'progress', section: 'bar' },
  // 组页独有：挑项目加进这个组
  { id: 'addMember', label: '添加成员', icon: 'users', section: 'bar', only: ['group'] },
  { id: 'orch', label: '编排', icon: 'flow', section: 'bar' },
  // #126：草稿开关作用于选中的任务（没选中时给提示），默认在工具栏可见
  { id: 'plan', label: '草稿态', icon: 'pin', section: 'bar' },
  { id: 'more', label: '更多', icon: 'dots', section: 'bar', noHide: true },
  { id: 'refs', label: '查看列表', icon: 'list', section: 'more' },
  // #165：持续 get（waitgoal）配置收进 topic 主页「更多」——按主题粒度控制，不再放仓库管理页
  // #250：组页与 repo 页对齐，组里先选成员项目再开同一颗配置弹窗
  { id: 'getloop', label: '持续 get', icon: 'refresh', section: 'more' },
  // #208：回收站——软删任务可恢复/彻底清除（编辑页删除已去二次确认，撤回走 5 秒弹窗）
  { id: 'trash', label: '回收站', icon: 'trash', section: 'more' },
];

// MD 任务编辑器工具区（#143）：默认头栏只留 新任务 / 提交 / 更多；
// 次级动作默认进更多，可编排提到工具栏。menuGroup 仅影响更多菜单分层。
export const TASK_MODULES: ToolModule[] = [
  { id: 'new', label: '新任务', icon: 'plus', section: 'primary', noHide: true },
  { id: 'submit', label: '提交', icon: 'send', section: 'primary', noHide: true },
  { id: 'more', label: '更多', icon: 'dots', section: 'bar', noHide: true },
  { id: 'mode', label: '源码模式', icon: 'code', section: 'more', menuGroup: 'edit' },
  { id: 'img', label: '插入图片', icon: 'img', section: 'more', menuGroup: 'edit' },
  { id: 'att', label: '添加附件', icon: 'clip', section: 'more', menuGroup: 'edit' },
  { id: 'import', label: '导入', icon: 'import', section: 'more', menuGroup: 'edit' },
  { id: 'draft', label: '存草稿', icon: 'save', section: 'more', menuGroup: 'edit' },
  { id: 'chain', label: '任务链', icon: 'chain', section: 'more', menuGroup: 'task' },
  { id: 'clone', label: '克隆任务', icon: 'copy', section: 'more', menuGroup: 'task' },
  { id: 'fork', label: 'Fork 任务', icon: 'fork', section: 'more', menuGroup: 'task' },
  // #131：plan 态开关放在任务页「更多」里（与「标为完成」同组）——
  // 用户在任务详情页就能把这条任务转成草稿态 / 转回待领取，不用回目录页。
  { id: 'plan', label: '转为草稿', icon: 'pin', section: 'more', menuGroup: 'task' },
  { id: 'complete', label: '标为完成', icon: 'check', section: 'more', menuGroup: 'task' },
  // #208：回收站——软删任务可恢复/彻底清除（编辑页删除已去二次确认，撤回走 5 秒弹窗）
  { id: 'trash', label: '回收站', icon: 'trash', section: 'more', menuGroup: 'task' },
  { id: 'cancel-task', label: '取消任务', icon: 'ban', section: 'more', menuGroup: 'task', danger: true },
  // #380：不强制先划段落——有选区评选区，没有就默认评整篇
  { id: 'mark', label: '评论', icon: 'comment', section: 'more', menuGroup: 'task', description: '有选区评选区，无选区评整篇' },
  { id: 'delete', label: '删除', icon: 'trash', section: 'more', menuGroup: 'task', danger: true },
  { id: 'preview', label: '预览提示词', icon: 'eye', section: 'more', menuGroup: 'view' },
  { id: 'prog', label: '进程', icon: 'progress', section: 'more', menuGroup: 'view' },
  { id: 'source', label: '原文', icon: 'doc', section: 'more', menuGroup: 'view' },
  { id: 'shortcuts', label: '快捷键', icon: 'keyboard', section: 'more', menuGroup: 'view' },
];

// MD 文档编辑器（#143）：默认「保存 · 更多」（与 task 主按钮在左、更多靠右同构）；
// 次级动作可编排上栏。
export const DOC_MODULES: ToolModule[] = [
  { id: 'save', label: '保存', icon: 'save', section: 'primary', noHide: true },
  { id: 'more', label: '更多', icon: 'dots', section: 'bar', noHide: true },
  { id: 'mode', label: '源码模式', icon: 'code', section: 'more', menuGroup: 'edit' },
  { id: 'rename', label: '重命名', icon: 'rename', section: 'more', menuGroup: 'doc' },
  { id: 'delete', label: '删除', icon: 'trash', section: 'more', menuGroup: 'doc', danger: true },
  { id: 'list', label: '文字列表', icon: 'list', section: 'more', menuGroup: 'view' },
];

// 仓库管理页头部（#145/#147）：默认只留「登记仓库 · 刷新队列 · 管理」。
// #383：more 改叫「管理」（sliders 图标）——它装的是全局管理动作（分组 / 参考仓库 / 导入导出），
// 和行内「⋯」、组条「本组 ▾」是三层不同容器，不再都叫「更多」。
export const REPOS_MODULES: ToolModule[] = [
  { id: 'add', label: '登记仓库', icon: 'plus', section: 'primary', noHide: true },
  { id: 'queues', label: '刷新队列', icon: 'refresh', section: 'bar' },
  { id: 'more', label: '管理', icon: 'sliders', section: 'bar', noHide: true },
  { id: 'boards', label: '分组管理', icon: 'board', section: 'more', menuGroup: 'manage' },
  { id: 'refs', label: '参考仓库管理', icon: 'repo-ref', section: 'more', menuGroup: 'manage' },
  { id: 'transfer', label: '导入导出', icon: 'transfer', section: 'more', menuGroup: 'manage' },
];

// 仓库表**行内**动作（#148）：开发仓库（repos-row）与参考仓库（repos-row-ref）共用一份布局。
// #216：同步/打开/编辑上栏，绑定… 收进「更多」；「对齐 remote」是开发仓库专有（only），
// 参考仓库侧不渲染。
// #375：组视图的「移出本组」也收进「更多」——只在分组视图有意义，页面侧按实例 hide。
// #383：编辑 / 打开 / ⋯ 是固定位（不可隐藏、不可拖走）；删除从栏上降级进「⋯」底部（lockMore
// + danger），对齐 remote / 移出本组同列——危险项永远不和主操作并排。
export const REPOS_ROW_MODULES: ToolModule[] = [
  { id: 'sync', label: '同步', icon: 'refresh', section: 'bar', only: ['repos-row-ref'] },
  { id: 'edit', label: '编辑', icon: 'edit', section: 'bar', noHide: true, pinned: true },
  { id: 'open', label: '打开', icon: 'open', section: 'bar', noHide: true, pinned: true },
  { id: 'more', label: '更多', icon: 'dots', section: 'bar', noHide: true, pinned: true, iconOnly: true },
  { id: 'remote', label: '对齐 remote', icon: 'remote', section: 'more', menuGroup: 'repo', only: ['repos-row'] },
  { id: 'bind', label: '绑定…', icon: 'link', section: 'more', menuGroup: 'repo', only: ['repos-row-ref'] },
  { id: 'unbind', label: '移出本组', icon: 'unlink', section: 'more', menuGroup: 'repo' },
  { id: 'del', label: '删除', icon: 'trash', section: 'more', menuGroup: 'repo', danger: true, lockMore: true },
];

/** 布局作用域：#216 同作用域 = 同一份 localStorage 配置。 */
export function layoutScopeOf(kind: string): string {
  if (kind === 'dir' || kind === 'group') return 'topic';
  if (kind === 'repos-row-ref') return 'repos-row';
  return kind;
}

/** 作用域内的并集模块表（编排/归一化的全集）。 */
const SCOPE_MODULES: Record<string, ToolModule[]> = {
  topic: TOPIC_MODULES,
  task: TASK_MODULES,
  doc: DOC_MODULES,
  repos: REPOS_MODULES,
  'repos-row': REPOS_ROW_MODULES,
};

// ── 插件贡献的动作（动态并入模块表）──────────────────────────────
//
// 插件动作由 plugin-host/toolbar.ts 取回后并进来：宿主不认识具体插件，
// 只把「工具区动作」当普通模块项对待——同一套编排判定（onBarOf / inMoreOf）、
// 同一份 layout（localStorage）、同一个编排面板。
//
// 三个要点：
//   ① 排在宿主模块之后（scopeModules 拼接顺序）——插件不挤占宿主按钮的位置；
//   ② 默认进「更多」（section='more'），用户可拖上工具栏；
//   ③ 取回之前不清理 layout 里残留的插件 id（插件被停用/卸载时才丢），
//      否则一次刷新就会把用户的编排抹掉。
/** 动态并入的模块（scope → 模块表）。 */
let dynamicScopeModules: Record<string, ToolModule[]> = {};
/** 插件动作是否已取回过（false = 还没取回，layout 里的插件 id 一律保留）。 */
let dynamicLoaded = false;
let dynamicVersion = 0;
const dynamicListeners = new Set<() => void>();

function emitDynamic(): void {
  dynamicVersion += 1;
  for (const l of dynamicListeners) l();
}

/** 并入插件动作（整表替换：某个 scope 没给 = 该 scope 没有插件动作）。 */
export function setPluginModules(byScope: Record<string, ToolModule[]>): void {
  dynamicScopeModules = byScope;
  dynamicLoaded = true;
  rebuildIndex();
  emitDynamic();
}

/** 清空插件动作（测试夹具 / 插件全部停用时）。 */
export function resetPluginModules(): void {
  dynamicScopeModules = {};
  dynamicLoaded = false;
  rebuildIndex();
  emitDynamic();
}

/** 插件动作是否已取回过。 */
export function pluginModulesLoaded(): boolean {
  return dynamicLoaded;
}

/** 动态模块版本号（变化即重算编排）。 */
export function pluginModulesVersion(): number {
  return dynamicVersion;
}

/** 订阅动态模块变化（供 React 侧重算 layout）。 */
export function subscribePluginModules(cb: () => void): () => void {
  dynamicListeners.add(cb);
  return () => {
    dynamicListeners.delete(cb);
  };
}

/** 插件动作的 id 形如 `<pluginId>:<localId>`；宿主模块 id 不含冒号。 */
function isPluginActionId(id: string): boolean {
  return id.includes(':');
}

/** 作用域内的模块表（宿主模块 + 插件动作；插件排在宿主之后）。 */
function scopeModules(scope: string): ToolModule[] {
  return [...(SCOPE_MODULES[scope] || []), ...(dynamicScopeModules[scope] || [])];
}

/** 按 kind 过滤后的模块表（only 生效，文案按 kind 覆盖）。 */
function modulesForKind(kind: string): ToolModule[] {
  return scopeModules(layoutScopeOf(kind)).filter((m) => !m.only || m.only.includes(kind));
}

function labelFor(kind: string, m: ToolModule): string {
  return (m.labelByKind && m.labelByKind[kind]) || m.label;
}

function indexOfScope(scope: string): Record<string, ToolModule> | undefined {
  const mods = scopeModules(scope);
  return mods.length ? Object.fromEntries(mods.map((m) => [m.id, m])) : undefined;
}

// kind → id → 模块（含本 kind 的文案；缺 key 的 id 查不到，调用方用 `|| {}` 兜）
let META: Record<string, Record<string, ToolModule>> = {};
let SCOPE_META: Record<string, Record<string, ToolModule>> = {};

/** 重建派生表（静态表 + 插件动作）。插件动作并入/替换后要重跑。 */
function rebuildIndex(): void {
  const kinds = ['dir', 'group', 'task', 'doc', 'repos', 'repos-row-ref', 'repos-row'];
  META = {};
  for (const kind of kinds) {
    META[kind] = Object.fromEntries(modulesForKind(kind).map((m) => [m.id, { ...m, label: labelFor(kind, m) }]));
  }
  SCOPE_META = {};
  for (const scope of new Set([...Object.keys(SCOPE_MODULES), ...Object.keys(dynamicScopeModules)])) {
    SCOPE_META[scope] = indexOfScope(scope) || {};
  }
}
rebuildIndex();

/** 某 kind 下是否存在这个模块（共享配置里别的 kind 的项不算）。 */
export function availableIn(kind: string, id: string): boolean {
  const m = (SCOPE_META[layoutScopeOf(kind)] || {})[id];
  return !!m && (!m.only || m.only.includes(kind));
}

export function modulesOf(kind: string): ToolModule[] {
  return modulesForKind(kind);
}

export function metaOf(kind: string, id: string): Partial<ToolModule> {
  return (META[kind] && META[kind][id]) || {};
}

/** 默认落在「更多」：section 以 more 开头，或显式 defaultInMore */
export function defaultInMore(kind: string, id: string): boolean {
  const m = metaOf(kind, id);
  return String(m.section || '').startsWith('more') || !!m.defaultInMore;
}

/** 作用域内的默认收纳判定：共享配置里补项/重置时按并集表算，避免各 kind 各写一份 */
function scopeDefaultInMore(kind: string, id: string): boolean {
  const m = (SCOPE_META[layoutScopeOf(kind)] || {})[id];
  return !!m && (String(m.section || '').startsWith('more') || !!m.defaultInMore);
}

/** 作用域内的「在栏上」判定：共享配置的排序不能随 kind 变（否则两边存出来的数组不一样） */
function scopeOnBarOf(kind: string, item: LayoutItem): boolean {
  const m = (SCOPE_META[layoutScopeOf(kind)] || {})[item.id];
  if (!m) return false;
  if (m.noHide || m.pinned) return true;
  if (m.lockMore) return false;
  if (item.visible !== undefined) return item.visible !== false;
  return !scopeDefaultInMore(kind, item.id);
}

/** 是否出现在工具栏上 */
export function onBarOf(kind: string, item: LayoutItem): boolean {
  if (!availableIn(kind, item.id)) return false;
  const m = metaOf(kind, item.id);
  if (m.noHide || m.pinned) return true;
  if (m.lockMore) return false;
  if (item.visible !== undefined) return item.visible !== false;
  return !defaultInMore(kind, item.id);
}

/** 是否出现在「更多」菜单（工具栏已显示的不重复；noHide / 固定位不进菜单；lockMore 恒在菜单） */
export function inMoreOf(kind: string, item: LayoutItem): boolean {
  if (item.id === 'more') return false;
  if (!availableIn(kind, item.id)) return false;
  const m = metaOf(kind, item.id);
  if (m.noHide || m.pinned) return false;
  if (m.lockMore) return true;
  return !onBarOf(kind, item);
}

/** 默认显隐（并集表口径）：固定位恒显示、锁进更多恒收起，其余看 section 是否 more。 */
function defaultVisible(kind: string, m: ToolModule): boolean {
  if (m.noHide || m.pinned) return true;
  if (m.lockMore) return false;
  return !scopeDefaultInMore(kind, m.id);
}

export function normalizeLayout(kind: string, list: LayoutItem[] | null | undefined): LayoutItem[] {
  const mods = scopeModules(layoutScopeOf(kind));
  const known = new Set(mods.map((m) => m.id));
  const seen = new Set<string>();
  const out: LayoutItem[] = [];
  for (const x of list || []) {
    if (!x || !x.id || seen.has(x.id)) continue;
    // 插件动作还没取回时，先留着编排里的插件 id：否则一次刷新就把用户的编排抹了。
    // 取回后不在表里的插件 id 自然被丢掉（插件被停用/卸载）。
    if (!known.has(x.id) && !(isPluginActionId(x.id) && !pluginModulesLoaded())) continue;
    seen.add(x.id);
    const m = metaOf(kind, x.id);
    // 固定位 / 锁进更多：老布局里存过的隐藏或上栏状态按新口径纠正（#383）
    out.push(m.noHide || m.pinned ? { ...x, visible: true } : m.lockMore ? { ...x, visible: false } : x);
  }
  for (const m of mods) {
    if (seen.has(m.id)) continue;
    out.push({ id: m.id, visible: defaultVisible(kind, m) });
  }
  // more 尽量靠后（主按钮等可在其前）
  const moreIdx = out.findIndex((x) => x.id === 'more');
  if (moreIdx >= 0 && moreIdx < out.length - 1) {
    const [more] = out.splice(moreIdx, 1);
    // 插到最后一个 bar 项之后、more-only 之前
    let insertAt = out.length;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      if (x && scopeDefaultInMore(kind, x.id) && !scopeOnBarOf(kind, x)) {
        insertAt = i;
        break;
      }
    }
    // moreIdx 已判 ≥0：splice 必取回一项（more 恒在列表里）
    if (more) out.splice(insertAt, 0, more);
  }
  return out;
}

export function defaultLayout(kind: string): LayoutItem[] {
  return normalizeLayout(
    kind,
    scopeModules(layoutScopeOf(kind)).map((m) => ({ id: m.id, visible: defaultVisible(kind, m) }))
  );
}

export function moveItem(layout: LayoutItem[], id: string, dir: number): LayoutItem[] {
  const i = layout.findIndex((x) => x.id === id);
  if (i < 0) return layout;
  const j = dir < 0 ? i - 1 : i + 1;
  if (j < 0 || j >= layout.length) return layout;
  const next = layout.slice();
  // i / j 都已在界内：这里取到的两项必非空
  const tmp = next[i]!;
  next[i] = next[j]!;
  next[j] = tmp;
  return next;
}

export function setVisible(layout: LayoutItem[], id: string, visible: boolean, kind: string): LayoutItem[] {
  const m = metaOf(kind, id);
  if (m.noHide || m.pinned || m.lockMore) return layout;
  return layout.map((x) => (x.id === id ? { ...x, visible: !!visible } : x));
}

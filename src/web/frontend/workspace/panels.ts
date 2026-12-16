// 工作区面板定位与清场：找面板、认区域 tabset、单面板位清场、tabset 属性读写。
//
// 区域定位统一命名（#33）：sidebar / maincontent / rightSidebar / float；
// 面板 → 落点的策略表在 ./areas.js，这里只负责在活模型里找到那个落点。
import { Actions, DockLocation } from 'flexlayout-react';
import type { ITabSetAttributes, Model, Node, TabNode, TabSetNode } from 'flexlayout-react';
import type { PanelConfig, PanelSpec } from '../types.js';
import { sideStateAttrs } from '../components/sidebar/side-state.js';

/** flexlayout 0.11 的 .d.ts 没声明 DockLocation.getByName（运行时按名字取停靠位）。 */
const dockOf = (name: string): DockLocation =>
  (DockLocation as unknown as { getByName(n: string): DockLocation }).getByName(name);

/** flexlayout 的 tabset 未声明 getSelectedTab 时的兼容形态（currentMainPanel 用）。 */
type TabSetLike = TabSetNode & { getSelectedTab?(): TabNode | null };

/**
 * config 的**序无关**签名（#86 实测坑）：JSON.stringify 对键序敏感，
 * openPage 拼的 config 与 panelSpecOfRoute 生成的键序可能不同，
 * 同一页签会被裂成两块。键排序后拼平；undefined 字段跳过。
 */
export function configSig(config?: PanelConfig | null): string {
  const c = config || {};
  return Object.keys(c)
    .filter((k) => c[k] !== undefined)
    .sort()
    .map((k) => `${k}=${String(c[k])}`)
    .join('|');
}

/** 找到已打开的同款面板（component + config 一致）——避免重复开同名面板 */
export function findOpenPanel(
  model: Model | null | undefined,
  component: string,
  config?: PanelConfig | null,
): TabNode | null {
  if (!model) return null;
  const want = configSig(config);
  let hit: TabNode | null = null;
  model.visitNodes((node) => {
    if (hit) return;
    if (node.getType() !== 'tab') return;
    const tab = node as TabNode;
    if (tab.getComponent() !== component) return;
    if (configSig(tab.getConfig() || {}) !== want) return;
    hit = tab;
  });
  return hit;
}

/** 全部 tabset（主布局里的；border 的不算——那是边界栏） */
export function allTabsets(model: Model): TabSetNode[] {
  const out: TabSetNode[] = [];
  model.visitNodes((node) => {
    if (node.getType() === 'tabset') out.push(node as TabSetNode);
  });
  return out;
}

/** 第一个 component 匹配的页签（**不限 config**）——单例面板只有一块。 */
export function findComponentPanel(model: Model | null | undefined, component: string): TabNode | null {
  if (!model) return null;
  let hit: TabNode | null = null;
  model.visitNodes((node) => {
    if (hit) return;
    if (node.getType() !== 'tab') return;
    const tab = node as TabNode;
    if (tab.getComponent() !== component) return;
    hit = tab;
  });
  return hit;
}

/**
 * 主内容区**当前**面板的规格（component / name / config）。
 *
 * 主区是单面板位（新的进来旧的出去，#33）——评论 / 反馈这类临时页会把当前
 * 面板顶掉；关掉临时页时用它把原面板**放回去**，否则主区空掉、只剩侧边栏（#106）。
 */
export function currentMainPanel(model: Model | null | undefined): PanelSpec | null {
  if (!model) return null;
  const tsId = mainTabsetId(model);
  if (!tsId) return null;
  const ts = model.getNodeById(tsId) as TabSetLike | undefined;
  if (!ts) return null;
  const sel = typeof ts.getSelectedTab === 'function' ? ts.getSelectedTab() : null;
  const tabs = (ts.getTabNodes && ts.getTabNodes()) || [];
  const tab = sel || tabs[tabs.length - 1] || null;
  if (!tab) return null;
  // component 在库里可缺省；缺省时给空串（openPanel 见到空 component 会早退）
  return { component: tab.getComponent() || '', name: tab.getName(), config: tab.getConfig() || {} };
}

/** 这个 tabset 里有没有指定 component 的页签 */
function hasComponent(tabset: TabSetNode, components: string[]): boolean {
  if (!components || !components.length) return false;
  return (tabset.getTabNodes() || []).some((t) => components.includes(t.getComponent() || ''));
}

/**
 * 开面板的落点。
 *
 * **不能落进侧栏自己的 tabset**——侧栏是一个「面板」，它所在的面板组是给它用的；
 * 从侧栏开别的面板，页签应该进**工作区**，否则工作区会开在侧栏旁边。
 */
export function activeTabsetId(model: Model, exclude: string[] = []): string | undefined {
  const ts = model.getActiveTabset() || model.getFirstTabSet();
  if (ts && !hasComponent(ts, exclude)) return ts.getId();
  const fallback = [...allTabsets(model)].reverse().find((s) => !hasComponent(s, exclude));
  return fallback ? fallback.getId() : (ts ? ts.getId() : undefined);
}

/** 主内容区的 tabset（主内容区**同时只显示一个面板**——没有页签） */
export function mainTabsetId(model: Model | null | undefined): string | null {
  if (!model) return null;
  let hit: string | null = null;
  model.visitNodes((node) => {
    if (hit) return;
    if (node.getType() !== 'tabset') return;
    const ts = node as TabSetNode;
    const id = ts.getId();
    if (id === 'ts_main') { hit = id; return; }
    // 老布局里主区的 id 可能不是 ts_main：取「不是侧栏、不是右侧栏」的那组
    if (id !== 'ts_sidebar' && id !== 'ts_right' && !hasComponent(ts, ['sidebar'])) hit = id;
  });
  return hit;
}

/** 右侧栏区域的组件（进程 / 文档列表——「右侧栏单面板位」的两个住户） */
export const RIGHT_AREA_COMPONENTS = ['progress', 'refs', 'chain'];

/**
 * 主内容区的面板组件（#115）。用来把「混进主区的右栏面板」认出来：
 * 老布局里 refs 可能被存进 ts_main，那时它所在 tabset 同时含 dir/group 这类主区面板——
 * 这绝不该被当成右侧栏（否则 setRightSidebarVisible 会把主区压成 16% 宽）。
 */
export const MAIN_AREA_COMPONENTS = ['dir', 'page', 'group', 'repos', 'doc', 'dag', 'compose', 'quote', 'plugin-page', 'plugin-visibility'];

/**
 * 右侧栏（并发进程面板）的 tabset。
 *
 * 不只认 id=ts_right：FlexLayout 的 fromJson 会丢**空 tabset**——全新会话
 * （localStorage 无存盘）走 initialLayoutJson() 直接 fromJson，ts_right 还没出生
 * 就没了。此时第一块右栏面板会 dock 出一个临时 tabset，
 * 这里按**内容**（装着 progress/refs）认回它，关闭/收起/清场才都有靶子。
 */
export function rightTabsetId(model: Model | null | undefined): string | null {
  if (!model) return null;
  let hit: string | null = null;
  model.visitNodes((node) => {
    if (hit) return;
    // #115：浮窗里的 tabset 也装着 refs/progress，但它不是「右侧栏」——
    // 把它当成 rightTabset 会让 openPanel 认为面板已经在右栏而什么都不做。
    if (String(node.getId()).startsWith('float')) return;
    if (node.getType() === 'tabset' && node.getId() === 'ts_right') {
      hit = node.getId();
      return;
    }
    if (node.getType() === 'tabset' && typeof (node as TabSetNode).getTabNodes === 'function') {
      const kids = (node as TabSetNode).getTabNodes() || [];
      const comps = kids.map((t) => t.getComponent() || '');
      // 含主区面板的 tabset 是主内容区，哪怕它里面混着一块 refs（#115 的老布局残留）
      if (comps.some((c) => MAIN_AREA_COMPONENTS.includes(c))) return;
      if (comps.some((c) => RIGHT_AREA_COMPONENTS.includes(c))) hit = node.getId();
    }
  });
  return hit;
}

const RIGHT_WEIGHT_OPEN = 16;
const RIGHT_WEIGHT_CLOSED = 0;

/** 展开 / 收起右侧栏（最后一个页签关掉后重量归零，再开时拉回来） */
export function setRightSidebarVisible(model: Model | null | undefined, visible: boolean): boolean {
  const id = rightTabsetId(model);
  if (!id) return false;
  // 页签并存（槽位 rail.panel）：ts_right 开页签条——
  // 进程与插件面板共存互切；老布局存盘里的 enableTabStrip:false 在这里被翻正。
  return setTabsetAttrs(model, id, {
    weight: visible ? RIGHT_WEIGHT_OPEN : RIGHT_WEIGHT_CLOSED,
    enableTabStrip: true,
  });
}

/** 关掉右侧栏里的进程面板（并收起右侧栏）。 */
export function closeRightSidebar(model: Model | null | undefined) {
  if (!model) return;
  const victims: string[] = [];
  model.visitNodes((node) => {
    if (node.getType() !== 'tab') return;
    if ((node as TabNode).getComponent() === 'progress') victims.push(node.getId());
  });
  for (const id of victims) model.doAction(Actions.deleteTab(id));
  setRightSidebarVisible(model, false);
}

/**
 * 关掉右侧栏里的某块面板（refs 等非进程面板用）：
 * 删掉该 component 的全部页签；右侧栏因此**空了**才收起——
 * 进程还开着时不连带收起（收起会把进程一起藏掉）。
 */
export function closeRightPanelOf(model: Model | null | undefined, component: string) {
  if (!model) return;
  const victims: string[] = [];
  model.visitNodes((node) => {
    if (node.getType() !== 'tab') return;
    if ((node as TabNode).getComponent() === component) victims.push(node.getId());
  });
  for (const id of victims) model.doAction(Actions.deleteTab(id));
  const rightTs = rightTabsetId(model);
  const ts = rightTs ? (model.getNodeById(rightTs) as TabSetNode | undefined) : null;
  const rest = ts ? (ts.getTabNodes() || []).length : 0;
  if (!rest) setRightSidebarVisible(model, false);
}

/**
 * 主内容区切到某目录/任务时，若右侧进程面板已开，同步它的 dirKey/task——
 * 否则会一直显示「上一个任务」所属目录的进程（#33 验收反馈）。
 * #86：主区切到**组锚定页**（config.groupId）时进程跟着切组模式（config.groupKey）；
 * 不传 groupId 维持目录/全局模式。已关的进程面板不会因此被拉出来（无 tab 早退）。
 */
export function syncProgressPanel(
  model: Model | null | undefined,
  { dirKey, groupId, task }: { dirKey?: string; groupId?: string; task?: string | number } = {},
) {
  if (!model) return;
  const tab = findComponentPanel(model, 'progress');
  if (!tab) return;
  // 页签并存（槽位 rail.panel）：进程被同步（主区切了目录/任务）时不再要求
  // refs/插件页签让位——各自占各自的页签，互不清场。
  const prev = tab.getConfig() || {};
  const next: PanelConfig = groupId ? { groupKey: groupId } : { dirKey: dirKey || '' };
  if (task != null && String(task) !== '') next.task = String(task);
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  model.doAction(Actions.updateNodeAttributes(tab.getId(), { config: next }));
  if (dirKey || groupId) setRightSidebarVisible(model, true);
}

/**
 * 让右栏「任务链」跟随主区当前任务。
 *
 * 为什么由这里推、而不是面板自己读路由：主区的 dirKey 在组锚定页其实是 boardId，
 * 「这条任务物理上落在哪个成员队列」只有 rows + boards 能答——而那是页面层的知识。
 * 所以同步只推**主区那份 config**（dirKey/groupId + task），解析交给面板。
 *
 * 面板没开着就直接返回：用户不想看链时不该被强制打开。
 */
export function syncChainPanel(
  model: Model | null | undefined,
  { dirKey, groupId, task }: { dirKey?: string; groupId?: string; task?: string | number } = {},
) {
  if (!model) return;
  const tab = findComponentPanel(model, 'chain');
  if (!tab) return;
  if (task == null || String(task) === '') return;
  const prev = tab.getConfig() || {};
  const next: PanelConfig = groupId ? { groupId, task: String(task) } : { dirKey: dirKey || '', task: String(task) };
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  model.doAction(Actions.updateNodeAttributes(tab.getId(), { config: next }));
  // 页签名跟着走：只改 config 的话标题会一直停在打开时的那个任务上
  // （实测：点链上节点换到 #1，树变 #1，tab 还写着「任务链 #3」）。
  const name = `任务链 #${String(task)}`;
  if (tab.getName() !== name) model.doAction(Actions.renameTab(tab.getId(), name));
}

/**
 * 清掉主内容区里的面板（含并排的「旁路原文」）。
 * 侧栏 / 右侧进程栏不动；浮窗也不动。
 * @param {string} [keepId] 保留这一块（openPanel 先落新页签再清旧内容时传它——
 *   先清后落会把唯一 tabset 清空，FlexLayout 自动删掉空 tabset，新页签没地方落）
 */
export function clearMainPanels(model: Model | null | undefined, keepId: string | null = null): number {
  if (!model) return 0;
  const rightTs = rightTabsetId(model);
  const victims: string[] = [];
  model.visitNodes((node) => {
    if (node.getType() !== 'tab') return;
    if (keepId && node.getId() === keepId) return;
    const tab = node as TabNode;
    const c = tab.getComponent();
    // 右栏组件（可能在 ts_right，也可能在临时 tabset——见 rightTabsetId 注）永不当主区内容清
    if (c === 'sidebar' || RIGHT_AREA_COMPONENTS.includes(c || '')) return;
    const parent = tab.getParent();
    if (!parent || parent.getType() !== 'tabset') return;
    const tsId = parent.getId();
    if (tsId === 'ts_sidebar' || (rightTs && tsId === rightTs)) return;
    // 浮窗在 subLayout 里，父 tabset 不在主布局——用窗口 id 判断。
    // ⚠️ 只认 'float'：新 flexlayout 里**主窗页签**的 getWindowId() 也返回真值
    // （主 layout 自己的 GUID），写成 `if (node.getWindowId())` 会把主区页签
    // 全判成浮窗，clearMainPanels 变空转、主区单面板位失效（#86）。
    // popoutTab 开的浮窗窗口 id 恒为 'float'（openFloatingPanel 传入）。
    if (typeof tab.getWindowId === 'function' && tab.getWindowId() === 'float') return;
    victims.push(tab.getId());
  });
  for (const id of victims) model.doAction(Actions.deleteTab(id));
  return victims.length;
}

/** 关掉主区里所有「旁路」面板（config.beside） */
export function closeBesidePanels(model: Model | null | undefined): number {
  if (!model) return 0;
  const victims: string[] = [];
  model.visitNodes((node) => {
    if (node.getType() !== 'tab') return;
    const cfg = (node as TabNode).getConfig() || {};
    if (cfg.beside) victims.push(node.getId());
  });
  for (const id of victims) model.doAction(Actions.deleteTab(id));
  return victims.length;
}

/** 把一个面板挪到指定停靠位（换布局用） */
export function dockPanel(model: Model | null | undefined, tabId: string, location: string): boolean {
  if (!model) return false;
  const target = activeTabsetId(model);
  if (!target) return false;
  model.doAction(Actions.moveNode(tabId, target, dockOf(location), -1, true));
  return true;
}

/**
 * 确保某块面板**停在右侧栏**（#115）。
 *
 * 面板位置是 localStorage 里记住的，老布局可能把文档列表（refs）存成主内容区的一块，
 * 于是「查看详情」只 selectTab，它继续占着正文区域。这里做一次**自愈**：
 * 发现它不在右侧 tabset 就搬过去；右侧 tabset 还没有就先 dock 到根行右缘。
 * @returns 是否真的搬了
 */
export function ensureInRightArea(model: Model | null | undefined, tabId: string | null | undefined): boolean {
  if (!model || !tabId) return false;
  const node = model.getNodeById(tabId) as TabNode | undefined;
  if (!node) return false;
  const right = rightTabsetId(model);
  const parentId = node.getParent && node.getParent() ? node.getParent()!.getId() : '';
  if (right && parentId === right) return false; // 已经在右栏，什么都不用做
  if (right) {
    model.doAction(Actions.moveNode(tabId, right, dockOf('center'), -1, true));
    return true;
  }
  const root = model.getRootRow ? model.getRootRow() : null;
  if (root) {
    model.doAction(Actions.moveNode(tabId, root.getId(), dockOf('right'), -1, true));
    return true;
  }
  return false;
}

/** 关闭某个面板 */
export function closePanel(model: Model | null | undefined, tabId: string | null | undefined): boolean {
  if (!model || !tabId) return false;
  model.doAction(Actions.deleteTab(tabId));
  return true;
}

// ─── 清空当前面板组 ─────────────────────────────────────────────
//
// 页签条右端的「清空」按钮：一次关掉**本组**的全部可关页签——别的组、浮窗、
// 边界栏一概不碰；目录这类钉死页签（enableClose:false）不在「可关」之列。

/** 本组里实际会关掉的页签数（按钮角标/确认框口径，与 clearTabset 一致） */
export function countClearable(model: Model | null | undefined, tabset: TabSetNode | null | undefined): number {
  if (!model || !tabset) return 0;
  return (tabset.getTabNodes() || []).filter((t) => t.isEnableClose()).length;
}

/** 节点是否在**主布局**里（浮窗/弹出窗是 subLayout，根不是主布局的根行） */
function inMainLayout(model: Model | null | undefined, node: Node): boolean {
  let p: Node | undefined = node;
  while (p && p.getParent()) p = p.getParent();
  const root = model && model.getRootRow && model.getRootRow();
  return !!p && p === root;
}

/**
 * 清空一个面板组：关掉该组里全部**可关**页签（钉死的目录页签不动）。
 *
 * 兜底「开始」页：如果清完**主布局里一个内容页签都不剩**（侧栏不算——不能让主区
 * 剩「侧栏 + 一片白」，后续开面板还会挤进侧栏组），就先在原组里放一块「开始」页
 * 再删，清完仍是一个可用落点。全部走 Actions（doAction）：可逐步撤销。
 *
 * @returns {number} 关掉的页签数
 */
export function clearTabset(model: Model | null | undefined, tabset: TabSetNode | null | undefined): number {
  if (!model || !tabset) return 0;
  const deletable = (tabset.getTabNodes() || []).filter((t) => t.isEnableClose());
  if (!deletable.length) return 0;

  // 主布局清完还有没有别的**内容**页签（侧栏钉死页签不算数）
  const deletableIds = new Set(deletable.map((t) => t.getId()));
  let survivor = false;
  model.visitNodes((node) => {
    if (survivor || node.getType() !== 'tab') return;
    if (deletableIds.has(node.getId())) return;
    if ((node as TabNode).getComponent() === 'sidebar') return;
    if (inMainLayout(model, node)) survivor = true;
  });
  if (!survivor) {
    model.doAction(Actions.addTab(
      { type: 'tab', name: '开始', component: 'welcome' },
      tabset.getId(),
      dockOf('center'),
      -1,
      true
    ));
  }
  for (const t of deletable) model.doAction(Actions.deleteTab(t.getId()));
  return deletable.length;
}

/** 找到承载某个 component 页签的 tabset id（侧栏收起/展开要用它改 weight） */
export function tabsetOfComponent(model: Model | null | undefined, component: string): string | null {
  if (!model) return null;
  const hits: TabSetNode[] = [];
  model.visitNodes((node) => {
    if (hits.length) return;
    if (node.getType() !== 'tab') return;
    if ((node as TabNode).getComponent() !== component) return;
    // TabNode 没有 getTabset()：页签的父节点就是它所在的 tabset
    const parent = node.getParent();
    if (parent && parent.getType() === 'tabset') hits.push(parent as TabSetNode);
  });
  const hit = hits[0];
  return hit ? hit.getId() : null;
}

/** 读某个 tabset 的 weight（布局宽度 = weight 的比例分摊）；找不到返回 null */
export function tabsetWeight(model: Model | null | undefined, tabsetId: string | null | undefined): number | null {
  if (!model || !tabsetId) return null;
  let w: number | null = null;
  model.visitNodes((node) => {
    if (w !== null) return;
    if (node.getType() === 'tabset' && node.getId() === tabsetId) w = (node as TabSetNode).getWeight();
  });
  return w;
}

/**
 * 某个 tabset **同一行内**的兄弟 tabset 权重和（FlexLayout 按 flex-grow 比例分
 * 行内空间：兄弟权重和 S 参与 px ↔ weight 换算，缺了它换算就是错的）。
 */
export function siblingWeightSum(model: Model | null | undefined, tabsetId: string | null | undefined): number {
  if (!model || !tabsetId) return 0;
  const node = model.getNodeById(tabsetId);
  const parent = node?.getParent();
  if (!parent) return 0;
  let sum = 0;
  for (const child of parent.getChildren()) {
    if (child.getId() === tabsetId) continue;
    if (child.getType() !== 'tabset') continue;
    sum += (child as TabSetNode).getWeight();
  }
  return sum;
}

/** 改 tabset 属性（weight / enableTabStrip …）；目标不存在时安全 no-op */
export function setTabsetAttrs(
  model: Model | null | undefined,
  tabsetId: string | null | undefined,
  attrs: ITabSetAttributes,
): boolean {
  if (!model || !tabsetId) return false;
  let found = false;
  model.visitNodes((node) => {
    if (found) return;
    if (node.getType() === 'tabset' && node.getId() === tabsetId) found = true;
  });
  if (!found) return false;
  model.doAction(Actions.updateNodeAttributes(tabsetId, attrs));
  return true;
}

// ─── 落盘闸门 ───
// 侧栏宽度拖拽会把 doAction 打到每秒几十次，App 的 onAfterAction 监听器每拍都跑
// pruneBlankTabsets + saveModel（toJson 全量序列化）——这在慢机器上单帧跑不完，
// 是「拖不动/十分卡顿」的主因之一。拖拽结束本来就会显式 saveModel 一次，中途的
// 剪枝+落盘全是浪费：拖拽开始挂闸、结束摘闸，监听器见到闸就整段跳过。
let persistGate = 0;

/** 挂闸：模型变化监听器不再做剪枝+落盘（配对调用 resumeLayoutPersist）。 */
export function suspendLayoutPersist(): void {
  persistGate++;
}

/** 摘闸。与 suspend 必须一一配对（计数保护，防重入/防泄漏）。 */
export function resumeLayoutPersist(): void {
  persistGate = Math.max(0, persistGate - 1);
}

/** 闸门是否挂着（App 的 onAfterAction 监听器查询用）。 */
export function layoutPersistSuspended(): boolean {
  return persistGate > 0;
}

/**
 * 运行时补回被关掉的目录页签（停靠到主布局最左侧）。
 * 返回新 tabset id；已存在则直接返回现有 tabset id。
 */
export function restoreSidebarTab(model: Model | null | undefined): string | null {
  if (!model) return null;
  const existing = tabsetOfComponent(model, 'sidebar');
  if (existing) return existing;
  const first = model.getFirstTabSet && model.getFirstTabSet();
  const target = first ? first.getId() : null;
  if (!target) return null;
  model.doAction(Actions.addTab(
    { type: 'tab', id: 't_sidebar', name: '目录', component: 'sidebar', enableClose: false },
    target,
    dockOf('left'),
    -1,
    true
  ));
  const tsId = tabsetOfComponent(model, 'sidebar');
  if (tsId) setTabsetAttrs(model, tsId, sideStateAttrs('expanded'));
  return tsId;
}

/** 当前选中的 tab（深链同步用） */
export function activeTab(model: Model | null | undefined): TabNode | null {
  const ts = model && model.getActiveTabset();
  const tab = ts && ts.getSelectedNode();
  return tab || null;
}

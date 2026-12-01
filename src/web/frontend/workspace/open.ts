// 工作区开面板流程：openPanel（策略表分发落点）、openFloatingPanel（浮窗）、
// openBesideMain（主区右侧并排）。
//
// 这一层只调 Actions.*（model.doAction），**不直接改节点属性**；
// 找落点 / 清场的工具函数在 ./panels.js，面板 → 区域的策略表在 ./areas.js。
import { Actions, DockLocation, Rect } from 'flexlayout-react';
import type { Model, ModelLayout } from 'flexlayout-react';
import type { PanelSpec } from '../types.js';
import { AREA, areaOf, isSingleton } from './areas.js';
import {
  activeTabsetId,
  clearMainPanels,
  closeBesidePanels,
  ensureInRightArea,
  findComponentPanel,
  findOpenPanel,
  mainTabsetId,
  rightTabsetId,
  setRightSidebarVisible,
  syncChainPanel,
  syncProgressPanel,
} from './panels.js';
import {
  floatRectOf,
  isScaledCopy,
  pruneFloatRects,
  rememberFloatRect,
} from './float-rect.js';

/** 开面板的返回：新页签 id（失败/无落点时为 null）与是否复用了已有页签。 */
export interface OpenPanelResult {
  tabId: string | null;
  reused: boolean;
}

/**
 * openPanel 的入参：PanelSpec + 策略表/内部流路用的开关。
 *
 * location 放宽成 string：DockLocation 按名字取停靠位，调用方常直接把路由里
 * 的字符串透传进来（'center' / 'left' …）。
 */
export interface OpenPanelSpec extends Omit<PanelSpec, 'location' | 'name'> {
  /** 允许 null：调用方常直接把可能缺失的条目名/路由参数透传进来 */
  name?: string | null;
  location?: string;
  /** 显式指定落点区域（覆盖策略表）：openFloatingPanel 借道主区时必须给 */
  area?: string;
  /** 浮窗流路内部标记：借道主区但不清场（见 openFloatingPanel 的注释） */
  _float?: boolean;
}

/** flexlayout 0.11 的 .d.ts 漏声明了这两个运行时方法（App.tsx 里同样打补丁）。 */
type ModelRuntime = Model & {
  getLayouts(): Map<string, ModelLayout>;
  nextUniqueId(): string;
};

/** flexlayout 0.11 的 .d.ts 没声明 DockLocation.getByName（运行时按名字取停靠位）。 */
const dockOf = (name: string): DockLocation =>
  (DockLocation as unknown as { getByName(n: string): DockLocation }).getByName(name);

/**
 * 在当前主内容区**右侧并排**开一块面板（不清主区现有内容）。
 * 评论任务看原文用：左评论、右原文；原文可单独关掉。
 * config 会带 beside:true——选中时不改路由，避免抢主区焦点。
 */
export function openBesideMain(model: Model | null | undefined, spec: PanelSpec): OpenPanelResult {
  const { component, name, config = {} } = spec || {};
  if (!model || !component) return { tabId: null, reused: false };
  const mainTs = mainTabsetId(model);
  if (!mainTs) return { tabId: null, reused: false };
  const besideCfg = { ...config, beside: true };

  // 同款旁路面板已开 → 聚焦
  const existing = findOpenPanel(model, component, besideCfg);
  if (existing) {
    model.doAction(Actions.selectTab(existing.getId()));
    if (name && existing.getName() !== name) {
      model.doAction(Actions.renameTab(existing.getId(), name));
    }
    return { tabId: existing.getId(), reused: true };
  }

  // 同时只留一块旁路原文
  closeBesidePanels(model);

  model.doAction(Actions.addTab(
    { type: 'tab', name: name || component, component, config: besideCfg, enableClose: true },
    mainTs,
    dockOf('right'),
    -1,
    true
  ));
  const created = findOpenPanel(model, component, besideCfg);
  return { tabId: created ? created.getId() : null, reused: false };
}

/**
 * 开一个面板。
 * @param {object} model
 * @param {{component:string, name:string, config?:object, location?:string}} spec
 *        location ∈ center | left | right | top | bottom（FlexLayout 的 DockLocation）
 * @returns {{tabId:string, reused:boolean}}
 */
export function openPanel(model: Model | null | undefined, spec: OpenPanelSpec): OpenPanelResult {
  const { component, config = {} } = spec;
  // FlexLayout 的页签名只接受 string：null 归一成 undefined（行为同旧代码的缺省）
  const name = spec.name ?? undefined;
  if (!model) return { tabId: null, reused: false };
  // 落点由**策略表**决定（./areas.js）：sidebar / maincontent /
  // rightSidebar / float —— 以前散在调用点各处特判。
  const area = spec.area || areaOf(component);

  const existing = findOpenPanel(model, component, config);
  if (existing) {
    // 同款已开：主内容区（只有一个位）与单例面板都是「聚焦即可」，不重复开。
    model.doAction(Actions.selectTab(existing.getId()));
    // 复用面板时**同步页签名**：深链给的标题与旧页签不一致时，
    // 页签还挂着旧名字，就会出现「两个面板同名、分不清谁是谁」。
    if (name && existing.getName() !== name) {
      model.doAction(Actions.renameTab(existing.getId(), name));
    }
    if (area === AREA.RIGHT) {
      // #115：老布局可能把这块面板存进了主内容区——只 selectTab 它就会继续占着正文，
      // 用户看到的是「列表取代了页面」。搬回右栏（已在右栏则无操作）。
      ensureInRightArea(model, existing.getId());
      setRightSidebarVisible(model, true);
    }
    if (area === AREA.MAIN && (component === 'page' || component === 'dir')) {
      syncProgressPanel(model, { dirKey: config.dirKey, groupId: config.groupId, task: config.task });
      syncChainPanel(model, { dirKey: config.dirKey, groupId: config.groupId, task: config.task });
    }
    return { tabId: existing.getId(), reused: true };
  }

  // 右侧单例（进程 / 文档列表）：config 变了（换目录）也要复用同一块，并改 config——
  // 否则会堆多份，或一直钉着上一个目录的进程（#33）。
  if (area === AREA.RIGHT && isSingleton(component)) {
    // 页签并存（槽位 rail.panel）：同款复用聚焦 + config 跟新，**不再清掉**别的右栏页签——
    // ts_right 有页签条了，进程/插件面板共存互切，清场语义随单面板位一起退役。
    const any = findComponentPanel(model, component);
    if (any) {
      model.doAction(Actions.updateNodeAttributes(any.getId(), { config }));
      model.doAction(Actions.selectTab(any.getId()));
      if (name && any.getName() !== name) {
        model.doAction(Actions.renameTab(any.getId(), name));
      }
      ensureInRightArea(model, any.getId()); // #115：换宿主也要停在右栏
      setRightSidebarVisible(model, true);
      return { tabId: any.getId(), reused: true };
    }
  }

  // 主内容区：**单面板位**——没有页签了，新的进来旧的出去（#33）。
  if (area === AREA.MAIN) {
    // 顺序不能反：先把新页签落进**还没清**的 tabset，再清旧内容（keepId 留住新页签）。
    // 先清后落会把唯一 tabset 清空——FlexLayout 自动删空 tabset，addTab 没地方落、
    // 静默丢失，主区一片空白（#86 探针实测）。
    // 浮窗流路（_float，openFloatingPanel 借道主区再 popout）不清场：设置这类面板
    // 浮在内容上，主区清空了 popout 一走 tabset 就空、被自动删，主区从此打不开面板。
    const mainTs = mainTabsetId(model);
    if (!mainTs) return { tabId: null, reused: false };
    model.doAction(Actions.addTab(
      { type: 'tab', name, component, config },
      mainTs,
      dockOf('center'),
      -1,
      true
    ));
    const created = findOpenPanel(model, component, config);
    if (created && !spec._float) clearMainPanels(model, created.getId());
    // 切主区目录/任务时，已打开的进程面板跟着换目录（组锚定页跟组，#86）
    if (created && !spec._float && (component === 'page' || component === 'dir')) {
      syncProgressPanel(model, { dirKey: config.dirKey, groupId: config.groupId, task: config.task });
      syncChainPanel(model, { dirKey: config.dirKey, groupId: config.groupId, task: config.task });
    }
    return { tabId: created ? created.getId() : null, reused: false };
  }

  // 右侧栏：插件页签等非单例面板（槽位 rail.panel）——**页签并存**：
  // 不再 clearRightPanels 清场，新页签 addTab 进 ts_right（选中），与进程面板共存互切；
  // 同款已在最前面的 findOpenPanel 分支复用聚焦。
  if (area === AREA.RIGHT) {
    const rightTs = rightTabsetId(model);
    if (rightTs) {
      setRightSidebarVisible(model, true);
      model.doAction(Actions.addTab(
        { type: 'tab', name, component, config },
        rightTs,
        dockOf('center'),
        -1,
        true
      ));
      const created = findOpenPanel(model, component, config);
      return { tabId: created ? created.getId() : null, reused: false };
    }
    // ts_right 缺失（fromJson 丢空 tabset，见 rightTabsetId 注）：
    // 把第一块右栏面板 dock 到**根行右缘**——FlexLayout 会为它现建 tabset，
    // 随后 rightTabsetId 按内容认回它；setRightSidebarVisible 把落点归一成
    // 16% 宽并压掉页签条（enableTabStrip:false）。
    // 根行要用 getRootRow()——flexlayout 0.11 的 Model 没有 getRoot()，
    // 以前写 `model.getRoot ? model.getRoot() : null` 恒为 null，这个分支
    // 整段死代码，首次开右栏永远掉进下面的兜底：dock 进 ts_main 右缘，
    // 页签条和乱宽度全冒出来（2026-11-07 #91 探针实锤）。
    const root = model.getRootRow ? model.getRootRow() : null;
    if (root) {
      model.doAction(Actions.addTab(
        { type: 'tab', name, component, config },
        root.getId(),
        dockOf('right'),
        -1,
        true
      ));
      const created = findOpenPanel(model, component, config);
      setRightSidebarVisible(model, true);
      return { tabId: created ? created.getId() : null, reused: false };
    }
    // 没有右侧栏（旧布局）→ 退回主区
  }

  // 浮窗面板：先按普通面板加进主区，再 popoutTab 成浮动窗
  if (area === AREA.FLOAT) {
    return openFloatingPanel(model, { ...spec, component, name, config });
  }

  // 兜底（未登记的面板）：按老逻辑进当前面板组
  const target = activeTabsetId(model, ['sidebar']);
  if (!target) return { tabId: null, reused: false };
  const dock = dockOf(spec.location || 'center');
  model.doAction(Actions.addTab({ type: 'tab', name, component, config }, target, dock, -1, true));
  const created = findOpenPanel(model, component, config);
  return { tabId: created ? created.getId() : null, reused: false };
}

/**
 * 开一个**浮动面板**（float）：先按普通面板加进工作区，再 popoutTab 成浮动窗。
 *
 * 设置面板用这个形态：设置是「临时开一块、看完就关」的东西，
 * 长期挤在工作区里占位不合适；浮动窗可拖走、可叠放、关掉不带走布局。
 * 已开着同一个面板时不重复开，只把它选中（findOpenPanel 遍历所有布局，浮窗也算）。
 *
 * ⚠️ 内层 openPanel 必须**显式给 area**（AREA.MAIN）：否则 areaOf(component) 又判成
 * FLOAT → 又调回 openFloatingPanel → 无限递归（首次打开设置面板直接爆栈，
 * 2026-11-04 #41 实测发现；老布局因为已存着设置浮窗、走 existing 早退而侥幸没踩到）。
 */
export function openFloatingPanel(model: Model | null | undefined, spec: OpenPanelSpec): OpenPanelResult {
  if (!model) return { tabId: null, reused: false };
  const rt = model as ModelRuntime;
  // 整条链（落页签 → 弹出成浮窗 → 挪矩形）**一个 group**，撤销只回退一步（#93）。
  //
  // 为什么自己拼而不复用 openPanel：openPanel 内部 model.doAction(addTab) 是
  // **独立一次** doAction——撤销栈会记两步，用户连点几次撤销才把浮窗关掉
  // （实测：点一次撤销浮窗还在，第二次才消失）。库的 applyGroup 内部走
  // applyAction、不触发 change 监听器上的 onBeforeAction，所以整段只占一步。
  //
  // popoutTab 需要 tabId，而 tabId 是 addTab 执行后才有的——所以**先自己发一个
  // tab id**（tab 的 id 是普通属性，可自带），三个 action 就能一次性排好。
  const existing = findOpenPanel(model, spec.component, spec.config || {});
  if (existing) {
    model.doAction(Actions.selectTab(existing.getId()));
    return { tabId: existing.getId(), reused: true };
  }
  const mainTs = mainTabsetId(model);
  if (!mainTs) return { tabId: null, reused: false };
  const tabId = rt.nextUniqueId();
  const actions = [
    Actions.addTab(
      { type: 'tab', id: tabId, name: spec.name || spec.component, component: spec.component, config: spec.config || {} },
      mainTs,
      dockOf('center'),
      -1,
      true
    ),
    Actions.popoutTab(tabId, 'float'),
  ];
  model.doAction(Actions.group(actions));
  // 浮窗的默认矩形会铺满主区（不像「浮动面板」），这里收成面板尺寸并居中。
  // 挪矩形**不进 group**：它要等浮窗 layout 已存在才知道 layoutId 与宿主矩形，
  // 且挪位置不该单独占一步撤销（用户撤销的是「开浮窗」这件事）。
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  // 设置面板：左侧分区导航 + 右侧内容。默认目标 1295×857（#253 用户定版「这个默认
  // 大小比较合适」，旧上限 760×700 偏小）；视口不够时按 vh/vw 收缩，小屏保底 560×460。
  const width = Math.min(1295, Math.max(560, vw - 160));
  const height = Math.min(857, Math.max(460, vh - 160));
  for (const [, layout] of rt.getLayouts()) {
    if (layout.getType() !== 'float') continue;
    // 用库自己的 moveFloat 动作改矩形：直接 setRect 不会被浮窗组件读到
    // （浮窗样式在渲染时读 layout.getRect()，但只有 moveFloat 会触发重绘）。
    // 初始矩形 = 页签所在容器的内容区（≈主工作区，不含侧栏）——在它里面居中，
    // 浮窗就不会盖住侧栏。
    const host = layout.getRect();
    const rect = new Rect(
      Math.round(host.x + (host.width - width) / 2),
      Math.round(host.y + (host.height - height) / 2),
      width,
      height
    );
    // 首帧渲染前直接 setRect（不走 action）：flexlayout 给新建浮窗的缺省矩形是
    // 「主区的一半」（applyClosePopout 的缺省），先渲染再 moveFloat 会有
    // 「先显示小的、然后才适应面板大小」的可见跳变（#280 第 2 轮反馈）。
    // 浮窗此刻还没渲染，模型内存态改矩形即可，首帧就是目标尺寸；
    // applyMoveFloat 内部本来也是 layout.setRect(action.data.rect)。
    const mutable = layout as unknown as { setRect?: (r: Rect) => void };
    if (typeof mutable.setRect === 'function') {
      mutable.setRect(rect);
    } else {
      model.doAction(Actions.moveFloat(layout.getLayoutId(), rect));
    }
    // 目标矩形登记为权威值：若矩形在挂载早期被量歪（历史上是入场 scale 动画干的，
    // 见 float-rect.ts），动画落定后按这份值回写，别让打开这一拍就存下缩小版。
    rememberFloatRect(layout.getLayoutId(), rect);
  }
  // 入场动画落定后补一次回流。现在入场只淡入（styles-v2/shell.css：scale 会污染
  // getBoundingClientRect 量测，内部容器只占窗口六成），所以这一步**通常什么都不改**，
  // 留着兜两种情况：① 矩形仍被量歪（将来又加回尺寸类变换）；② 浮窗还没挂载完就被量、
  // 引擎按旧 bounds 排了内部页签（#275 的「内容只占弹窗上半截」）。
  // 时机必须「动画结束后」：动画中段的 rAF 重测会二次烘焙（#275 第 1/2 轮就败在这）。
  scheduleFloatReflow(model);
  return { tabId, reused: false };
}

/**
 * 浮窗入场动画落定后的权威回流：动画结束/被打断时补发一次同矩形 moveFloat。
 *
 * 只认 `.flexlayout__float_window` 上的动画事件（面板里别的动画不掺和）；
 * 600ms 兜底兜「动画被全局 CSS 关掉/没跑」的情形。见 openFloatingPanel 内注释。
 */
export function scheduleFloatReflow(model: Model | null | undefined): void {
  if (!model || typeof document === 'undefined') return;
  const onAnim = (e: Event) => {
    const t = e.target as Element | null;
    if (t && typeof t.closest === 'function' && t.closest('.flexlayout__float_window')) {
      cleanup();
      reflowFloatLayouts(model);
    }
  };
  const cleanup = () => {
    document.removeEventListener('animationend', onAnim, true);
    document.removeEventListener('animationcancel', onAnim, true);
    window.clearTimeout(timer);
  };
  const timer = window.setTimeout(() => {
    // 动画还在跑（被 CSS 放慢/卡顿）→ 此刻量矩形仍被扭曲，不能重测：
    // 留着 animationend/cancel 监听等真正落定，本次兜底放弃。
    const win = document.querySelector('.flexlayout__float_window');
    const running = !!win && typeof win.getAnimations === 'function'
      && win.getAnimations().some((a) => a.playState === 'running');
    if (running) return;
    cleanup();
    reflowFloatLayouts(model);
  }, 600);
  document.addEventListener('animationend', onAnim, true);
  document.addEventListener('animationcancel', onAnim, true);
}

/**
 * 回流浮窗内部布局：把每个浮窗**按权威矩形**重发一次 moveFloat，让引擎按已量好的
 * 尺寸重排内部页签的定位。
 *
 * 为什么需要（#275「设置面板高度塌陷，没有占满整个弹窗区域」）：浮窗刚 popout 出来时
 * 还没挂载，flexlayout 量不到浮窗头高，引擎算出的内部页签定位是按旧 bounds 来的 →
 * 内容区只占上半截（实测内容区 697 高、页签只占 459）。**在面板内容挂载之后**补发
 * 一次同矩形，引擎即按已量好的尺寸重排 → 填满（实测 670/697）。
 *
 * 为什么还要写回矩形（本函数第 2 件事）：只要浮窗身上带着改尺寸的 transform，库的
 * updateRect 就会把 getBoundingClientRect 量到的缩小版写回 layout.rect（历史上就是入场
 * scale 动画干的，现在动画已改成淡入）。写回是为了万一矩形仍被量歪时能自愈：
 *   1. 当前矩形 ≈ 权威矩形被等比缩小（isScaledCopy）→ 写回权威矩形，尺寸与落盘恢复正确；
 *   2. 按权威矩形（或用户已拖成的矩形）moveFloat 一次，让内部页签重排到满幅。
 * 权威矩形登记在 float-rect.ts，打开 / 读盘两个入口写入；用过即失效（避免二次覆盖用户拖拽）。
 *
 * 除「被等比缩小」这一种情况外都用**当前矩形**：用户已经拖过窗口时，回流不会把窗口拽回原位。
 * 副作用：多出的 moveFloat 不进用户可见的撤销栈（布局撤销/重做已下线，#96）。
 */
export function reflowFloatLayouts(model: Model | null | undefined): void {
  if (!model) return;
  const rt = model as ModelRuntime;
  const alive: string[] = [];
  for (const [id, layout] of rt.getLayouts()) {
    if (layout.getType() !== 'float') continue;
    alive.push(id);
    const cur = layout.getRect();
    const want = floatRectOf(id);
    const scaled = !!want && isScaledCopy(want, cur);
    const target = scaled && want ? new Rect(want.x, want.y, want.width, want.height) : cur.clone();
    if (scaled) {
      const mutable = layout as unknown as { setRect?: (r: Rect) => void };
      if (typeof mutable.setRect === 'function') mutable.setRect(target);
    }
    model.doAction(Actions.moveFloat(id, target));
  }
  pruneFloatRects(alive);
}

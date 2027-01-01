// 面板注册表 —— 工作区里能开的面板（component 名字 → React 组件）。
//
// 与 registry.js（视图注册表）的分工：那边是「有哪些视图」，这边是「工作区里
// 能开哪些面板」。面板是**一等公民**：可拖拽、可拆分、可拖出成浮窗、布局自动记住。
//
// 加一种面板 = 这里加一行。
import { Suspense, lazy, useEffect, useReducer, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Model, TabNode } from 'flexlayout-react';
import { useApp } from './app-context.jsx';
import { ErrorBoundary } from './components/ui.jsx';
import SidebarPanel from './components/sidebar/panel.jsx';
import { configSig, openFloatingPanel } from './workspace.js';
import type { PanelConfig, PanelCtx } from './types.js';

const DirPanel = lazy(() => import('./page/dir/index.jsx'));
const PagePanel = lazy(() => import('./page/dir/task.jsx'));
const ProgressPanel = lazy(() => import('./page/progress/index.jsx'));
const RefsPanel = lazy(() => import('./page/refs/index.jsx'));
const GroupView = lazy(() => import('./page/group/index.jsx'));
const ReposView = lazy(() => import('./page/repos/index.jsx'));
const RepoDetailView = lazy(() => import('./page/repo/index.jsx'));
const PluginPageHost = lazy(() => import('./plugin-host/plugin-page.jsx'));
const PluginVisibilityPanel = lazy(() => import('./plugin-host/visibility-panel.jsx'));
const DocPanel = lazy(() => import('./page/doc/index.jsx'));
const SettingsPanel = lazy(() => import('./page/settings/index.jsx'));
const DagPanel = lazy(() => import('./page/dag/index.jsx'));
const ComposePanel = lazy(() => import('./components/md/composer/composer-panel.jsx'));
const ChainPanel = lazy(() => import('./page/chain/index.jsx'));
const QuotePanel = lazy(() => import('./page/quote/index.jsx'));

/** 给懒加载的视图套上 Suspense（传的是**元素**，不是组件） */
const wrap = (el: ReactNode) => (
  <Suspense fallback={<div className="pad muted">加载中…</div>}>{el}</Suspense>
);

/** 空态：还没开任何面板时的落地页。 */
function WelcomePanel() {
  return <div className="pad stack welcome" />;
}

/** 目录工作台（子任务表） */
function DirPanelView({ dirKey }: { dirKey?: string }) {
  return wrap(<DirPanel dirKey={dirKey} />);
}

/** 一个 MD 页（编辑器）：页签在工作区里，内容在会话内存里；beside=旁路原文（可关）；historyId=链节点只读
 *  groupId（任务 #86）= 组锚定页：组任务详情路由 #/group/<boardId>?task=N，成员队列在面板内部解析 */
interface PagePanelViewProps {
  dirKey?: string;
  groupId?: string;
  /** 来自面板 config（外部边界）：缺省时这里是 `any` 的 undefined，与旧 JS 行为一致。 */
  task: string;
  beside?: boolean;
  tabId?: string;
  model?: Model | null;
  historyId?: string | number | null;
}

function PagePanelView({ dirKey, groupId, task, beside, tabId, model, historyId }: PagePanelViewProps) {
  return wrap(
    <PagePanel
      dirKey={dirKey}
      groupId={groupId}
      task={task}
      beside={!!beside}
      tabId={tabId}
      model={model}
      historyId={historyId != null ? Number(historyId) : null}
    />,
  );
}

/** 并发进程面板：独立成块，可拖到任意一边；task = 当前主区任务，用于高亮。
 *  groupKey（任务 #56）= 项目组（board）id：进程按**组**聚合组内各项目队列的任务，
 *  卡片带项目 tag 并可按项目筛选；不传 = 目录/全局模式（现状）。 */
function ProgressPanelView({ dirKey, task, groupKey }: { dirKey?: string; task?: string; groupKey?: string }) {
  const app = useApp();
  const board = groupKey
    ? ((app.repoData && app.repoData.boards) || []).find(
      (b) => !!b && (b.id === groupKey || b.key === groupKey),
    ) || null
    : null;
  return wrap(
    <ProgressPanel
      dirKey={dirKey}
      task={task}
      group={board}
      rows={app.rows}
      refreshLocal={app.refreshLocal}
      model={app.model}
      onOpenTask={(id, dk) =>
        groupKey
          ? app.openPage && app.openPage({ groupId: groupKey, task: String(id), name: `#${id}` })
          : app.openPage && app.openPage({ dirKey: dk || dirKey, task: String(id), name: `#${id}` })
      }
      onClosePage={(tabId) => app.closePanel && app.closePanel(tabId)}
    />
  );
}

/** 项目组：组里的子目录表（model 要透下去——双链点击要在工作区开文档页签） */
function GroupPanel({ boardId, model }: { boardId?: string; model?: Model | null }) {
  const app = useApp();
  // 组页的刷新自己从 useApp() 取（GroupView 不接 refreshLocal 这个 prop）
  return wrap(
    <GroupView
      dirKey={boardId}
      rows={app.rows}
      repoData={app.repoData}
      model={model || app.model}
    />
  );
}


/** 面板表项：render 拿面板自己的 config 与 factory 递来的运行时句柄。 */
interface PanelEntry {
  title: string;
  render: (cfg: PanelConfig, ctx: PanelCtx) => ReactNode;
}

export const PANELS: Record<string, PanelEntry> = {
  sidebar: { title: '目录', render: () => <SidebarPanel /> },
  welcome: { title: '开始', render: () => <WelcomePanel /> },
  dir: { title: '目录', render: (cfg) => <DirPanelView dirKey={cfg && cfg.dirKey} /> },
  page: { title: '页面', render: (cfg, ctx) => (
    <PagePanelView
      dirKey={cfg && cfg.dirKey}
      groupId={cfg && cfg.groupId}
      task={cfg && cfg.task}
      beside={cfg && cfg.beside}
      historyId={cfg && cfg.historyId}
      tabId={ctx && ctx.tabId}
      model={ctx && ctx.model}
    />
  ) },
  progress: { title: '进程', render: (cfg) => <ProgressPanelView dirKey={cfg && cfg.dirKey} task={cfg && cfg.task} groupKey={cfg && cfg.groupKey} /> },
  // 文档列表（refs）：右侧栏与进程同位（单面板位，开一块顶掉另一块）
  // repoKey / boardKey 二选一寻址；model 透下去——点行要在工作区开文档页签
  refs: { title: '文档列表', render: (cfg, ctx) => wrap(
    <RefsPanel
      repoKey={cfg && cfg.repoKey}
      repoName={cfg && cfg.repoName}
      boardKey={cfg && cfg.boardKey}
      boardName={cfg && cfg.boardName}
      scope={cfg && cfg.scope}
      model={ctx && ctx.model}
    />
  ) },
  group: { title: '项目组', render: (cfg, ctx) => <GroupPanel boardId={cfg && cfg.boardId} model={ctx && ctx.model} /> },
  repos: { title: '仓库管理', render: () => wrap(<ReposView />) },
  // 单个仓库的属性页：key 变了整页重建（编辑态不串到另一个仓库）
  repo: { title: '仓库详情', render: (cfg) => wrap(<RepoDetailView key={cfg && cfg.repoKey} repoKey={cfg && cfg.repoKey} />) },
  // 通用插件页面 / 本主题入口可见性（宿主 UI，不依赖具体插件）
  'plugin-page': {
    title: '插件页面',
    render: (cfg) => wrap(<PluginPageHost config={cfg} />),
  },
  'plugin-visibility': {
    title: '本主题入口',
    render: (cfg) => wrap(<PluginVisibilityPanel config={cfg} />),
  },
  // 文档：config.docId 寻址（可 JSON 序列化 → openPanel 按 config 去重复用页签）
  doc: {
    title: '文档',
    render: (cfg, ctx) => wrap(
      <DocPanel
        docId={cfg && cfg.docId}
        repoKey={cfg && cfg.repoKey}
        boardKey={cfg && cfg.boardKey}
        boardName={cfg && cfg.boardName}
        tabId={ctx && ctx.tabId}
        model={ctx && ctx.model}
      />
    ),
  },
  // 设置：浮动面板（临时开一块、看完就关）——齿轮按钮走 openFloatingPanel
  settings: { title: '设置', render: () => wrap(<SettingsPanel />) },
  // 评论 / 反馈编辑面板（#104）：工作区里新开一块 md 编辑页（顶部带引用信息）
  compose: { title: '评论', render: (cfg) => wrap(
    <ComposePanel
      token={cfg && cfg.token}
      mode={cfg && cfg.mode}
      quote={cfg && cfg.quote}
      prevQuote={cfg && cfg.prevQuote}
      taskLabel={cfg && cfg.taskLabel}
      taskTitle={cfg && cfg.taskTitle}
      src={cfg && cfg.src}
    />
  ) },
  // 任务链（右侧栏标签）：topicKey=任务所在队列，task=当前任务。
  // 单例：同一时刻只看一条链，config 变了（换任务）就地更新而不是堆多份。
  chain: {
    title: '任务链',
    render: (cfg) => wrap(<ChainPanel dirKey={cfg && cfg.dirKey} groupId={cfg && cfg.groupId} task={cfg && cfg.task} />),
  },
  // 评论「引用原文」：主区右侧并排显示被评论的那一段原文（带高亮 + 上下文）
  quote: {
    title: '引用原文',
    render: (cfg) => wrap(
      <QuotePanel
        dirKey={cfg && cfg.dirKey}
        task={cfg && cfg.task}
        anchorJson={cfg && cfg.anchorJson}
        quote={cfg && cfg.quote}
      />
    ),
  },
  // 编排：可视化 DAG 面板（目录与项目组共用；dirKey=队列，groupId=组内切队列）
  dag: {
    title: '编排',
    render: (cfg) => wrap(<DagPanel dirKey={cfg && cfg.dirKey} groupId={cfg && cfg.groupId} />),
  },
};

/**
 * 开设置面板（浮动）。单独一个入口：齿轮按钮、窄轨齿轮、未来的快捷键都走它，
 * 「设置以浮动形态出现」这件事只在这里定义一次。
 */
export function openSettingsPanel(model: Model | null | undefined) {
  if (!model) return null;
  return openFloatingPanel(model, { component: 'settings', name: '设置', config: {} });
}

/** 面板类型清单（总览页/文档里的固定顺序） */
export const PANEL_ORDER = ['group', 'repos'];

/** 某块页签**当前**的 config（节点可能已被删：给空对象） */
function configOf(model: Model, tabId: string): PanelConfig {
  // getNodeById 的静态类型是基类 Node（只有 tab/group 才有 config）：运行时窄一次
  const node = model.getNodeById(tabId) as TabNode | undefined;
  const cfg = node && typeof node.getConfig === 'function' ? node.getConfig() : null;
  return cfg || {};
}

/**
 * 面板内容宿主：**config 变了要重渲染**（#189）。
 *
 * FlexLayout 0.11 的 TabContentRenderer 是 React.memo，比较项只有 windowId /
 * redrawRevision / tabNode 身份——**不看 config**（见 node_modules/flexlayout-react
 * dist 的 arePropsEqual$1）。而 updateNodeAttributes 改 config 时 tabNode 还是同一个
 * 对象，于是模型里已经是新值、界面停在旧内容（如右侧「文档列表」换仓库后列表还是上一个
 * 仓库的）。这里自己订阅一次模型，只在**本页签的 config 签名变了**时 bump 一次——
 * 别的面板增删 / 拖动不会引起额外渲染。
 */
function PanelHost({ entry, model, tabId }: { entry: PanelEntry; model: Model; tabId: string }) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const sigRef = useRef<string | null>(null);
  if (sigRef.current === null) sigRef.current = configSig(configOf(model, tabId));
  useEffect(() => {
    const onChange = () => {
      const sig = configSig(configOf(model, tabId));
      if (sig === sigRef.current) return;
      sigRef.current = sig;
      bump();
    };
    model.addChangeListener(onChange);
    return () => { model.removeChangeListener(onChange); };
  }, [model, tabId]);
  // config 在渲染时**现读**：闭包里的 node 是 factory 那一次的，config 可能已经换过
  return <>{entry.render(configOf(model, tabId), { tabId, model, node: model.getNodeById(tabId) })}</>;
}

/**
 * FlexLayout 的 factory：只认 component 字符串，参数从 config 取。
 * 额外把 model / tabId 传给面板——面板要改**自己**的 config 时需要它们。
 */
export function factory(node: TabNode) {
  const p = PANELS[node.getComponent() || ''];
  if (!p) {
    return <div className="muted" style={{ padding: 12 }}>未知面板：{node.getComponent()}</div>;
  }
  const model = node.getModel();
  const tabId = node.getId();
  // #185：每个面板自己兜一层错误边界。FlexLayout 自带的那层只画
  // 「Error rendering component」+ Retry，把真实报错和堆栈全吞了——用户只能报「白屏」，
  // 排查时得靠猜。换成自家边界：message 直接摊在面板里，单块面板重试，其它页签不受影响。
  return (
    <ErrorBoundary key={tabId}>
      <PanelHost entry={p} model={model} tabId={tabId} />
    </ErrorBoundary>
  );
}

// ─── 路由 ↔ 面板 ────────────────────────────────────────────────
//
// 纯映射抽在 route-map.js（不引 React，单测可直接 import）——这里只转出口，
// 既有引用面（App.jsx 等）不用改。
export { routeOfPanel, panelSpecOfRoute } from './route-map.js';

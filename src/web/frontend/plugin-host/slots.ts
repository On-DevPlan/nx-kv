// 插件槽位目录（宿主唯一持有）：槽位 key ↔ 插件声明字段 ↔ 落点的对照表。
//
// 插件**不写槽位 key**——它只填声明字段（`ui.row` / `ui.panel` / `gettask` 的 `ui.panel` /
// `pages` / `sidebar`），落哪个槽位由宿主按字段推断。所以这张表是**称呼与落点的登记**，
// 不是运行时校验表：载入期真正被校验的只有 `pages[].area`（PAGE_AREAS）与 pages ↔ sidebar
// 的互相引用（见 ./registry.ts）；`ui.row` / `ui.panel` / gettask `ui.panel` 指向的组件
// 不存在时只在运行时由 PluginComponent 提示。
// 新增槽位 = 改这张表 + 对应挂载点，由宿主发版驱动。
// 可视化原型（本机文件、不入库）：.tool/ui/slots/slot-prototype.html——改槽位时与本表同步维护。
/** 槽位声明：key / kind / 插件侧声明字段 / 挂载位置（where 给人看）。 */
export interface SlotDecl {
  /** 槽位 key（点分族：区域.位置）——对外称呼一律用它。 */
  key: string;
  /** single=单占用；list=多占用并存；keyed=按键（pageId）各占各的 */
  kind: 'single' | 'list' | 'keyed';
  /** 插件写哪个字段才落这个槽位；两个 `ui.panel` 靠所在对象区分，不是同一个槽位。 */
  decl: string;
  where: string;
}

export const SLOT_CATALOG: readonly SlotDecl[] = [
  { key: 'pretask.row', kind: 'list', decl: 'entries()[].ui.row', where: '新建页下拉行（repo 页与组页的下拉菜单共用）' },
  // 入口页只有一处：draft 的「填槽页」与 panel 的「自治页」是同一个挂载点——
  // 都走 `#/plugin/<id>/<page>/<session>`、都吃同一份入口上下文，差别只在谁生成草稿。
  // 曾拆成 pretask.form / pretask.panel 两个 key（原型图里的 E2/E3），机制完全重合，
  // 2026-12-01 合并为一处，`ui.form` 随之删除。
  { key: 'pretask.panel', kind: 'single', decl: 'entries()[].ui.panel', where: '入口页（主区；draft 填槽 / panel 自治共用）' },
  { key: 'task.dock', kind: 'list', decl: 'gettask()[].ui.panel', where: '任务编辑页底部 dock tab + 底部状态栏入口（同一份声明两处渲染）' },
  { key: 'sidebar.foot', kind: 'list', decl: 'registerPlugin().sidebar[]', where: '左下角插件条目（展开态 sfoot / 用户上移后的选项卡条 / 折叠态 rail 图标列）' },
  { key: 'plugin.page', kind: 'keyed', decl: 'registerPlugin().pages[]（area 缺省）', where: '插件独立页（路由 #/plugin/<id>/<page>）' },
  { key: 'rail.panel', kind: 'list', decl: 'registerPlugin().pages[].area = "right"', where: '右侧栏插件页签（与并发进程并存）' },
  { key: 'toolbar.action', kind: 'list', decl: 'toolbar()[].scopes（topic / task）', where: '工具区动作项（主题页与任务页的「更多」菜单 / 编排面板）' },
];

/** plugin.page / rail.panel 共用 pages 表；area 决定落点，取值封闭。 */
export const PAGE_AREAS: readonly string[] = ['main', 'right'];

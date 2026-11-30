// 插件槽位目录（宿主唯一持有）：client 载入期校验（plugin-host/registry.ts）的权威表。
//
// 目录是封闭集——插件只能声明这里的槽位，写目录外的 key 载入即报错（对齐 DSH 的
// declaration discipline，但目录不做分布式声明合并，新增槽位 = 改这张表 + 对应挂载点，
// 由宿主发版驱动）。登记表见 temp/slot-prototype.html / 2026-11-30 槽位设计。
/** 槽位声明：key / kind / 挂载位置（where 给人看）。 */
export interface SlotDecl {
  /** 槽位 key（点分族：区域.位置） */
  key: string;
  /** single=单占用；list=多占用并存；keyed=按键（pageId）各占各的 */
  kind: 'single' | 'list' | 'keyed';
  where: string;
}

export const SLOT_CATALOG: readonly SlotDecl[] = [
  { key: 'pretask.row', kind: 'list', where: '新建页下拉行（ui.row）' },
  // 入口页只有一处：draft 的「填槽参数页」与 panel 的「自治面板」是同一个挂载点——
  // 都走 `#/plugin/<id>/<page>/<session>`、都吃同一份入口上下文，差别只在谁生成草稿。
  // 曾拆成 pretask.form / pretask.panel 两个 key（原型图里的 E2/E3），机制完全重合，
  // 2026-12-01 合并为一处，`ui.form` 随之删除。
  { key: 'pretask.panel', kind: 'single', where: '入口页（ui.panel → 主区；draft 填槽 / panel 自治共用）' },
  { key: 'task.dock', kind: 'list', where: '任务编辑页底部 dock tab（gettask ui.panel）' },
  { key: 'sidebar.foot', kind: 'list', where: '左下角插件条目（sidebar[]）' },
  { key: 'plugin.page', kind: 'keyed', where: '插件独立页（pages，路由 #/plugin/<id>/<page>）' },
  { key: 'rail.panel', kind: 'list', where: '右侧栏插件页签（pages[pageId].area:"right"，与并发进程并存）' },
];

/** plugin.page / rail.panel 共用 pages 表；area 决定落点，取值封闭。 */
export const PAGE_AREAS: readonly string[] = ['main', 'right'];

/** 槽位在目录内？ */
export function slotInCatalog(key: string): boolean {
  return SLOT_CATALOG.some((s) => s.key === key);
}

// SVG 资产 · 分类：外壳与导航。
//
// 这批图标原来散在 components/icons.tsx 的 ICONS 表里（内联 JSX）；现在收进
// 资产库，按 name 复用：侧栏、面板头、面包屑、footer 都走同一份定义。
import type { SvgAsset } from './types.js';
import { c, p, r } from './types.js';

export const NAV_ASSETS: SvgAsset[] = [
  {
    name: 'folder',
    label: '目录',
    group: 'nav',
    keys: ['folder', 'dir', '目录', 'mulu'],
    where: '侧栏目录行 / 目录页',
    els: [p('M3.5 6.5c0-1.1.9-2 2-2h4l2 2.5h7c1.1 0 2 .9 2 2v8.5c0 1.1-.9 2-2 2h-13c-1.1 0-2-.9-2-2z')],
  },
  {
    name: 'gear',
    label: '设置',
    group: 'nav',
    keys: ['gear', 'settings', '设置', '齿轮'],
    where: '侧栏头部设置入口 / 浮窗设置面板',
    els: [
      c(12, 12, 3),
      p('M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z'),
    ],
  },
  {
    name: 'sidebar',
    label: '侧栏开关',
    group: 'nav',
    keys: ['sidebar', 'layout', '侧栏', '布局'],
    where: '侧栏收起/展开按钮、救援浮钮',
    els: [r(3.5, 4.5, 17, 15, 2), p('M9.5 4.5v15')],
  },
  {
    name: 'globe',
    label: '球体',
    group: 'nav',
    keys: ['globe', 'world', '球体', '世界'],
    where: '模板作用域标记（全局范围）；#190 起不再用于「全局任务池」',
    els: [c(12, 12, 9), p('M3 12h18'), p('M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18z')],
  },
  {
    name: 'database',
    label: '数据库',
    group: 'nav',
    keys: ['database', 'db', '数据库', '存储'],
    where: '侧栏左下「数据库」入口（宿主调试模式 #285 / db 插件侧栏条目）',
    // 光学盒：x 3.5–20.5 / y 4.6–19.5（与 table / folder 同盒，#225）。
    // 原来的圆柱画到 y 2–22（20 单位高），在一排 14px 的图标里明显比别人大一圈，
    // 侧栏那一列看上去就"上下不齐"。
    els: [
      p('M3.5 7.2c0-1.44 3.8-2.6 8.5-2.6s8.5 1.16 8.5 2.6-3.8 2.6-8.5 2.6-8.5-1.16-8.5-2.6z'),
      p('M3.5 7.2v9.7c0 1.44 3.8 2.6 8.5 2.6s8.5-1.16 8.5-2.6V7.2'),
      p('M3.5 12.05c0 1.44 3.8 2.6 8.5 2.6s8.5-1.16 8.5-2.6'),
    ],
  },
  {
    name: 'chevron',
    label: '展开箭头',
    group: 'nav',
    keys: ['chevron', 'arrow', '箭头', '展开'],
    where: '侧栏任务展开 / 模板下拉 / 面包屑',
    els: [p('m9 6 6 6-6 6')],
  },
  {
    name: 'chevron-down',
    label: '下拉箭头',
    group: 'nav',
    keys: ['chevron', 'down', '下拉'],
    where: '仓库页分支选择器',
    els: [p('m7 10 5 5 5-5')],
  },
  {
    name: 'back',
    label: '返回',
    group: 'nav',
    keys: ['back', '返回', '上一级'],
    where: '侧栏头部收起按钮',
    els: [p('M14.5 5.5 8 12l6.5 6.5')],
  },
  {
    name: 'dots',
    label: '更多（三点）',
    group: 'nav',
    keys: ['dots', 'more', '更多', '菜单'],
    where: '侧栏行菜单 / 文档 ⋯ / 工具区更多',
    els: [c(5.5, 12, 1.4, true), c(12, 12, 1.4, true), c(18.5, 12, 1.4, true)],
  },
  {
    name: 'grip',
    label: '拖拽抓手',
    group: 'nav',
    keys: ['grip', 'drag', '拖拽', '排序'],
    where: '侧栏行排序 / 工具区编排',
    els: [
      c(9, 6, 1.35, true), c(15, 6, 1.35, true),
      c(9, 12, 1.35, true), c(15, 12, 1.35, true),
      c(9, 18, 1.35, true), c(15, 18, 1.35, true),
    ],
  },
  {
    name: 'expand',
    label: '最大化',
    group: 'nav',
    keys: ['expand', 'max', '最大化', '放大'],
    where: '面板右上角最大化',
    els: [
      p('M4.5 9V4.5H9'), p('M15 4.5h4.5V9'),
      p('M19.5 15v4.5H15'), p('M9 19.5H4.5V15'),
    ],
  },
  {
    name: 'collapse',
    label: '还原',
    group: 'nav',
    keys: ['collapse', 'restore', '还原', '缩小'],
    where: '面板右上角还原',
    els: [
      p('M9.5 4.5v5h-5'), p('M14.5 4.5v5h5'),
      p('M19.5 14.5h-5v5'), p('M4.5 14.5h5v5'),
    ],
  },
  {
    name: 'dock',
    label: '迁回落位',
    group: 'nav',
    keys: ['dock', '停靠', '迁回'],
    where: '浮窗迁回布局按钮',
    els: [r(3.5, 4.5, 17, 15, 2.2), p('M8.6 4.5v15'), p('m16.2 8.8-3.7 3.2 3.7 3.2')],
  },
  {
    name: 'pin',
    label: '置顶',
    group: 'nav',
    keys: ['pin', '置顶', '固定'],
    where: '侧栏行菜单「置顶」',
    els: [p('M12 21v-7M7.5 4h9l-1.2 6.5c1 .8 1.7 2 1.7 3.5h-11c0-1.5.7-2.7 1.7-3.5z')],
  },
  {
    name: 'jump',
    label: '外链跳转',
    group: 'nav',
    keys: ['jump', 'link', '跳转', '外链'],
    where: '文档 / 仓库行「去这里」',
    els: [p('M6 18 18 6M9 6h9v9')],
  },
  {
    name: 'help',
    label: '帮助',
    group: 'nav',
    keys: ['help', '帮助', '问号'],
    where: '设置面板说明入口',
    els: [c(12, 12, 8.5), p('M9.4 9.3a2.7 2.7 0 1 1 3.6 2.5c-.7.4-1 .9-1 1.7'), p('M12 16.6v.2')],
  },
  {
    name: 'overview',
    label: '总览（网格）',
    group: 'nav',
    keys: ['overview', 'grid', '总览', '网格'],
    where: '侧栏 footer「全部目录总览」/ 仓库页 main 分支',
    els: [
      r(3.6, 3.6, 7, 7, 1.4), r(13.4, 3.6, 7, 7, 1.4),
      r(3.6, 13.4, 7, 7, 1.4), r(13.4, 13.4, 7, 7, 1.4),
    ],
  },
  {
    name: 'list',
    label: '列表',
    group: 'nav',
    keys: ['list', '列表', '清单'],
    where: '侧栏 footer「任务模板」/ 文字列表视图',
    els: [p('M8.5 6h12M8.5 12h12M8.5 18h12M4 6h.5M4 12h.5M4 18h.5')],
  },
  {
    name: 'monitor',
    label: '工作台',
    group: 'nav',
    keys: ['monitor', '工作台', '屏幕'],
    where: '目录页「工作台」入口',
    els: [r(3.5, 4.5, 17, 12, 1.8), p('M9 20h6M12 16.5V20')],
  },
  {
    name: 'archive',
    label: '归档',
    group: 'nav',
    keys: ['archive', '归档', '存档'],
    where: '任务/文档归档动作',
    els: [r(3.5, 4.5, 17, 4.5, 1), p('M5.5 9v9c0 .8.7 1.5 1.5 1.5h10c.8 0 1.5-.7 1.5-1.5V9M10 13h4')],
  },
  {
    name: 'shapes',
    label: 'SVG 资产库',
    group: 'nav',
    keys: ['shapes', 'svg', 'assets', '资产', '图标库', 'hub'],
    where: '侧栏 footer「SVG 资产库」/ 工具区「SVG 资产」',
    els: [
      c(8, 7.8, 2.6), r(15.2, 5.2, 5.2, 5.2, 1.2),
      p('M8 14 11.4 19.6 4.6 19.6z'),
      p('M17.8 14.4 20.3 17.8 17.8 21.2 15.3 17.8z'),
    ],
  },
];

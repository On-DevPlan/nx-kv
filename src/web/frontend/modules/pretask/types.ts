// pretask 入口的宿主侧类型（/api/pretask/entries 响应；与 SDK EntryView 对齐）。
import type { PretaskContext } from '@nx-kv/plugin-sdk';

export interface PretaskEntry {
  id: string;
  pluginId: string;
  pluginName?: string;
  label: string;
  description?: string;
  icon?: string;
  kind: 'draft' | 'panel';
  order: number;
  default?: boolean;
  builtin?: boolean;
  values?: Record<string, string>;
  /** 入口页组件（`ui.panel`）：draft 填槽页与 panel 自治页共用，没有就是「宿主直接生成草稿」。 */
  ui?: { row?: string; panel?: string };
  panel?: { title?: string };
  visible?: boolean;
  /** 被设置 → 插件里的 Hook UI 全局隐藏（与本 scope 的 visible 正交）。 */
  hookHidden?: boolean;
  sortOrder?: number;
}

export interface PretaskEntriesResult {
  entries: PretaskEntry[];
  defaultEntryId: string;
  /** #286：默认入口是否来自显式配置（false = 未配置 → 主按钮落空白任务页） */
  defaultExplicit: boolean;
  warnings: string[];
}

export interface PretaskScope {
  topic?: string;
  group?: string;
  repo?: string;
}

export type { PretaskContext };

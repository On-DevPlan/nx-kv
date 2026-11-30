// 「＋ 新建页」该启动哪个 pretask 入口 —— 三处宿主共用的唯一口径。
//
// #286 定过口径：**只有本 scope 显式配置的默认入口才算默认**；没配置就是「创建空白」，
// 直接落一张空白任务页进编辑，绝不回落到「插件声明的 default / 第一个草稿入口 /
// 第一个可见入口」（旧行为会把模板强塞给选了「不指定」的用户）。
//
// 为什么单独抽一个纯函数：这条规则原先在 dir 首页、组页、任务编辑页各写了一份，
// 编辑页那份还留着 #286 之前的回落链（entries.find(draft) || entries[0]）——
// 表现就是「首页的新建页对、编辑页的新建页却启用了插件的第一个 action」（#300）。
// 规则只该有一份，改口径时三处不可能再漂。
import type { PretaskEntry } from './types.js';

/** 三处宿主都能提供的入口状态（usePretaskEntries 的返回子集）。 */
export interface DefaultEntryState {
  entries: PretaskEntry[];
  defaultEntryId: string;
  /** 默认入口是否来自本 scope 的显式配置（false = 未配置） */
  defaultExplicit: boolean;
}

/**
 * 解析「＋ 新建页」的默认入口。
 *
 * @returns 显式配置且仍在入口列表里的那一条；未配置 / 配置的入口已被隐藏 → `null`
 *          （调用方落空白任务页，不要再自己找备胎）
 */
export function defaultEntryOf(state: DefaultEntryState): PretaskEntry | null {
  if (!state.defaultExplicit) return null;
  const id = String(state.defaultEntryId || '');
  if (!id) return null;
  return state.entries.find((e) => e.id === id) || null;
}

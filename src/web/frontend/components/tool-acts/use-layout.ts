// 工具区编排持久化（#139/#143）：localStorage key = nx-kv-tb-{scope}
// #216：按作用域共享——dir/group 共用 nx-kv-tb-topic，开发仓库行/参考仓库行共用
// nx-kv-tb-repos-row；dir/group 两个旧 key 在首次读取时迁移。
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  defaultLayout,
  layoutScopeOf,
  normalizeLayout,
  pluginModulesVersion,
  subscribePluginModules,
} from './modules.js';
import type { LayoutItem } from './modules.js';

const STORAGE_KEY = (scope: string) => `nx-kv-tb-${scope}`;
/** 同作用域多实例（整表几十行各一颗工具区）同步用的广播事件 */
const CHANGE_EVENT = 'nx-kv-tb-changed';

/** useToolActsLayout 的返回面（layout + 写入 + 恢复默认）。 */
export interface ToolActsLayoutApi {
  layout: LayoutItem[];
  setLayout: Dispatch<SetStateAction<LayoutItem[]>>;
  resetLayout: () => void;
}

function readRaw(key: string): LayoutItem[] | null {
  try {
    // 外部数据边界：localStorage 里是任意 JSON，形状由 normalizeLayout 校验
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return Array.isArray(raw) ? (raw as LayoutItem[]) : null;
  } catch {
    return null; // 隐私模式 / 脏数据
  }
}

/**
 * 初始布局：作用域 key 优先；没有就看旧 key。
 * #216 迁移以 repo 主题页（dir）为准——它默认把「进程」摆在栏上，组主题页跟着它走。
 */
function initialLayout(kind: string, scope: string): LayoutItem[] {
  const own = readRaw(STORAGE_KEY(scope));
  if (own) return normalizeLayout(kind, own);
  if (scope === 'topic') {
    for (const legacy of ['dir', 'group']) {
      const old = readRaw(STORAGE_KEY(legacy));
      if (old) return normalizeLayout(kind, old);
    }
  }
  return defaultLayout(kind);
}

export function useToolActsLayout(kind: string): ToolActsLayoutApi {
  const scope = layoutScopeOf(kind);
  const [layout, setLayout] = useState<LayoutItem[]>(() => initialLayout(kind, scope));
  const sentRef = useRef<string | null>(null); // 最近一次广播出去的 JSON（避免回环）；null = 还没广播过

  useEffect(() => {
    const json = JSON.stringify(layout);
    try {
      localStorage.setItem(STORAGE_KEY(scope), json);
    } catch { /* 隐私模式静默 */ }
    // 首次只落盘不广播：各实例自己会读同一份 storage，省掉整表 N 行同时开火的噪音
    if (sentRef.current === null) {
      sentRef.current = json;
      return;
    }
    if (sentRef.current === json) return;
    sentRef.current = json;
    try {
      window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { scope, json } }));
    } catch { /* 非浏览器环境 */ }
  }, [layout, scope]);

  // 同作用域的别的实例改了配置 → 这边跟着变（行内几十颗工具区共享一份配置）
  useEffect(() => {
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ scope?: string; json?: string }>).detail;
      if (!detail || detail.scope !== scope || typeof detail.json !== 'string') return;
      const incoming = detail.json;
      setLayout((cur) => {
        if (JSON.stringify(cur) === incoming) return cur;
        try {
          return normalizeLayout(kind, JSON.parse(incoming) as LayoutItem[]);
        } catch {
          return cur;
        }
      });
    };
    window.addEventListener(CHANGE_EVENT, onChanged);
    return () => window.removeEventListener(CHANGE_EVENT, onChanged);
  }, [kind, scope]);

  // 插件动作是异步取回的：取回后重算一次编排，新项并进来、失效项丢掉。
  // （取回前 normalizeLayout 已经把编排里的插件 id 留着，不会被冲掉。）
  const pluginVersion = useSyncExternalStore(
    subscribePluginModules,
    pluginModulesVersion,
    pluginModulesVersion
  );
  useEffect(() => {
    setLayout((cur) => {
      const next = normalizeLayout(kind, cur);
      return JSON.stringify(next) === JSON.stringify(cur) ? cur : next;
    });
  }, [kind, pluginVersion]);

  return {
    layout,
    setLayout,
    resetLayout: () => setLayout(defaultLayout(kind)),
  };
}

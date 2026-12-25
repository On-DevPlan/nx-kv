// 插件工具区动作（toolbar 生命周期点）的宿主前端侧。
//
// 职责三件：
//   ① 取回插件声明的动作（GET /api/plugins/toolbar），并入工具区模块表
//      ——从此它们与宿主模块一样参与编排（上栏 / 收进更多 / 排序）。
//   ② 提供点击执行：POST /api/plugins/rpc 调插件自己的 rpc 方法。
//   ③ 失败只提示，不抛——插件坏了不该让工具栏崩掉。
//
// 宿主不认识具体插件：动作项自带 pluginId 与 rpc。
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { PretaskContext } from '@nx-kv/plugin-sdk';
import { api } from '../api/client.js';
import { pluginRpc } from '../modules/pretask/use-pretask.js';
import { pluginHookHidden, usePluginUiVersion } from './registry.js';
import { useToast } from '../components/toast/index.jsx';
import { hasAsset } from '../svghub/index.js';
import {
  pluginModulesVersion,
  setPluginModules,
  subscribePluginModules,
  type ToolModule,
} from '../components/tool-acts/modules.js';

/** 插件声明的一项工具区动作（宿主聚合后的形状；与 SDK 的声明类型不同：这里带宿主唯一键与插件名）。 */
export interface HostToolbarAction {
  /** 宿主唯一键：`<pluginId>:<localId>`。 */
  id: string;
  pluginId: string;
  pluginName: string;
  label: string;
  description?: string;
  icon?: string;
  /** 出现的工具区：topic = dir/group 主题页，task = 任务编辑页。 */
  scopes: Array<'topic' | 'task'>;
  /** 点击后宿主调用的插件 rpc 方法名。 */
  rpc: string;
}

let cached: HostToolbarAction[] | null = null;
/** 缓存对应的插件清单版本（插件开关变了要重取）。 */
let cachedVersion = -1;
let inflight: Promise<HostToolbarAction[]> | null = null;

/** 已取回的动作（未取回 = 空）。 */
function pluginToolbarActions(): HostToolbarAction[] {
  return cached || [];
}

/** 动作 → 工具区模块项（宿主模块表的形状）。 */
function toModule(a: HostToolbarAction): ToolModule {
  return {
    id: a.id,
    label: a.label,
    // 图标名必须是宿主资产库里真有的——没有就退化成纯文字项。
    icon: a.icon && hasAsset(a.icon) ? a.icon : undefined,
    // 默认收在「更多」里：插件动作不抢宿主工具栏的位置，用户可拖上去。
    section: 'more',
    pluginId: a.pluginId,
    pluginName: a.pluginName,
    description: a.description,
  };
}

/**
 * 取回并并入模块表（按作用域分组）。失败保持原状——不清用户的编排。
 * version = 插件清单版本：变了就重取（插件被停用后动作要从工具栏消失）。
 */
export async function loadPluginToolbarActions(version = 0): Promise<HostToolbarAction[]> {
  if (cached && cachedVersion === version) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const d = await api<{ actions?: HostToolbarAction[] }>('/api/plugins/toolbar');
      const list = Array.isArray(d?.actions) ? d.actions : [];
      cached = list;
      cachedVersion = version;
      const byScope: Record<string, ToolModule[]> = { topic: [], task: [] };
      for (const a of list) {
        const localId = a.id.startsWith(`${a.pluginId}:`) ? a.id.slice(a.pluginId.length + 1) : a.id;
        if (pluginHookHidden(a.pluginId, `toolbar:${localId}`)) continue;
        for (const scope of a.scopes) {
          if (scope !== 'topic' && scope !== 'task') continue;
          (byScope[scope] ||= []).push(toModule(a));
        }
      }
      setPluginModules(byScope);
      return list;
    } catch {
      // 取回失败：保持上一次的状态（不并入空表），用户的编排原样保留。
      return cached || [];
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * 工具区里的插件动作：取回并登记（进模块表）+ 给出点击执行器。
 *
 * 组件只需关心两件事：模块表里多出来的项（照常渲染）与点击（交给 run）。
 * 插件开关变化时（设置页）跟一次版本重新取——停用的插件动作随即从工具栏消失。
 */
export function usePluginToolbar(ctx?: PretaskContext): { run: (id: string) => void } {
  const version = useSyncExternalStore(subscribePluginModules, pluginModulesVersion, pluginModulesVersion);
  const uiVersion = usePluginUiVersion();
  const toast = useToast();
  useEffect(() => {
    void loadPluginToolbarActions(uiVersion);
  }, [uiVersion, version]);

  const run = useMemo(
    () => (id: string) => {
      const action = pluginToolbarActions().find((a) => a.id === id);
      if (!action) return;
      void runPluginToolbarAction(action, ctx)
        .then((message) => toast(message))
        .catch((e) => toast(String((e as Error)?.message || e)));
    },
    // version 让 run 在动作表变化后指向新表
    [version, ctx, toast]
  );
  return { run };
}

/** 点击执行：调插件自己的 rpc。返回插件给的消息（缺省「已触发」）。 */
async function runPluginToolbarAction(
  action: HostToolbarAction,
  ctx?: PretaskContext
): Promise<string> {
  const res = await pluginRpc<{ message?: string }>(action.pluginId, action.rpc, {}, ctx);
  const message = res && typeof res.message === 'string' ? res.message : '';
  return message || '已触发';
}

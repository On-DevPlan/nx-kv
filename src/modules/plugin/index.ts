// plugin 模块：内部插件宿主（插件包发现 / 全局开关 / 入口可见性 / pretask 草稿 / RPC）。
import { ModuleBase } from '../../runtime/types/module.js';
import { zodActionsOf, type ZodBoundAction } from '../../runtime/action-decorator.js';
import { container, type Container } from '../../runtime/container.js';
import { registerHookProvider } from '../../core/hook-bus.js';
import { ACTIONS } from './actions/_manifest.generated.js';
import { invokePluginPromptHooks, type PromptHookInput } from './prompt-hook.js';

// 插件宿主是 prompt-plug-hook 的 provider：业务模块只经 core hook-bus 触发，不 import 本模块。
registerHookProvider({
  id: 'plugins:prompt-plug-hook',
  order: 100,
  hooks: { 'prompt-plug-hook': (ctx) => invokePluginPromptHooks(ctx as PromptHookInput) },
});

export class PluginModule extends ModuleBase {
  override readonly id = 'plugin';
  override readonly title = '插件（内部插件宿主 / pretask 入口）';
  override readonly order = 22;

  override readonly actions: readonly ZodBoundAction[];

  constructor(c: Container = container) {
    super();
    this.actions = ACTIONS.flatMap((Cls) => zodActionsOf(c.create(Cls)));
  }
}

export const pluginModule = new PluginModule();
export default pluginModule;

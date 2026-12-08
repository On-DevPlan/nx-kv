// perf 模块：本机 CLI 性能基准（#341）——只 spawn 真实 CLI 计时，不碰业务库。
import { ModuleBase } from '../../runtime/types/module.js';
import { zodActionsOf, type ZodBoundAction } from '../../runtime/action-decorator.js';
import { container, type Container } from '../../runtime/container.js';
import { ACTIONS } from './actions/_manifest.generated.js';

export class PerfModule extends ModuleBase {
  override readonly id = 'perf';
  override readonly title = '性能（CLI 启动基准）';
  override readonly order = 26;

  override readonly actions: readonly ZodBoundAction[];

  constructor(c: Container = container) {
    super();
    this.actions = ACTIONS.flatMap((Cls) => zodActionsOf(c.create(Cls)));
  }
}

export const perfModule = new PerfModule();
export default perfModule;

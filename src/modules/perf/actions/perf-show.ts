// perf show —— 读最近一次基准结果（serve 进程内存；没跑过或重启后返回 null）。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

/** perf.show 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({});

export class PerfShowAction extends ActionBase<typeof input> {
  @action({
    id: 'perf.show',
    cli: ['perf', 'show'],
    http: ['GET', '/api/perf/show'],
    summary: '读最近一次 CLI 启动基准结果（JSON；没跑过返回 null）',
    input,
  })
  override async run(_ctx: ActionInput<this['_input']>) {
    return service.lastReport();
  }
}

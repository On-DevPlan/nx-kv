// perf run —— 跑一轮本机 CLI 启动基准（spawn 真实 CLI，每次 ~3s，默认 6 次 + 预热 1 约 20s）。
import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';
import * as serviceNs from '../service.js';
const service: any = serviceNs;

/** perf.run 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  runs: z.number().int().min(3).max(20).default(6).describe('正式测量次数（每次 ~3s）'),
  warmup: z.number().int().min(0).max(5).default(1).describe('预热次数（不计入统计，仿 hyperfine）'),
});

export class PerfRunAction extends ActionBase<typeof input> {
  @action({
    id: 'perf.run',
    cli: ['perf', 'run'],
    http: ['POST', '/api/perf/run'],
    summary: '跑一轮本机 CLI 启动基准（预热 + 多次实测，输出 p50/p95 与启动税倍数；约 runs×3s）',
    input,
  })
  override async run(ctx: ActionInput<this['_input']>) {
    return service.runBench(ctx);
  }
}

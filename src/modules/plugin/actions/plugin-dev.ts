import { action } from '../../../runtime/action-decorator.js';
import { z } from 'zod';
import { ActionBase, type ActionInput } from '../../../runtime/action-base.js';

const input = z.object({
  dir: z.string().describe('插件目录（含 package.json 的 nxkv 清单；相对路径按当前目录解析）'),
  port: z.int().optional().describe('开发宿主端口（默认 7978）'),
  host: z.string().optional().describe('监听地址（默认 127.0.0.1）'),
  home: z.string().optional().describe('dev 存储目录（默认系统临时目录下的 nx-kv-plugin-dev/<pluginId>）'),
  'no-build': z.boolean().optional().describe('缺 dist 产物时不自动安装依赖并构建'),
  noBuild: z.boolean().optional().describe('同 --no-build（驼峰写法）'),
  'no-open': z.boolean().optional().describe('启动后不打开浏览器'),
  noOpen: z.boolean().optional().describe('同 --no-open（驼峰写法）'),
  check: z.boolean().optional().describe('只检查清单 / 产物 / 加载 / 生命周期声明与 RPC，不启动服务'),
});

export class PluginDevAction extends ActionBase<typeof input> {
  @action({
    id: 'plugin.dev',
    cli: ['plugin', 'dev'],
    http: null,
    summary:
      '独立启动一个插件开发宿主（只加载目标插件，隔离存储）：页面 + /api/plugins/rpc + client/style 静态资源；--check 只做契约检查',
    input,
    args: ['dir'],
    render: (d: any) =>
      d?.check
        ? d.ok
          ? '插件检查通过。'
          : '插件检查未通过（见上方逐项结果）。'
        : 'plugin dev 已退出。',
  })
  override async run(ctx: ActionInput<this['_input']>) {
    if (ctx.check) {
      const { checkPluginDir } = await import('../dev/check.js');
      const report = await checkPluginDir(ctx.dir);
      console.log(report.lines.join('\n'));
      if (!report.ok) process.exitCode = 1;
      return { check: true, ok: report.ok, pluginId: report.pluginId };
    }

    const { startPluginDev } = await import('../dev/server.js');
    const handle = await startPluginDev({
      dir: ctx.dir,
      port: ctx.port,
      host: ctx.host,
      home: ctx.home,
      build: !(ctx.noBuild ?? ctx['no-build']),
      open: !(ctx.noOpen ?? ctx['no-open']),
    });
    await new Promise<void>((resolveStop) => {
      const stop = (): void => {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        void handle.close().then(resolveStop);
      };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
    return { check: false, ok: true, pluginId: handle.pluginId, url: handle.url };
  }
}

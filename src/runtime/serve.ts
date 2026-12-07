// serve 命令的实现（平台命令，不属于任何功能域）。
//
// 从 cli.ts 拆出来：cli.ts 原来 519 行，超了「单文件 ≤ 500」的硬规则。
// 拆的是**实现**，不是契约——BUILTINS 里那条 action 声明仍留在 cli.ts。
import { APP_NAME, DEFAULT_PORT } from '../core/paths.js';
import { readFileSync } from 'node:fs';

// 版本号自己读，不从 cli.ts 拿——runtime 内部互不引用，拆文件才不会又绕回去。
const VERSION: string = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
).version;

export interface ServeCtx extends Record<string, unknown> {
  port?: number;
  'no-open'?: boolean;
  'auto-exit'?: boolean;
  idle?: number;
  'allow-origin'?: string;
}

export async function cmdServe(ctx: ServeCtx): Promise<void> {
  // 这几个 import 保持**动态**：server / localtask 的服务层只在真的起面板时才需要，
  // 静态引入会让每一条 agent 命令都背上这些模块的加载开销。
  const { startServer } = await import('./server.js');
  const { startPanelIdleGuard } = await import('../modules/localtask/ui/panel-guard.js');
  const { registerPanel, unregisterPanel, notePanelRequest } = await import(
    '../modules/localtask/service.js'
  );
  const { openBrowser } = await import('../core/open.js');
  const { autoOpenEnabled, resolvePortConflict, describeOccupant } = await import('../core/serve-port.js');

  const host = '127.0.0.1';
  const allowOrigin = ctx['allow-origin'];
  const port = ctx.port || DEFAULT_PORT;
  const autoExit = !!ctx['auto-exit'];
  // --no-open 与 NX_SERVE_NO_OPEN 都看这里：任一为真即完全不开浏览器。
  const canOpen = autoOpenEnabled(ctx['no-open']);

  // 活动观测钩子：每个进来的请求（静态或 /api）都回调一次，供空闲自释放判活。
  // 不参与响应，异常必须吞掉。看门狗要等 server 起好才创建，
  // 所以用可变 holder，让 onRequest 始终指向当前的 noteActivity。
  let noteActivity = () => {};
  const onRequest = () => {
    try {
      noteActivity();
    } catch {
      /* 观测失败不影响响应 */
    }
    // 记录「面板最近有请求」：SSE 只挂在本地任务页，切到别的页时 presence 会误判面板已关闭。
    try {
      notePanelRequest();
    } catch {
      /* ignore */
    }
  };

  let server;
  try {
    server = await startServer({ port, host, onRequest, allowOrigin });
  } catch (err) {
    if (!err || (err as { code?: string }).code !== 'EADDRINUSE') throw err;

    // 端口被占：先问一句「上面跑的是不是我」。
    const decision = await resolvePortConflict(port, APP_NAME, host);

    if (decision.action === 'reuse') {
      // 自己的面板已经在跑：不重复启动，直接把浏览器指过去。
      const addr = `http://${host}:${port}`;
      console.log(APP_NAME + ' 已在运行：' + addr);
      console.log('直接打开浏览器（不重复启动）；如需重启请先停掉旧实例');
      if (canOpen) openBrowser(addr);
      return;
    }

    // 别人占的：顺延到下一个空闲端口，再起自己的面板。
    console.log(
      `端口 ${port} 已被占用（占用者: ${describeOccupant(decision.occupant)}），改用 ${decision.port}`,
    );
    server = await startServer({ port: decision.port, host, onRequest, allowOrigin });
  }

  // server.address() 在 listening 状态下必有值且是对象（host 落地的端口）；
  // 字符串形状只出现在 unix socket（本项目不用），保守收窄一下。
  const address = server!.address();
  const boundPort = typeof address === 'object' && address ? address.port : 0;
  const addr = `http://127.0.0.1:${boundPort}`;

  // 登记自己：presence 要能问**所有**跑着面板的端口（只问默认端口会看不见
  // `serve --port` 或端口被占自动顺延出来的面板 → wait 会多开窗口）。
  try {
    registerPanel(boundPort);
  } catch {
    /* 登记失败不影响面板本身 */
  }
  const unregister = () => {
    try {
      unregisterPanel(boundPort);
    } catch {
      /* ignore */
    }
  };
  process.on('exit', unregister);

  // 孤儿文档例行维护：启动后延迟跑一次，此后每小时一次。
  // 只软删空正文且到期的孤儿；有正文的只列清单（不静默删）。失败不影响面板。
  try {
    const { startOrphanGcTimer } = await import('../modules/docs/orphan.js');
    startOrphanGcTimer();
  } catch {
    /* 计时器启动失败不影响 serve 本体 */
  }

  // 评论锚回填：给 P3 之前创建的存量划选评论补 ext_anchor（一次性，回填完空转）。
  // 失败不影响面板——锚本来就是「有则精确标注、无则不标」的增强物。
  try {
    const { startAnchorBackfillOnce } = await import('../modules/localtask/lifecycle/anchor-backfill.js');
    startAnchorBackfillOnce();
  } catch {
    /* ignore */
  }

  console.log('nx-kv · nx-kv v' + VERSION);
  console.log(`面板:   ${addr}`);
  console.log('CLI:    nx-kv help（每个按钮都有对应命令，agent 可加 --json）');
  if (autoExit) console.log('模式:   空闲自释放（面板关闭且无等待中的主题后自动退出）');
  console.log('按 Ctrl+C 停止');

  if (canOpen) openBrowser(addr);

  const shutdown = () => {
    console.log('\n正在停止...');
    server!.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // 启动空闲看门狗（仅 --auto-exit 模式）
  if (autoExit) {
    const guard = startPanelIdleGuard({ server: server!, idleSec: ctx.idle });
    // 接上活动钩子：此后每个面板请求都会刷新「最后一次活动时间」。
    noteActivity = guard.noteActivity;
  }
}


// 通用 hook 总线（core 层）：字符串键 + provider 竞争，零业务依赖。
//
// 业务模块只 import 本文件（不 import modules/plugin，避免模块互依）；插件宿主在
// 启用插件后把插件注册成 provider。语义：
//   - provider 按 order 升序（缺省 100），同序按 id 排；
//   - 第一个返回非空结果的 provider 生效（路由是策略，不叠加互相矛盾的指令）；
//   - 单个 provider 抛错 / 超时 → 跳过并继续下一个（fail-open）；全挂返回 null。
export interface HookProvider {
  id: string;
  /** 数值越小越先调；缺省 100 */
  order?: number;
  hooks: Record<string, (ctx: unknown) => unknown>;
}

export interface InvokeHookOptions {
  /** 单 provider 超时（毫秒）；缺省 5000 */
  timeoutMs?: number;
  /** 单 provider 失败/超时的观察口（调用方记日志；不传则静默跳过） */
  onError?: (providerId: string, err: unknown) => void;
}

export const DEFAULT_HOOK_TIMEOUT_MS = 5000;

const providers = new Map<string, HookProvider>();

export function registerHookProvider(provider: HookProvider): void {
  const id = String(provider?.id || '').trim();
  if (!id) throw new Error('hook provider 需要 id');
  if (!provider.hooks || typeof provider.hooks !== 'object') throw new Error(`hook provider ${id} 缺少 hooks`);
  providers.set(id, provider);
}

export function unregisterHookProvider(id: string): void {
  providers.delete(id);
}

/** 测试用 */
export function clearHookProviders(): void {
  providers.clear();
}

export function listHookProviders(): HookProvider[] {
  return [...providers.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.id.localeCompare(b.id));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    // **不能 unref**：超时是兜底语义，它必须自己把事件循环撑到点。
    // provider 返回的 pending promise 在 Linux 上不占句柄，计时器一 unref，
    // 进程会先于超时退出（CI 上表现为「Promise resolution is still pending but
    // the event loop has already resolved」）。
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`hook timeout after ${ms}ms`));
    }, ms);
    promise.then(
      (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * 触发一个 hook：按 order 逐个调 provider，返回第一个非空结果。
 * 没有 provider / 全部失败 → null（调用方走静态兜底）。
 */
export async function invokeHook<T = unknown>(name: string, ctx: unknown, opts: InvokeHookOptions = {}): Promise<T | null> {
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? Number(opts.timeoutMs) : DEFAULT_HOOK_TIMEOUT_MS;
  const queue = listHookProviders().filter((p) => typeof p.hooks?.[name] === 'function');
  for (const provider of queue) {
    try {
      const result = await withTimeout(Promise.resolve().then(() => provider.hooks[name]!(ctx)), timeoutMs);
      if (result !== undefined && result !== null) return result as T;
    } catch (err) {
      opts.onError?.(provider.id, err);
    }
  }
  return null;
}

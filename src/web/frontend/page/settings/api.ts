// settings 页的 API 收口：页面组件只消费这里的函数，不直接调 api()（模板约定）。
//
// 只搬调用不改语义：路径 / 方法 / body 与收口前逐字一致。
import { api } from '../../api/client.js';

/** 读本机设置（GET /api/setting；CLI setting get 等价）。 */
export function getSettings(): Promise<any> {
  return api('/api/setting');
}

/** 改本机设置（POST /api/setting；只改传入项，返回归一后的全量）。 */
export function saveSettings(patch: Record<string, unknown>): Promise<any> {
  return api('/api/setting', { method: 'POST', body: patch });
}

/** 读孤儿文档清单（GET /api/docs/orphans；CLI docs orphans 等价）。 */
export function getOrphans(): Promise<any> {
  return api('/api/docs/orphans');
}

/** 预演 / 执行孤儿到期清理（POST /api/docs/orphans/purge；缺省只预演）。 */
export function purgeOrphans(patch: { apply?: boolean; ttlDays?: number } = {}): Promise<any> {
  return api('/api/docs/orphans/purge', { method: 'POST', body: patch });
}

/**
 * 提示词插件注册表（GET /api/prompt/registry）：
 * `{ groups: { get, check, done }, plugins: [...] }`——时机链 + 每段内置模板正文 +
 * 变量目录，全部从插件类派生（#152）。设置页的段落导航、正文、变量清单都只读自这里。
 */
export function getPromptRegistry(): Promise<any> {
  return api('/api/prompt/registry');
}

/** 保存段模板（新建/编辑用户条目；POST /api/prompt/template/save）。 */
export function savePromptTemplate(input: {
  segment: string;
  id?: string;
  name?: string;
  text: string;
}): Promise<any> {
  return api('/api/prompt/template/save', { method: 'POST', body: input });
}

/** 切换段启用的模板（POST /api/prompt/template/activate；id=builtin 回出厂）。 */
export function activatePromptTemplate(segment: string, id: string): Promise<any> {
  return api('/api/prompt/template/activate', { method: 'POST', body: { segment, id } });
}

/** 删除段的一条用户模板（POST /api/prompt/template/delete）。 */
export function deletePromptTemplate(segment: string, id: string): Promise<any> {
  return api('/api/prompt/template/delete', { method: 'POST', body: { segment, id } });
}

/** 预览一条任务的交付（POST /api/localtasks/preview；与 CLI localtask preview 同一链路）。 */
export function previewDelivery(input: {
  id?: number;
  text?: string;
  cwd?: string;
  key?: string;
  summary?: string;
  params?: Record<string, string>;
}): Promise<any> {
  return api('/api/localtasks/preview', { method: 'POST', body: input });
}

/** 检查外部插件的 npm 来源并登记（POST /api/plugins/check；CLI plugin check 等价）。
    每个外部插件要跑一次 `npm view`，超时给足。 */
export function checkPlugins(force = false): Promise<any[]> {
  return api('/api/plugins/check', { method: 'POST', body: { force }, timeoutMs: 120000 });
}

/** 从 npm 更新一个已登记的外部插件（POST /api/plugins/update；CLI plugin update 等价）。 */
export function updatePlugin(id: string): Promise<any> {
  return api('/api/plugins/update', { method: 'POST', body: { id }, timeoutMs: 600000 });
}

/** 把来源不明的外部插件绑定到它声明的 git 仓库（POST /api/plugins/bind；CLI plugin bind 等价）。
    克隆 + 构建都在后端跑，超时给足。 */
export function bindPluginSource(id: string): Promise<any> {
  return api('/api/plugins/bind', { method: 'POST', body: { id }, timeoutMs: 600000 });
}

/** 卸载外部插件（POST /api/plugins/remove；safe = 安装根之外只注销登记）。 */
export function removePlugin(id: string): Promise<any> {
  return api('/api/plugins/remove', { method: 'POST', body: { id, safe: true }, timeoutMs: 60000 });
}

/** 按 hook UI 点位显示 / 隐藏（PATCH /api/plugins/hook；不改插件全局开关）。 */
export function setPluginHook(id: string, hook: string, visible: boolean): Promise<any> {
  return api('/api/plugins/hook', { method: 'PATCH', body: { id, hook, visible } });
}


// 任务模板的槽位抽取 / 渲染纯函数：属于 task-template 插件自己的业务实现。
// 零依赖正则实现，不引入 Handlebars；不经 nx-kv 插件 SDK，宿主也不做任何模板渲染。

const SLOT_RE = /\{\{\s*([^}{\s][^{}]*?)\s*\}\}/g;

/** 模板正文里声明了哪些槽位（按首次出现顺序去重）。 */
export function templateSlots(body: unknown): string[] {
  const seen = new Set<string>();
  for (const m of String(body ?? '').matchAll(SLOT_RE)) {
    const key = String(m[1] ?? '').trim();
    if (key) seen.add(key);
  }
  return [...seen];
}

/** 渲染模板正文：{{槽位名}} → 槽位值（没值留空）。 */
export function renderTemplateBody(body: unknown, values?: Record<string, unknown> | null): string {
  const vals: Record<string, unknown> = values && typeof values === 'object' ? values : {};
  return String(body ?? '').replace(SLOT_RE, (_all, name) => {
    const key = String(name).trim();
    const v = vals[key];
    return v === undefined || v === null ? '' : String(v);
  });
}

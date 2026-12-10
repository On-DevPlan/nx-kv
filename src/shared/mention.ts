// @ 触发的纯判定：crepe 段落内的文本前缀里找末尾的 `@query`。
// 放在 shared 是因为它零依赖，编辑器插件（components/md/pm）与面板逻辑共用同一份。
// 中文查询合法；`@` 前一位是 ASCII 词字符时不算（邮箱 / 句中标识符）。
export function mentionQueryAt(text: string): { at: number; query: string } | null {
  const m = /@([^\s@]*)$/.exec(text);
  if (!m || m.index == null) return null;
  const at = m.index;
  const prev = at >= 1 ? text[at - 1] : '';
  if (/[A-Za-z0-9_]/.test(prev ?? '')) return null;
  return { at, query: m[1] ?? '' };
}
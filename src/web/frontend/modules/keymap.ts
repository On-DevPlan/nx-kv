// 可配置快捷键（keymap）：默认键位在此声明，用户改过的键位存 prefs.keymap。
//
// Mod = Ctrl 或 ⌘；判定沿用 doc-keys 的口径（挡按住连发、输入法组合），
// 全局/局部键位处理器都从 activeBinding 现读，设置页捕获后立刻生效。
export interface KeymapCommandDef {
  id: string;
  label: string;
  /** 默认键位（规范写法：Mod[+Alt][+Shift]+Key） */
  def: string;
}

export const KEYMAP_COMMANDS: readonly KeymapCommandDef[] = [
  { id: 'settings.open', label: '打开或聚焦设置', def: 'Mod+,' },
  { id: 'panel.save', label: '保存当前面板', def: 'Mod+S' },
  { id: 'editor.find', label: '编辑器内查找', def: 'Mod+F' },
  { id: 'task.openParent', label: '评论任务：并排打开原文', def: 'Mod+Shift+O' },
];

export type Keymap = Record<string, string>;

export interface ParsedBinding {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export function defaultKeymap(): Keymap {
  const out: Keymap = {};
  for (const c of KEYMAP_COMMANDS) out[c.id] = c.def;
  return out;
}

function normKey(raw: string): string {
  return raw.length === 1 ? raw.toLowerCase() : '';
}

export function parseBinding(binding: string): ParsedBinding | null {
  const text = String(binding || '').trim();
  if (!text) return null;
  const parts = text.split('+').map((p) => p.trim()).filter(Boolean);
  const out: ParsedBinding = { mod: false, alt: false, shift: false, key: '' };
  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'mod' || low === 'ctrl' || low === 'control' || low === 'meta' || part === '⌘') out.mod = true;
    else if (low === 'shift') out.shift = true;
    else if (low === 'alt' || low === 'option') out.alt = true;
    else if (!out.key && part.length === 1 && part !== '+') out.key = normKey(part);
    else return null;
  }
  return out.mod && out.key ? out : null;
}

export function formatBinding(p: ParsedBinding): string {
  const key = /^[a-z]$/.test(p.key) ? p.key.toUpperCase() : p.key;
  return ['Mod', ...(p.alt ? ['Alt'] : []), ...(p.shift ? ['Shift'] : []), key].join('+');
}

export function canonicalBinding(binding: string): string | null {
  const p = parseBinding(binding);
  return p ? formatBinding(p) : null;
}

/** prefs.keymap 是外部数据边界：未知键 / 非法值回落默认。 */
export function resolveKeymap(raw: unknown): Keymap {
  const out = defaultKeymap();
  if (!raw || typeof raw !== 'object') return out;
  const saved = raw as Record<string, unknown>;
  for (const c of KEYMAP_COMMANDS) {
    const v = saved[c.id];
    if (typeof v === 'string') {
      const canon = canonicalBinding(v);
      if (canon) out[c.id] = canon;
    }
  }
  return out;
}

/** 设置页展示用的键帽序列：Mod 渲染成 Ctrl/⌘。 */
export function bindingTokens(binding: string): string[] {
  const p = parseBinding(binding);
  if (!p) return [binding];
  const key = /^[a-z]$/.test(p.key) ? p.key.toUpperCase() : p.key;
  return ['Ctrl/⌘', ...(p.alt ? ['Alt'] : []), ...(p.shift ? ['Shift'] : []), key];
}

/** 键盘事件 → 规范组合字符串；修饰键单按 / 连发 / 输入法组合 / 无 Mod 一律 null。 */
export function bindingOfEvent(e: KeyLike): string | null {
  if (!(e.ctrlKey || e.metaKey) || e.repeat || e.isComposing || e.keyCode === 229) return null;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  const key = normKey(String(e.key || ''));
  if (!key || key === '+') return null;
  return formatBinding({ mod: true, alt: !!e.altKey, shift: !!e.shiftKey, key });
}

export function matchesBinding(e: KeyLike, binding: string): boolean {
  const p = parseBinding(binding);
  if (!p) return false;
  if (e.repeat || e.isComposing || e.keyCode === 229) return false;
  if (!(e.ctrlKey || e.metaKey)) return false;
  if (!!e.altKey !== p.alt || !!e.shiftKey !== p.shift) return false;
  return normKey(String(e.key || '')) === p.key;
}

let active: Keymap = defaultKeymap();
let capture = false;

/** App 启动与 prefs.keymap 变化时同步；全局处理器现读 activeBinding。 */
export function setActiveKeymap(raw: unknown): Keymap {
  active = resolveKeymap(raw);
  return active;
}

export function activeBinding(commandId: string): string {
  return active[commandId] || defaultKeymap()[commandId] || '';
}

/** 设置页录键期间：已装快捷键先让路，避免把新键位同时触发成动作。 */
export function setKeyCapture(on: boolean): void {
  capture = on;
}

export function isKeyCapture(): boolean {
  return capture;
}

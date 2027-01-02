// 提示词插件契约（唯一基准：本文件；宿主只按这份声明派生 UI 与校验）。
//
// 纯类型 + 纯函数，Node 与浏览器同一份（shared 零依赖红线——zod 进不了这里；插件侧的 zod
// schema 在 modules/promptplug/base.ts，经 schema-bridge 折算成本文件的 PluginSchema 纯数据后再上注册面）。
//
// 五条铁律里的三条落在本层：
//   - 一个插件 = 一段输出 = 链内一个 order 位 = 一组写回键（assertPluginList 强制）；
//   - 顺序只存在类声明（order 字段；不再落库）；
//   - 声明是 UI 的唯一数据源（uiDescriptor 从 schema 派生，不写第二份）。

/** 字段种类（UI 控件映射的 kind，见方案 §7）。 */
export type FieldKind = 'string' | 'text' | 'number' | 'boolean' | 'enum' | 'list';

/** 单个模板变量的声明：key 是完整 ctx 路径（'task.id' / 'attach.count'）。 */
export interface FieldDecl {
  key: string;
  kind: FieldKind;
  label: string;
  desc?: string;
  enumValues?: readonly string[];
}

/** 插件 schema（注册面形态，纯数据）：由 modules/promptplug/schema-bridge.ts 从 zod shape 派生（见方案 §1.4）。 */
export interface PluginSchema<TData = unknown> {
  /** 本段模板可见的变量全集：模板变量白名单、UI「插入变量」目录都来自这里 */
  fields: readonly FieldDecl[];
  /** 未取数时的占位（UI 初值，零 I/O）；派生不出时为 null */
  blank: TData;
}

/** 单条内置模板（正文进插件类）。 */
export interface TemplateText {
  id: string;
  name: string;
  text: string;
}

/**
 * 交付时的种子数据（宿主在 run 时传进来的那一份）：任务本体 / 工作目录 / 时间目标 /
 * 来源 / 现状 / 名字 / 外部参数。**这不是「共享 ctx」**——它每段都有一份，只读。
 */
export const SEED_SEGMENTS: readonly string[] = Object.freeze([
  'task', 'cwd', 'goal', 'source', 'summary', 'name', 'params', 'rt',
]);

/** 动态段：字段由运行时对象自由决定（不按全路径声明；{{params.k}} / {{rt.prompt}} 整段放行） */
export const DYNAMIC_SEED_SEGMENTS: readonly string[] = Object.freeze(['params', 'rt']);

/** 注册面：注册表 / compose / uiDescriptor 只认这一层。 */
export interface AnyPromptPlugin {
  readonly id: string;
  readonly order: number;
  /** 触发时机 = 链名：get / check / done */
  readonly group: string;
  /** 类 XML 输出标签（'nx-kv.context' 等）；compose 按它包裹段落 */
  readonly tag: string;
  readonly label: string;
  /** 内置模板列表（至少一条，第一条 = 出厂默认） */
  readonly templates: readonly TemplateText[];
  readonly schema: PluginSchema<unknown>;
  /** 唯一出口：无参 = 文本态（模板原文）；'data' = 结构态（数据对象） */
  get(): string;
  get(as: 'data'): Promise<unknown>;
}

/**
 * 启动期校验（唯一一道）：每条断言挡掉一个真实事故。
 * #152：顺序只在**链内**要求唯一（跨组同号无意义），链内顺序由 order 决定。
 *
 * #153：**每段只看自己的数据**——模板引用的每个 `a.b` 必须落在
 * 「seed 段 ∪ 本段 dataSchema 声明」里。跨段偷数据（ack 用 repo.name）在启动期
 * 就报错，而不是渲染成空串等你去 preview 里找。
 */
export function assertPluginList(list: readonly AnyPromptPlugin[]): void {
  const ids = new Set<string>();
  const orders = new Set<string>();
  for (const p of list) {
    if (ids.has(p.id)) throw new Error(`插件 id 重复：${p.id}`);
    if (!p.group) throw new Error(`${p.id}: 必须声明 group（get / check / done）`);
    if (!Number.isInteger(p.order) || p.order <= 0) throw new Error(`${p.id}: order 必须是正整数`);
    const slot = `${p.group}#${p.order}`;
    if (orders.has(slot)) throw new Error(`order 冲突：${p.id} 与同链插件在 ${p.group} 链上都是 ${p.order}`);
    if (!String(p.get() ?? '').trim()) throw new Error(`${p.id}: 模板不能为空（空模板 = 该段永不输出，属配置错误）`);
    if (!p.tag || !/^[A-Za-z][\w.-]*$/.test(p.tag)) throw new Error(`${p.id}: tag 非法：${p.tag}`);
    const { allowedSegments, fieldKeys } = varScopeOf(p.id, p.schema.fields);
    const stray = undeclaredTemplateVars(p.get(), allowedSegments, fieldKeys);
    if (stray.length) {
      throw new Error(
        `${p.id}: 模板引用了本段没有的变量 ${stray.join(', ')}` +
          `（每段只能引用 seed（${SEED_SEGMENTS.join(' / ')}）与自己的 dataSchema 字段）`,
      );
    }
    ids.add(p.id);
    orders.add(slot);
  }
}

/**
 * 一段的「可见变量域」：seed 段 + 本段 dataSchema 的顶层段；字段键只有本段自己的。
 *
 * 这就是「每段自己提供数据」的机器化表达——不再有全局共享 ctx，
 * 因此也没有「只读段 / 可写段」这回事。
 */
export function varScopeOf(
  id: string,
  fields: readonly FieldDecl[],
): { allowedSegments: string[]; fieldKeys: string[] } {
  // `attach.list[].kind` 的顶层段是 attach（`[]` 属于目录里的元素记法，不是段名）
  const own = fields.map((f) => f.key.split('.')[0]!.replace(/\[\]$/, ''));
  return {
    allowedSegments: [...new Set([...SEED_SEGMENTS, ...own])],
    fieldKeys: fields.map((f) => f.key),
  };
}

/** 链内顺序：按 order 升序。 */
export function chainOf(plugins: readonly AnyPromptPlugin[], group: string): AnyPromptPlugin[] {
  return plugins.filter((p) => p.group === group).sort((a, b) => a.order - b.order);
}

/** UI 描述符（三端同源：CLI / HTTP / 设置页都消费它）。 */
export interface PluginUIDescriptor {
  id: string;
  /** 触发时机（get / check / done）——UI 按它分组展示 */
  group: string;
  /** 链内顺序（类声明的 order；不是存储值） */
  order: number;
  tag: string;
  label: string;
  /** 文本态 → 当前生效模板正文（= 类里 templates[0]） */
  template: string;
  /** 该插件的全部内置模板（正文在代码里，UI 只读展示） */
  templates: readonly TemplateText[];
  /** 插入变量目录（本段可见的全部字段） */
  fields: readonly FieldDecl[];
  /** 本段可见的顶层段 = seed ∪ 自己的 dataSchema 顶层（不再有「可写段」概念） */
  varScope: readonly string[];
}

/** 声明是 UI 的唯一数据源：不写第二份字段目录 / 不读顺序数组。 */
export function uiDescriptor(plugins: readonly AnyPromptPlugin[]): PluginUIDescriptor[] {
  assertPluginList(plugins);
  return [...plugins]
    .sort((a, b) => (a.group === b.group ? a.order - b.order : a.group.localeCompare(b.group)))
    .map((p) => ({
      id: p.id,
      group: p.group,
      order: p.order,
      tag: p.tag,
      label: p.label,
      template: p.get(),
      templates: p.templates,
      fields: p.schema.fields,
      varScope: varScopeOf(p.id, p.schema.fields).allowedSegments,
    }));
}

/**
 * 模板变量白名单（写路径校验，方案 §4.2 第 3 道）：
 * 点路径 `{{x.y}}` 必须在字段目录里**全路径**声明过（拦拼错的段名 / 字段名）；
 * 例外是 `params` 段——外部参数键是动态的，整段放行；裸 `{{k}}`（平铺参数 / 段名直取）放行。
 *
 * `{{#each X}}` 块内是列表元素的相对域（`{{file.localPath}}` = 元素的 file 子对象），
 * 不在声明粒度内——放行 each 块内部，但 each 的**目标路径**（X）必须已声明。
 * helper 调用里的路径 token 同样受检（`{{percent goal.elapsedSec goal.durationSec}}`）。
 * 返回未声明变量列表（空 = 合法）。
 */
export function undeclaredTemplateVars(
  template: string,
  allowedSegments: readonly string[],
  fieldKeys: readonly string[],
): string[] {
  const dynamicSegments = new Set<string>(allowedSegments.filter((s) => DYNAMIC_SEED_SEGMENTS.includes(s)));
  const fields = new Set(fieldKeys);
  const bad = new Set<string>();
  const check = (text: string): void => {
    for (const block of text.match(/\{\{[^}]*\}\}/g) || []) {
      // 先剥掉字符串字面量：`{{xmlBlock "round.text" text}}` 里的 tag 是标签名不是变量，
      // 带点的标签（round.text）否则会被当成「引用了本段没有的变量」。
      const bare = block.replace(/"[^"]*"|'[^']*'/g, '""');
      for (const m of bare.matchAll(/\b[A-Za-z_$][\w$]*\.[\w$]+\b/g)) {
        const path = m[0];
        if (fields.has(path)) continue;
        const seg = path.split('.')[0]!;
        if (dynamicSegments.has(seg)) continue;
        bad.add(path);
      }
    }
  };
  // 1. each 目标必须已声明（动态段按顶层段放行：{{#each rt.routes}}）
  for (const m of String(template || '').matchAll(/\{\{#each\s+([A-Za-z_$][\w$.]*)\s*\}\}/g)) {
    const target = m[1]!;
    if (fields.has(target) || dynamicSegments.has(target) || dynamicSegments.has(target.split('.')[0]!)) continue;
    bad.add(target);
  }
  // 2. 剥掉 each 块（迭代剥最内层；each 不嵌套是现状模板的形态）后校验其余路径
  let rest = String(template || '');
  for (;;) {
    const next = rest.replace(/\{\{#each[^}]*\}\}[\s\S]*?\{\{\/each\}\}/g, '');
    if (next === rest) break;
    rest = next;
  }
  check(rest);
  return [...bad];
}

# timecheck 优化设计（草稿）：hook 总线 + prompt-plug-hook + rt 运行时变量

- 状态：**已实现**（2027-01-02；落地差异见 §6）
- 日期：2027-01-02
- 整理自：本机与 agent 的设计讨论（原始提示词见 §1，逐字保留）
- 相关代码：`src/modules/goals/`、`src/modules/localtask/lifecycle/task-lifecycle.ts`、
  `src/modules/claim/host.ts`、`src/modules/promptplug/`、`src/modules/plugin/`、
  `packages/plugin-sdk/`

---

## 1. 原始提示词（逐字保留）

> 以下为发布方原话，未做改写。

### 1.1 起因：看 #216 的 check 流水

> 任务 #216（已完成） 在队列「nx-sk」（cwd：D:\a_js\js_proj\nx-sk）
> 查看：nx-kv localtask show --id 216 --cwd "D:\a_js\js_proj\nx-sk" --json
> 你看看这个任务的check机制的流水 大概分析一下5小时都干了什么

### 1.2 第一轮：timecheck 匮乏，设想完全插件化

> 我感觉整个timecheck都比较匮乏 来进行调研 我的理解: 如果我把timecheck完全做成插件的形式 我需要修改: 给done命令添加一个hook点 , 然后cli需要支持一个插件的区域 ,让插件自己注册check命令 功能导航栏,dock我都有相关的注册点 因为我希望做一个分支小模型嵌入, 根据ai的反馈 推导出更加灵活的后续路由机制 你可以看出 现在基本上每次后续收尾 都会在重复的自测 难以触发更加具有启发性的思考: 比如网络调研,浏览器自动化 可能是因为任务太重 agent只会选择无限自测 编写无所谓的测试代码

### 1.3 第二轮：不做彻底插件化，改优化设计

> 看来没必要彻底插件化  那优化设计吧
> 1. 生命周期触点需要优化 设计hook总线 这部分主要是旧代码的结构优化
> 2. 这个路由器单独设置成一个package插件 提供设置页 提供函数可以给宿主invoke,这个就叫做hook点就叫做prompt-plug-hook, 然后我每次timecheck的时候 -> 调用helper-> helper去invoke插件的函数 -> 插件根据invoke的ctx + 自己构建回环http 获得相关信息 自己决策 构建路由机制 这个机制你评审一下 我感觉是比较好的 完全把提示词的动态构建交给插件 宿主内部不再硬编码prompt, 这个插件提供的uihook点可以包含编辑页底部的dock+ 全局的设置页

### 1.4 第三轮：rt 运行时变量对象

> 这是什么意思 我其实是希望提示词模板模块 对于我要使用的 提供一个rt的变量对象 内部可以指代插件获得对应的提示词 [Image #1] 这样动态和静态都能兼容

（附图：设置页 → 提示词模板，左轨分「待领取交付 (get) / 每轮检查 (check) / 尝试完成 (done) / 插件区块 (gettask)」，
右栏是模板正文编辑器 + 「可用变量 (49)」列表。rt 方案要求这段模板仍然留在该页可编辑。）

### 1.5 第四轮：rt 传句柄与类型、hook ctx 与进程内 host

> OK,尽可能让rt的传入尽可能多的id句柄+相关的type形态进行传入+其他ctx变量的积极传入,从而让插件更加敏捷的构建提示词  , hook ctx 里直接带齐插件要的数据 + 一个小的进程内 host 句柄（只暴露读能力）：host.file(path) / host.tree(prefix) / host.gitSummary(sinceMs)（都是现在 /api/plugins/tree|file 背后的同一批函数，抽出来给 hook 用）。hostBaseUrl 只在 serve 在跑时作为可选字段给，插件想用 HTTP 也还能用，但默认路径不依赖它。 写一份文档 放到nxkv作为草稿任务 /nx-kv  主要是我的原始提示词和决策设计 一定要保留

### 1.6 第五轮：repo 级节点管理 + Jev 决策适配器

> 这个插件提供repo级别的 路由节点管理 以及决策的策略选择 ,支持设置标准的baseurl model apikey  让llm决策提供哪个提示词, 整体是作为适配器 jev这种决策模型的相关api 从而进行节点选择 , 底部和全局 都可以添加节点条目 来进行提示词的智能选择性构建

---

## 2. 现状摘要（调研结论）

timecheck 目前由四块拼成，全部硬编码：

| 层 | 位置 | 现状 |
|---|---|---|
| 计时 / 日志 | `goals` + `goal_checks` 表；`modules/goals/plugins/timegoal-task-store.ts` | 领取即起表；每次 check 写一行（summary + 时间四元组）；到点惰性归档 |
| 命令 | `modules/goals/actions/timegoal-*.ts` | `timegoal check --task <key> --summary <文本>` 是 agent 唯一会敲的 |
| 三段提示词 | `modules/promptplug/plugins/timecheck-{onget,oncheck,ondone}.ts` | 分属 get / check / done 三条链；内置正文在类里，设置页可覆盖（`prompt.tpl.<segmentId>`） |
| 生命周期触点 | claim：`claim/host.ts` `buildTaskDelivery` → `ensureTaskGoal`<br>check：`timegoal-task-store.ts` `checkGoalByKey` → `renderGoalChainPrompt`<br>done：`localtask/lifecycle/task-lifecycle.ts` `completeTask`（另有 `task-remove.ts` 的 `closeTasks` 共用门禁） | 全是 `if (task.timegoal)` 写死，没有通用 hook |

**为什么退化成无限自测**（#216 的 18 条 check 流水佐证）：

1. 每轮注入同一段静态文本（"可用的角度：换模块 / 换数据 / 补测试 / 补文档 / 性能…"），是**菜单**不是**指令**；
2. 菜单里成本最低的永远是"加测试 / 跑门禁"，确定性、立刻有绿色输出；
3. 没有跨轮状态识别"重复"（`goal_checks` 只有自由文本 summary，无结构化证据）；
4. 没有后果：路由被忽略也无所谓，下一轮还是同一张菜单。

---

## 3. 设计决策

### D1 — 不做彻底插件化（切分线）

- **宿主保留**：通用「目标时钟 + 检查日志」原语（`goals` / `goal_checks` 表、`evalTimegoal`、
  `taskGoalKey`）、hook 总线、CLI 命令入口。
- **插件负责**：check 策略、三段提示词的内容与动态构建、路由决策、done 门禁决策。
- 理由：时钟与日志是跨插件共享的公共账本，不该跟着某个插件版本走；策略与提示词需要高频迭代，应该能独立发版。

### D2 — 生命周期触点抽 hook 总线

- 位置：`src/core/hook-bus.ts`（字符串键、零业务依赖）。业务模块只能 import core，避免模块互依；
  `src/modules/plugin/` 在加载完成启用插件后，把声明了对应 hook 的插件注册成 provider（plugin → core 允许）。
- 触点与现状对应：

| hook 名 | 触发点 | 约束 |
|---|---|---|
| `task.claim` | `claim/host.ts` `buildTaskDelivery` 里起表之后 | `preview=true` 必须跳过（现有"预览零副作用"契约） |
| `prompt-plug-hook`（phase=check） | `checkGoalByKey` → `renderGoalChainPrompt` 之前 | 必须在 `goal_checks` 写事务**提交之后**调用（SQLite 单写者） |
| `task.done` | `completeTask` **以及 `task-remove.ts` 的 `closeTasks`** | 保持"blocked 是业务值不是异常"；面板收口与 agent done 共用同一门禁 |

- 多插件语义：按 manifest `order` 排，**provider 竞争**——第一个返回非空结果的生效，其余跳过（路由是策略，不叠加矛盾指令）。
- 失败语义：单次调用硬超时（默认 3–5s，可配）；抛错 / 超时 / 结果不合法 → 记 warn、返回 null、
  **回退内置模板**（fail-open，与现有"单插件失败只 warn"一致）。

### D3 — `prompt-plug-hook` 由 helper 调用

```text
timegoal check（CLI）
  → checkGoalByKey → applyGoalCheck（事务提交，写 goal_checks）
  → helper.invokePromptHook('check', ctx)      ← 新加，在 tx 外
       → core hook 总线 → 启用插件的 promptHook(ctx)
       → 插件返回 { rt: {...}, stop?: boolean }
  → renderGoalChainPrompt({ ...payload, rt })
       → compose(check 链) → timecheck-oncheck 模板渲染 {{rt.*}}
  → 结果仍写 promptRendered（CLI 的「本轮提示词」与 --json 字段不变）
```

- 宿主的 helper 做三件事：组 ctx、调 provider（带超时）、校验并裁剪返回值。
- 插件不被要求注册 CLI 命令：**原方案里"CLI 动态命令区"这条需求直接消失**（命令仍归宿主，插件只提供函数）。

### D4 — `rt` 运行时变量对象（动态与静态兼容）

- 段模板仍归 promptplug：留在设置页可编辑、走同一套变量白名单与保存校验、trace 照旧。
- 变量域新增 seed 段 `rt`：模板里可写 `{{rt.prompt}}`、`{{rt.route.id}}`、`{{#if rt.prompt}}…{{else}}…{{/if}}`、
  `{{#each rt.routes}}`。引擎是 Handlebars 4.x（`src/core/instruction-template.ts`），无需改渲染器。
- 渲染前由 helper 把 `rt` 填好；插件缺席 / 禁用 / 超时 / 抛错 → `rt = {}` → `{{#if rt.prompt}}` 走静态分支。
  **老模板（不引用 rt）完全不用改，零迁移。**
- 设置页「可用变量」列表来自 `prompt.registry` → `uiDescriptor` → `p.schema.fields`：
  把固定 rt 字段声明进段的 zod schema（`goal-shape.ts` 等）即可自动出现在列表里，保存校验也自动放行。
- 实现细节：
  - `src/shared/prompt-plugin.ts` 的 `SEED_SEGMENTS` 增加 `rt`；`undeclaredTemplateVars` 需把 `rt`
    与 `params` 一样按动态段放行（注意当前正则只匹配两级路径，`{{#each rt.routes}}` 的目标检查要按顶层段判断）；
  - 固定契约字段声明进 schema（带中文 label）；插件特有扩展放 `rt.data`（动态子段）；
  - `rt.prompt` 长度上限（如 4000 字），helper 校验裁剪，防止插件返回整份文档撑爆提示词。

### D5 — hook ctx 契约：带齐 id 句柄 + 类型形态 + 进程内 host

发布方要求：`rt` 与 hook ctx 尽量多带 id 句柄、带类型的结构、以及其它 ctx 变量，让插件敏捷构建提示词。

```ts
interface PromptHookEvent {
  hook: 'prompt-plug-hook';
  phase: 'claim' | 'check' | 'done';
  task: {
    id: number; seq: number; round: number;
    text: string; status: string;
    topicKey: string; cwd: string;
    repoKey: string; groupKey: string;
    boardKey?: string; projectKey?: string;
  };
  goal: {
    key: string;                     // task:<topicKey>:<seq>
    durationSec: number; startedAt: string; deadline: string;
    elapsedSec: number; remainingSec: number; overtimeSec: number;
    reached: boolean; archived: boolean;
    customPrompt: string;            // goals.prompt 里的用户自定义（可能为空）
  };
  check?: {
    summary: string; at: string; count: number;
    sinceLastCheckSec?: number;
    history: Array<{ at: string; elapsedSec: number; remainingSec: number;
                     overtimeSec: number; reached: boolean; summary: string }>;
  };
  evidence: {                        // 宿主采集，非 agent 自报
    head: string;
    commits: Array<{ sha: string; subject: string; at: string }>;
    changedFiles: string[];
    testsChanged: boolean;
  };
  attachments?: unknown;             // 附件清单（与交付同源）
  group?: unknown;                   // 组上下文（与交付同源）
  params?: Record<string, string>;   // 外部参数
  host: {                            // 进程内只读句柄（不依赖 serve）
    file(path: string): Promise<{ path: string; size: number; binary: boolean;
                                  truncated: boolean; content: string }>;
    tree(prefix: string): Promise<{ entries: Array<{ name: string; path: string;
                                    type: 'dir' | 'file'; size?: number }>;
                                    truncated: boolean }>;
    gitSummary(sinceMs: number): Promise<{ head: string; commits: Array<{ sha: string;
                                    subject: string; at: string }>; changedFiles: string[] }>;
  };
  hostBaseUrl?: string;              // 仅 serve 在跑时提供；可选逃生口
}

interface PromptHookResult {
  rt?: Record<string, unknown>;      // 直接进模板变量域
  stop?: boolean;                    // 声明独占，后续 provider 跳过
}
```

- **默认路径不依赖 HTTP**：`host.file / host.tree / host.gitSummary` 是 `/api/plugins/tree|file` 背后的同一批函数，
  抽出来给 hook 用；CLI 场景（agent 敲 `timegoal check`，serve 未启动）也能工作。
- `hostBaseUrl` 只作为可选字段：插件想走 HTTP（例如复用现有端点）仍然可以，但不作为默认假设。
  （评审意见：原方案"插件自己构建回环 HTTP"在 CLI 路径没有 server、且事务内回环有 SQLite busy 风险，
  因此降级为可选项。）

### D6 — 插件 UI 触点

- **任务编辑页底部 dock**：`gettask(ctx)` 的 `ui.panel`（现有 `task.dock` 槽位）；
  不需要往交付提示词塞区块时，`data()` 返回 `null` 即可。
- **全局设置页**：现有槽位里没有"设置页 tab"；两条路：
  - 走 `sidebar.foot` + `plugin.page`（`#/plugin/<id>/<page>`），零宿主改动；
  - 或新增 `settings.tab` 槽位（改 `src/web/frontend/plugin-host/slots.ts` + 设置页挂载）。
  **待定**，倾向于先用插件自有页。

### D7 — 路由与防循环（插件内部实现）

- 插件决策输入：§D5 的 ctx（含 check 历史、evidence、时间进度）+ 自己持久化的路由状态。
- 路由输出：固定枚举（如 `web_research` / `browser_walkthrough` / `independent_review` /
  `real_data_probe` / `perf_bench` / `refactor_cleanup` / `consolidate`），每个 route 一段模板正文。
- 防循环的确定性前置规则（模型不可用也能工作）：
  - 连续 N 轮同一 route 且 evidence 无变化 → 禁用该 route；
  - summary 相似度超阈值 → 判"无新信息"；
  - "自测/重构"类 route 连续配额用完 → 强制切外部证据类；
  - 小模型超时/失败 → 按轮次轮转兜底。
- 证据来源用 §D5 的 `evidence`（宿主采），不靠 agent 自报 summary。
- 路由状态存插件自己的表（`ctx.storage` + `storageVersion` / `migrateStorage`），不写宿主 `goals` / `goal_checks`。

### D8 — 兼容与失败语义

- 插件缺席/禁用/抛错/超时 → 回退现有内置模板；check 不能因此坏。
- 现有用户覆盖 `prompt.tpl.timecheck-*` 继续有效（模板仍归 promptplug），无需迁移。
- `timegoal check` 的输出契约不变：人读渲染 + `--json` 的 `promptRendered` 字段。
- 旧 agent 命令（`nx-kv timegoal check --task … --summary …`）保持不变。

### D9 — 已评估但未采纳

| 方案 | 结论 |
|---|---|
| CLI 动态命令注册（插件自己注册 check 命令） | 不需要。命令归宿主，helper 转发即可，避免破坏静态命令表 / 契约快照 / registry 自检 |
| 插件默认走回环 HTTP 取数据 | 不采纳为默认。CLI 无 server；事务内回环有 SQLite busy 风险。改为 ctx + 进程内 `host`，HTTP 仅可选 |
| 插件直接 return 整段提示词字符串（绕开 promptplug） | 不采纳。会丢设置页编辑、变量校验、trace、旧覆盖兼容；改为 `rt` 注入 |

---

## 4. 实施阶段（建议）

| 阶段 | 内容 | 涉及文件 |
|---|---|---|
| P0 | `core/hook-bus.ts` + claim/check/done（含 `closeTasks`）三触点，内置 timegoal 改走总线，行为不变；单测覆盖注册/超时/失败/顺序 | `src/core/hook-bus.ts`、`src/modules/plugin/host.ts`、`claim/host.ts`、`goals/plugins/timegoal-task-store.ts`、`localtask/lifecycle/task-lifecycle.ts`、`task-remove.ts` |
| P1 | `rt` seed 段 + 变量白名单/`#each` 目标放行；三处 seed 注入；schema 声明 rt 字段；插件 SDK 加 `promptHook` | `src/shared/prompt-plugin.ts`、`promptplug/plugins/goal-shape.ts`、`claim/assemble.ts`、`task-lifecycle.ts`、`packages/plugin-sdk/src/index.ts` |
| P2 | `packages/plugin-router`：设置页 + dock + 路由表 + 确定性防循环；evidence 采集接入 | 新插件包、`goals/plugins/timegoal-task-store.ts` |
| P3 | 小模型路由（可选，HTTP/CLI 可配，超时 fail-open） | 插件包内部 |

---

## 5. 待定项

1. 全局设置页：`sidebar.foot` + 插件页，还是新增 `settings.tab` 槽位？
2. `rt` 固定契约字段的最终清单（`rt.prompt` / `rt.route.*` / `rt.forbid` / `rt.data.*`）。
3. `timecheck-onget` / `timecheck-ondone` 是否也支持 `rt`（建议支持，same hook，phase 区分）。
4. 小模型的具体形态（本地 HTTP / 子进程 CLI）与默认超时。

---

## 6. 实现状态（2027-01-02 落地）

### 已落地

| 层 | 落点 | 说明 |
|---|---|---|
| hook 总线 | `src/core/hook-bus.ts` | 字符串键、按 order、第一个非空生效、单 provider 5s 超时、失败跳过 |
| 插件 provider | `src/modules/plugin/prompt-hook.ts` | 组 ctx（任务/目标/check 历史/宿主采集的 git 证据）+ 进程内只读句柄 `host.file/tree/gitSummary` + 可选 `hostBaseUrl` |
| 三触点 | claim `claim/host.ts`、check `goals/plugins/timegoal-task-store.ts`、done `localtask/lifecycle/task-lifecycle.ts` | claim 预览零副作用不调；check 在写事务提交后调；done 门禁文案渲染前调 |
| `rt` | `src/shared/prompt-plugin.ts` + `goal-shape.ts` + 三个 timecheck 段 | `rt` 进 seed 段、按动态段放行（含 `{{#each rt.x}}`）；缺席 = `{}`，`{{#if rt.prompt}}` 走静态分支 |
| router 插件 | `packages/plugin-router/` | repo 级节点 CRUD + 策略 rule / jev / openai + 设置页 + 任务 dock + 决策流水 |

### 与草稿的差异（评审后定稿）

1. **提示词走 `rt`（草稿里的 C），不是 A/B**：段模板仍归 promptplug（设置页可编辑、变量白名单、trace 全保留），插件只填运行时变量。
2. **节点是数据不是枚举**：草稿写死 7 条 route；落地为 repo 级节点表（key/label/directive/prompt/forbid/kind/enabled），用户可增删改。
3. **节点生效规则**：本仓库有行 → 只用本仓库启用项；本仓库没行 → 全局节点；都没有 → 内存出厂默认（**读路径不写库**）。本仓库有行但全禁用 = 显式关闭，不回落。
4. **模型只是适配器**：`jev` 走 `POST /v1/systemone` 的 choice（criteria = 候选节点，取 probabilities 最大）；`openai` 走兼容 `/chat/completions`（只回节点 key）。模型失败/超时一律回落规则，check 不会因模型不可用而坏。
5. **连接配置**：baseUrl / model / apiKey / timeoutMs 四件套；apiKey 明文落插件自有表、`settingsGet` 只回 `apiKeySet`；超时上限 4000ms（hook 总线单 provider 预算 5s）。
6. **设置页不新增槽位**：走 `sidebar.foot` + `plugin.page`（全局节点），任务页 dock 管本仓库节点（`gettask().ui.panel`）。

### 验证

- 单测：`hook-bus`（7）、`prompt-rt`（5）、`router-nodes`（10，含 v1→v2 迁移）全绿；全量 1573 单测 + 132 vitest。
- 隔离环境（`NX_KV_HOME` 指到 temp + 临时端口）实测：规则策略 / Jev / OpenAI 三条路径、节点 CRUD、repo 覆盖、全禁用边界、删节点回落、插件禁用后静态兜底。
- 面板实测（Playwright）：任务 dock「路由」tab 首屏显示决策流水、节点管理默认折叠、展开 7 节点；设置页策略下拉 + Jev 字段；无 console 错误。截图见 `.tool/present/314/`。

### 仍留的边界

- `rt` 目前只注入 check 链（claim/done 的 provider 会调，但两段模板还没消费 `rt`；结构已留好）。
- 小模型不做流式；不做多轮对话式路由。
- 节点排序字段已有（position）但没有拖拽调整 UI（新增按插入序追加）。
- apiKey 明文是本机自用凭据的既定纪律（与 nx-sk 一致），不是密文。

---

## 附：证据与代码索引

- check 流水：`nx-kv localtask timegoal-log --id 216 --cwd "D:\a_js\js_proj\nx-sk"`（18 轮）
- 现状实现：`src/modules/goals/plugins/timegoal-task-store.ts`（`checkGoalByKey` / `applyGoalCheck` /
  `renderGoalChainPrompt`）、`src/modules/goals/actions/timegoal-check.ts`、
  `src/modules/localtask/lifecycle/task-lifecycle.ts`（`completeTask` / `renderDoneGuard`）、
  `src/modules/claim/host.ts`（`buildTaskDelivery`）、`src/modules/claim/assemble.ts`（`seedCtx`）
- 提示词插件：`src/modules/promptplug/plugins/timecheck-{onget,oncheck,ondone}.ts`、
  `src/modules/promptplug/factory.ts`、`src/shared/prompt-plugin.ts`（`SEED_SEGMENTS` /
  `varScopeOf` / `undeclaredTemplateVars`）
- 插件系统：`src/modules/plugin/host.ts`、`registry.ts`、`src/modules/plugin/actions/plugin-rpc.ts`、
  `packages/plugin-sdk/src/{index,client}.ts`、`src/web/frontend/plugin-host/slots.ts`

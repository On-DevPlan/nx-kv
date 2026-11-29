---
name: "dev-nxkv"
description: "nx-kv 仓库的动作手册。A 序列 = 标准 SOP（照着做：加一种附件类型、领取任务与扩展任务上下文、加或改命令与业务规则、改面板交互、加面板页面、改提示词交付、发版、排障与定位、查库与改数据、改编排闸门、开发或扩展 pretask 插件、校准本手册）；B 序列 = 相关知识与特殊规则（概念与寻址、命令与接口契约、提示词模板与上下文、存储与迁移、前端面板地图、测试与夹具、契约生成、交付门禁与红线、插件架构与契约）。触发词：改 nx-kv、加一种附件类型、扩展附件类型、attachments kind、领任务、get、领取、交付提示词、上下文知识、扩展上下文、加命令、加接口、加 action、改业务逻辑、改判定、改事务、改面板、改交互、修 UI、按钮点不动、白屏、快捷键、加页面、加面板、改前端、改样式、加图标、图标不显示、菜单全是文字、扩展图标、svg 资产、改提示词、改模板、模板变量、发版、CHANGELOG、打 tag、升版本、契约、gen:dart、报错、排障、找不到代码、定位代码、查数据库、改数据、备份恢复、任务依赖、闸门、编排、状态机、ready 判定、SOP 过期、校准 skill、开发插件、加插件、插件包、pretask 插件、插件生命周期、插件入口、插件设置页、plugin-sdk、dir-annotate、task-template、skill-ref、gettask、candidates、onTaskCreated、草稿迁移、标准插件流程、扩展其他插件、插件独立开发、plugin dev、dev host、插件契约检查、plugin dev --check、外部插件开发、dev-nxkv。仅用 nx-kv 领任务/提交任务时不要用本 skill。"
---

# dev-nxkv — A 序列照着做，B 序列查知识

本文件**只做路由**。两类内容分得很清：

- **A 序列 = 标准 SOP**：一张任务单 → 一篇照着做就完事的动作序列
  （前置 → 判定 → 动作 → 自检 → 失败分支 → 反模式）。
- **B 序列 = 相关知识**：概念、口径、契约、规则、红线——**可查的表 + grep 哪个关键字能找到它**，
  不贴无意义的代码量。

## 第 0 步：判序列（一次判定，别跳）

| 你的处境 | 去哪 |
|---|---|
| 有一张具体任务单，要动手改 | A 序列里对得上的那篇 |
| 只有现象，不知道在哪 / 不确定该改哪层 | `A08-排障与定位.md`（先定位，定位完它会告诉你去哪篇） |
| 只想查概念、key 口径、变量表、门禁红线 | B 序列 |

## A 序列 · 标准 SOP（入口）

| SOP | 一句话 |
|---|---|
| `A01-加一种附件类型.md` | 加一种附件/资源 kind：迁移 → 登记 → 模板（序列化 + 知识化）→ 附件区 → 说明书与测试 |
| `A02-提示词模板与扩展.md` | 讲透整个提示词模板体系（八个区块 / 模板条目 / ctx / 引擎 / 设置面板）+ 三种规范的扩展方法与检查点 |
| `A03-加或改命令与业务规则.md` | 加一条命令/接口，或改 service 的判定、事务、错误语义、派生字段 |
| `A04-改面板交互.md` | 改既有页面的交互/组件/样式；探针实测是强制环节 |
| `A05-加面板页面.md` | 加页面/面板：一个目录 + 四处登记 + 路由逐字互逆 |
| `A06-改提示词交付.md` | 改交付给 agent 的提示词、区块模板、变量 |
| `A07-发版.md` | 定级 → CHANGELOG → 契约重生成 → 对外收口 → push → CI 发布 |
| `A08-排障与定位.md` | 现象 → 四步定位 → 四条定位链 → 症状速查 → 转具体 A |
| `A09-查库与改数据.md` | 只读查询 / 现成命令优先 / 备份再动手 |
| `A10-改编排闸门.md` | 任务依赖 / DAG / ready 判定 / 状态机 / 事件 |
| `A11-校准skill.md` | 本手册的现读现写校准与加 SOP 规矩 |
| `A12-扩展图标与挂载.md` | 加一份图标资产 / 给工具区与菜单挂图标：资产 → 模块表 → 四处渲染层 → 挂载守护；**降阶**：不做页面、不加入口、界面不出现「SVG/资产」 |
| `A13-开发或扩展插件.md` | pretask 插件全生命周期：建包 → server 入口 → client 自注册 → 自有存储 → 上下文/宿主 API → 生命周期接线 → 构建发现 → 独立开发（`plugin dev` / `--check`）→ 测试 → 门禁；含「已有插件加东西」的扩展配方 |

## B 序列 · 相关知识与规则（被引用，不是入口）

| 知识 | 内容 | 什么时候查 |
|---|---|---|
| `B01-概念与寻址.md` | topic / repo / group / ref / attach 的关系、key 口径、**grep 定位关键字表** | 名字对不上、key 不知道怎么算、不知道该 grep 什么 |
| `B02-命令与接口契约.md` | action 骨架、zod 内联、service/repo 分层、事务与 CLI/HTTP 路由 | 要加一条命令或改判定 |
| `B03-提示词模板与上下文.md` | 八个区块、ctx 从哪来、模板语法与 helper、模板存储与作用域、变量知识化两处 | 交付里少了一段 / 变量是空的 / 模板写错 |
| `B04-存储与迁移.md` | schema 版本、迁移边、12-step 重建、`@decision` 决策文件、设置键 | 要建表/改列/扩 CHECK |
| `B05-前端面板地图.md` | 页面与组件在哪、路由登记四处、探针坑位表 | 改前端但不知道文件在哪 |
| `B06-测试与夹具.md` | 测试目录与命名、临时库夹具、隔离 env、已知噪音 | 要加测试 / 测试跑挂了 |
| `B07-契约与生成.md` | `pnpm gen` / `gen:dart`、contract guard 四条底线 | 改了 action 声明、对外契约面变了 |
| `B08-交付门禁与红线.md` | 五道 lint、typecheck/test/build、汇报六问、提交规矩、模块边界红线 | 收尾前、提交前 |
| `B09-插件架构与契约.md` | 插件包发现、definePlugin / EntryView / PluginClientApi / PretaskContext、宿主 HTTP 能力、独立开发宿主（`plugin dev`）、生命周期表、文件地图与红线；SDK 只放通用契约 | 开发插件、独立调试插件或核对插件边界 |

> **A 引用 B，不复制内容**：机械细节（迁移写法、action 骨架、探针坑位）都在 B 里，
> A 只说「做这步 → 见 B0x」。否则 11 条垂直 SOP 会膨胀回知识库
> （#202 之前曾膨胀到 2735 行，被门禁拦回）。

## 五条全局门禁（每条 SOP 收尾都过）

1. **全仓 TS**：源码只有 `.ts` / `.tsx`；import 路径**保留 `.js` / `.jsx` 后缀**，loader 解析到同名 TS 文件。
2. **一条 action 一个文件**：`src/modules/<id>/actions/<cli首词>-<动词>.ts`，`@action` + zod 契约内联 + 方法名 `run`；`cli` 必须有，`http` 可为 `null`。改完 `pnpm gen`，并**重启 serve**。
3. **schema 只加不改**：新迁移 `vN+1.sql`（已发布快照不可变）+ `DIRECT_EDGES` 登记边 + 每张 `CREATE/DROP TABLE` 前一行 `-- @decision docs/decisions/<文件>.md` 且该文件真实存在。
4. **前端只走 HTTP**：禁止 import `modules/` `runtime/` `core/`，只能用 `src/shared/`；页面不裸调 `api()`，收口到 `page/<name>/api.ts`。
5. **测试不碰真实库**：一律 `tests/support/test-store.mjs` 的临时库；动真实库前先 `node bin/kv.mjs db backup`。

## 事实现查（不要记数字、不要信旧文档）

```powershell
node bin/kv.mjs routes                      # 全部命令 ↔ 路由（条数以输出为准）
node bin/kv.mjs routes --module <id>        # 某模块有哪些入口
node bin/kv.mjs help --json                 # 可解析的命令表
grep -n CURRENT_SCHEMA_VERSION src/core/db/version.ts   # schema 版本
ls src/core/db/migrations/*.sql             # 迁移到尾号
ls src/modules/                             # 现存模块（历史模块会被删）
ls packages/                                # 插件包（nxkv 字段自注册）
pnpm gen:plugins                            # 重新生成宿主可加载的插件清单
pnpm run                                     # 全部脚本（lint/typecheck/build/test…）
```

## 序列约定（`pnpm lint` 强制）

- 文件名固定 `<序列><两位序号>-<动作>.md`，序列只有 `A`（标准 SOP）/ `B`（相关知识）。
- A 是**入口**（照着做），B 是**被引用的知识**（查）；A 里引用 B，不复制内容。
- 新增 SOP 必须挂进上面的表并被本文件路由；**A、B 各至少一条**，否则门禁失败。
- SOP 里的路径与 `node bin/kv.mjs <cmd>` 都会被逐条核对——写错路径、写不存在的命令，lint 直接拦。

> 本 skill 记的是**动作**，代码是唯一真相。步骤里的路径不存在时，先跑 `A08-排障与定位.md` 重新定位，再按 `A11-校准skill.md` 回写。

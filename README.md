# nx-kv

本机任务队列 + 文档库 + 仓库登记的一体化工具。一个 `npx` 命令起一个 Web 面板，同时提供同构 CLI——
**面板上的每个按钮，底层都是同一条 CLI 命令**，输出 `--json` 即可被任何 agent 直接消费。

所有数据都在本机 SQLite（`~/.nx-kv/nxkv.db`，schema 版本以 `nx-kv system status` 为准），**不需要登录、不访问任何后端**。
附件同样只落本机附件仓；没有云端图床、没有同步开关。

任务正文可以直接**嵌图片与文档**（标准 markdown：`![说明](fileId)` / `[文件名](fileId)`）：

- 图片 / 文件：字节在本机附件仓（`~/.nx-kv/attachments/local/`），交付时直接给绝对路径；
- 文档（ref）：DB 实体（`refs` + `ref_bodies` + `ref_bindings`），有 desc 与归属，没有文件路径。

## 术语（速查）

完整术语以 [assets/nx-kv/SKILL.md](assets/nx-kv/SKILL.md) 为准。

- **主题（topic）**：任务队列容器，由「完整 cwd + 项目组」派生；一个主题只属于一个仓库。
- **本地任务（task）**：`tasks` 行，主题内用 `seq` 编号；生命周期 pending / claimed / done / cancelled。
- **项目组（group）**：`repos.type='group'`；CLI 命令名沿用 `board`，概念名统一为项目组。
- **仓库（repo）**：`repos.type='repo'`，UI 里也叫「项目」。
- **参考仓库（ref repo）**：`repos` 里参考身份的行（store `type=ref`），可绑项目组或仓库；不是文档库。
- **文档（ref）**：`refs` 行 + 正文（`ref_bodies`）+ 归属（`ref_bindings`）；id 是稳定地址，desc 是快速定位。
- **附件（attachment）**：`attachments` 行，kind 为 file / url / task / ref / folder / repo。
- **看板（board）**：项目组的历史别名；CLI / frontmatter 保留，实体名用项目组。
- **提示词区块（block）**：按 `get` / `check` / `done` 三条时机链装配——get 链有 context / attachment / round / timecheck-onget / ext / ack / getloop，check 链 timecheck-oncheck，done 链 timecheck-ondone；每段独立数据域，用户层模板可在设置页按段管理。

## 快速开始

**给 agent（全自动安装）**：把下面这段原文丢给任何 agent，它会自己配环境、装包、装 skill、
启动面板并自检——参考现代 agent 产品的一键入场做法：

> 「读取 https://raw.githubusercontent.com/On-DevPlan/nx-kv/main/assets/nx-kv/QUICKSTART.md ，
> 按 SOP 安装 nx-kv（没有 node/npm 就先配环境），安装 nx-kv skill 到你的用户 skills 目录，
> 启动面板并告诉我它能做什么。」

SOP 全文见 [assets/nx-kv/QUICKSTART.md](assets/nx-kv/QUICKSTART.md)
（npm 包内同路径；安装后位于 `$(npm root -g)/nx-kv/assets/nx-kv/`）。

**给人类（本机开发）**：

```bash
pnpm install

# 开发模式（一条命令：vite + 后端一起起，ctrl-c 一起退）
pnpm dev              # vite :5181 + 后端 :7877，/api 自动代理到后端实际端口

# 只想跑其中一半时
pnpm run dev:serve    # 只起后端 :7877
pnpm run vite         # 只起 Vite :5181（等价于 npx vite）

# 生产模式
pnpm start            # 构建 + 起面板

# 校验：lint + 类型检查 + 构建 + 端到端冒烟 + 单元/一致性测试
pnpm test
```

## 内置插件（pretask）

`nx-kv` 自带三个**内置插件**，随 npm 包一起分发，`npx nx-kv serve` 安装后即可用（无需另装插件）：

| 插件 | 能力 | 入口 |
|---|---|---|
| 任务模板 `task-template` | 新建任务的正文模板 / 槽位填写 / 模板管理；任务页底部 dock 可给任意任务绑定多条模板作补充要求（模板按全局 / 当前仓库隔离，可现场新建与编辑） | 新建页下拉 + 任务 dock + 左下角「任务模板」 |
| 目录批注 `dir-annotate` | repo 主题直接进项目目录、group 主题先选仓库；给文件加批注并生成任务草稿；任务页底部「目录要求」按主题启用仓库的目录 / 文件维护要求（带文件树浏览与筛选，路径不存在时可直接创建目录 / 文件，支持多级相对路径与绝对路径，领取时提醒更新） | 新建页下拉 + 任务 dock + 左下角「目录批注设置」 |
| 技能引用 `skill-ref` | 扫描仓库 `.claude/skills` 与自配置目录；把技能绑定到任务，领取时要求 agent 强制加载；设置页可为配置目录（hub）里的技能逐项设置显示 / 隐藏（带筛选、可收起、全部开启 / 关闭；隐藏只影响任务 dock 预览列表，搜索仍覆盖全部技能池） | 任务编辑页底部 dock + 左下角「技能引用设置」 |

插件**自注册**入口、页面、侧栏与自有存储；`nx-kv` 只负责生命周期（发现 / 启用停用 / 迁移版本 /
入口聚合 / 可见性与默认项 / gettask 任务区块）和调用（`buildDraft` / RPC / 页面挂载 / 交付区块）。
每个主题可在「配置新建页行为…」里选择下拉显示哪些入口、以及点「＋ 新建页」默认触发哪一项；
插件还可以通过 `gettask()` 在任务编辑页底部注册自己的 tab，并把任务绑定数据作为
`nxkv.plugin.<插件>.<区块>` 追加到领取提示词（模板可在设置 → 提示词模板里改）。
设置 → 插件会列出每个插件的 hook UI 点位（左下角设置页 / 编辑页 dock / 工具栏动作 / 新建页入口），
可逐点位显示或隐藏，不必整体停用插件。

完整生命周期与扩展指南见仓库内开发 skill（.claude/skills/dev-nxkv，A13「开发或扩展插件」）。插件清单与状态：

```bash
nx-kv plugin list --json
nx-kv plugin entries --topic <topicKey> --json
nx-kv plugin gettask --json
nx-kv plugin toolbar --json
nx-kv plugin candidates --pluginId skill-ref --cwd <repoRoot> --json
```

### 外部插件（独立 npm 包）

内置插件之外，插件也可以做成**独立仓库 / 独立 npm 包**，通过 `plugin add` 登记后加载：

```bash
nx-kv plugin add D:\path\to\plugin-repo     # 本机目录（缺 dist 时按需构建）
nx-kv plugin add npm:nx-kv-db               # npm 包
nx-kv plugin add github:owner/repo           # GitHub 仓库（clone + 按需构建）
nx-kv plugin remove <id|包名> [--purge]      # 注销（--purge 删除安装根内的目录）
```

安装根：`$NX_KV_HOME/plugins`（npm 包落在其 `node_modules`，git 仓库落在 `repos/`）。
外部插件与内置插件共用同一套生命周期与 RPC；client 由 `/plugins/<id>/client.js` 提供。
插件页可在 `registerPlugin` 的 `pages` 里声明 `fullscreen: true`，宿主会提供全屏切换。

示例：`nx-kv-db`（独立仓库）是通用 SQLite 数据库管理插件——选择本机库文件、浏览表/视图与结构、
行级增删改、自定义 SQL 多结果集、全屏查看。

插件独立开发不必启动完整任务面板：

```bash
nx-kv plugin dev D:\path\to\plugin-repo              # 隔离存储 + 插件页 + RPC + 热刷新
nx-kv plugin dev D:\path\to\plugin-repo --check      # 只做清单 / 产物 / 加载 / RPC 契约检查
```

## 常用命令

```bash
# 领活：有任务立即领走；没有立即 timeout（不阻塞）
nx-kv localtask get --json
# → { status:"ok", task:{ id, text, attachments? }, instruction:"…" } 或 { status:"timeout" }

# 等人：阻塞等到下一条任务（本轮最后一步；timeout 是业务结果，exit 0）
nx-kv localtask get --timeout 180 --json

# 查看 / 投递 / 完成 / 重开
nx-kv localtask show --id <n> --json
nx-kv localtask add "正文（Markdown）" --json
nx-kv localtask add "长任务" --duration 2h --goal-prompt "先写测试" --json
nx-kv localtask done --id <n> --summary "改了什么 / 怎么验证 / 遗留问题" --json
nx-kv localtask reopen --id <n> --text "<新正文>" --json
```

`get` 是**领取**动词（改状态、带时间目标会起表）；查看一律用 `show`，要预览交付又不领取用 `preview`。
完整命令表由 action 声明自动生成：`nx-kv help`；命令与 HTTP 端点互相可查：`nx-kv routes`。

## 队列与主题

```bash
nx-kv localtask list --json                       # 全部主题：目录、现状、等待中、待领取数
nx-kv localtask search --q "关键字"               # 单主题内搜任务（默认最新优先，只回轻量行）
nx-kv localtask update --id <n> --text "<新内容>"  # 改正文（未领取时）
nx-kv localtask reorder --id <n> --before-id <m>  # 调序
nx-kv localtask remove --id <n>                   # 软删除（task restore 可恢复）
nx-kv localtask chain --id <n> --json             # 任务链（history + fork）
nx-kv localtask topic add --cwd <目录>             # 建主题
nx-kv localtask topic remove --cwd <目录> --force  # 删主题（有未领取任务默认拒绝）
nx-kv localtask prune --days 30 --json            # 清理旧终态任务
```

不带 `--cwd` / `--key` 时按**进程当前目录**定位。同一目录同一时刻只挂一个 `wait`；
`get` 与 `wait` 不要并发跑（都在同一队列上抢任务）。

## 附件（全部本机）

任务正文用**标准 markdown** 引用附件：

```
修一下首页 logo  ![设计稿](3f2a1b…9c)       # 图片
补充材料见 [需求说明.docx](b71e…04.docx)     # 其他文件
```

括号里是本机附件仓的 `fileId`（32 位 hex）。`http(s)://`、相对路径不算附件。

```bash
nx-kv file upload --path "D:\设计\首页.png" --json    # 落本机附件仓，返回 fileId + markdown 片段
nx-kv localtask attach --id 3 --path "D:\doc\需求.docx"  # 上传并嵌入正文
nx-kv localtask attach --id 3 --fileId <fileId>          # 引用已有附件
nx-kv localtask attach --id 3 --url https://example.com  # 外链
nx-kv localtask attach --id 3 --task 7                   # 同主题任务引用
nx-kv localtask attach --id 3 --ref <refId> [--inline]   # 文档绑定（--inline 交付带全文）
nx-kv localtask attach --id 3 --path "D:\doc\需求.docx" --no-embed  # 只挂附件区
nx-kv localtask attachments --id 3 --json                # 清单（含本地绝对路径）
nx-kv localtask detach --id 3 --attachment <id>          # 解除关系
```

**没有 `file sync`、没有自动下载开关、没有云端图床**：上传即落盘，命中即给 `localPath`；
未命中时清单会明确写「本机附件仓没有这个文件」。

清理无主资源：

```bash
nx-kv file orphans --json     # 没有被任何任务/文档引用的上传
nx-kv file prune --dry-run    # 先看
nx-kv file prune              # 回收（DB 行 + 附件根内的字节）
```

## 文档库（refs）

ref 是 DB 实体：`refs`（id / locator / desc / 归属）+ `ref_bodies`（正文）+ `ref_bindings`（挂在哪）。
**没有文件路径，也没有逻辑名**：地址只有 `refs.id`（`ref_<16hex>`）与 `refs.locator`
（外部文件 / URL 的实际位置）；读取一律按 refId：

```bash
nx-kv docs list --json
nx-kv docs get --ref <refId> --json       # 取正文（只认 refId）
nx-kv docs bindings --host <repoKey> --json   # 这个仓库挂了哪些文档
nx-kv docs bindings --group <组> --json   # 这个组挂了哪些文档
nx-kv docs ref add --desc "一句话描述" --owner repo --repo <key>   # 新建直接 ref
nx-kv docs ref unbind --ref <refId>       # 解绑（不删文档）
```

提示词模板只会**自动内嵌仓库主篇**；其余文档给 `refId` + `desc`，由 agent 自己
`nx-kv docs get --ref <refId>` 按需取。`ref.desc` 是快速定位标签，`ref.title` 是正文首行标题。

## 时间目标（timegoal）

把「AI 持续运行 N 小时」这类长任务**固化到工具里**，而不是散落在外部脚本：

```bash
# 目录级：3 小时 + 完整提示词（提示词原文固化）
nx-kv timegoal set --cwd "$PWD" --duration 3h --prompt "<完整全局提示词>" --json

# 每轮调一次：算出还剩多少时间，并原文回显提示词
nx-kv timegoal check --cwd "$PWD" --summary "<当前现状>" --json

# 任务级：领取即计时，未到点 done 会被 blocked
nx-kv localtask add "长任务" --duration 2h --json
nx-kv timegoal check --task task:<topicKey>:<taskId> --summary "<本轮现状>" --json
```

到点（`reached:true`）后再 `done`；未到点被拒绝时按 hint 派 sub agent 重提需求，不要硬标完成。
目录级目标存 `settings.tg.cwd.<topicKey>`，任务级存 `goals` / `goal_checks` 表；两者可同时跑。

## 定位与排错

- 主题内任务用 `--id <n>`；跨主题引用写 `"<topicKey>:<id>"`。
- 不带 `--cwd` / `--key` 时按进程当前目录定位；先 `localtask list` 确认主题。
- `localtask get --timeout N` 的 `timeout` 是业务结果（exit 0），不是错误；不要当失败重试。
- 带时间目标的任务未到点 `done` 返回 `{status:"blocked"}`（exit 0），按 hint 处理。
- 详细命令、返回结构、避坑见 [assets/nx-kv/references/localtask-commands.md](assets/nx-kv/references/localtask-commands.md)。

## 架构：action 三端同源

```
┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  Web 面板     │   │   agent CLI  │   │  HTTP API    │
└───────┬──────┘   └───────┬──────┘   └───────┬──────┘
        └──────────────────┼──────────────────┘
                           ▼
        ┌──────────────────────────────────────────┐
        │  action 声明（每个功能域的 actions/）      │
        │  { cli: [...], http: [...], run, render } │
        └──────────────────┬───────────────────────┘
                           ▼
        ┌──────────────────────────────────────────┐
        │  service 层（唯一业务真相源）              │
        └──────────────────┬───────────────────────┘
                           ▼
        ┌──────────────────────────────────────────┐
        │  core：SQLite / 本机附件 / 配置 / 错误     │
        └──────────────────────────────────────────┘
```

**一条 action 同时声明 CLI 命令路径与 HTTP 路由**，二者写在同一处，
所以「Web 上能做的，CLI 都能做」是结构保证而非口头约定。

```
src/core/          零业务语义：db（SQLite） / localatt / filekind / config / errors / paths
src/shared/        同构纯函数：附件语法 / 双链 / frontmatter / 提示词区块——Node 与浏览器加载同一份，零依赖
src/modules/       功能域：system / setting / bundled / db / docs / file / localtask / repos / tasktool / templates
src/runtime/       装配层：registry / spec / cli / api / server
src/web/frontend/  React 壳（视图全在这里，后端不知道它们的路径）
assets/nx-kv/      内置 skill：本机任务 / 文档 / 仓库总手册
assets/kv-get/     内置 skill：领取本目录本地任务
assets/kv-submit/  内置 skill：需求提炼与委托提交
assets/kv-repo/    内置 skill：仓库 / 项目组 / 参考仓库管理
```

分层由 `eslint.config.js` 的 `no-restricted-imports` 与 `tests/unit/layering.test.mjs` 双重强制：

```
core ← 谁都不依赖        shared ← 零依赖（不许 node: / 第三方包）
modules ← core + shared   runtime ← 装配全部          web ← 只有 shared
```

**前端够不着 modules / runtime / core**——它消费后端的唯一方式就是 HTTP `/api`。
`tests/unit/registry.test.mjs` 断言模块目录 ↔ 后端注册表 ↔ 前端视图注册表三方对齐，
并检查面板里出现的每个 `/api` 路径都真实存在。

## 给 agent 用

```bash
nx-kv skill install               # 装到 ~/.claude/skills/nx-kv（本机任务总手册）
nx-kv skill install kv-get        # 领取侧：主动领取排给本目录的任务
nx-kv skill install kv-submit     # 提交侧：总结上下文、提炼需求，委托别的 agent
nx-kv skill install kv-repo       # 仓库 / 项目组 / 参考仓库管理
nx-kv skill list                  # 列出可装 skill、默认安装项与可装 group
nx-kv skill groups                # 列出 group → 包含哪些 skill
nx-kv skill install --group=<key> # 一键装整组（与 <name> 二选一）
nx-kv skill get [name] [ref]      # 输出 skill 全文，外部 agent 一键拿上下文
```

装好后 agent 就能按 skill 里的 SOP 领任务、读 instruction、完成后回填结果；
或在一个对话里靠 `localtask get --timeout N` 阻塞等待、连续接收用户任务，
把需求提炼成任务 `add` 到别的目录委托其它 agent。

## License

MIT

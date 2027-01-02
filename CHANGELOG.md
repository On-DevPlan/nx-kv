# Changelog

本文件对外可见的变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased] - 2027-01-02 timecheck 路由（hook 总线 / rt / router 插件）

### Added

- **提示词运行时变量 `rt`**：模板变量域新增 seed 段 `rt`（与 `params` 一样按动态段放行，
  `{{#each rt.routes}}` 的目标也放行）；三个 timecheck 段的 schema 声明
  `rt.plugin / rt.prompt / rt.route.* / rt.data`，设置页「可用变量」自动出现。
  没有插件 / 插件失败时 `rt = {}`，`{{#if rt.prompt}}` 走静态分支——**老模板零迁移**。
- **prompt-plug-hook（hook 总线）**：`src/core/hook-bus.ts` 提供字符串键总线
  （按 order 调 provider、第一个非空结果生效、单 provider 5s 超时、失败跳过）；
  插件侧 provider 在 `src/modules/plugin/prompt-hook.ts`，claim / check / done 三处
  渲染前调用（claim 预览零副作用不调）。ctx 带齐任务 / 目标 / check 历史 /
  宿主采集的 git 证据，以及进程内只读句柄 `host.file / host.tree / host.gitSummary`
  （CLI 也能用，不依赖 serve）；`hostBaseUrl` 仅在 serve 在跑时提供。
- **`packages/plugin-router`（时间目标路由插件）**：repo 级路由节点 CRUD
  （key / label / directive / prompt / forbid / kind / enabled，每仓库最多 50 个）；
  库里没有节点时用内存出厂默认（读路径不写库），本仓库有行但全禁用 = 显式关闭不回落。
  策略三选一：`rule`（连续自测 → 外部节点；过 30% 无提交 → 独立评审；其余轮转）、
  `jev`（jevmodel.org `POST /v1/systemone` choice，取 probabilities 最大）、
  `openai`（兼容 `/chat/completions`，只回节点 key）。Base URL / model / API Key /
  超时在插件设置页配，决策流水存插件自有表，任务页 dock 可看。
- 单测：`hook-bus`（注册/顺序/超时/失败）、`prompt-rt`（`rt` 放行与静态兜底）、
  `router-nodes`（节点 CRUD / 生效规则 / 确定性路由）。

### Changed

- `timecheck-oncheck` 出厂正文末尾新增「本轮路由」块（只有 `rt.prompt` 有值才出）。
- seed 键保护名单加入 `rt`（`--param rt=...` 不能覆盖运行时变量）。
- 模块依赖边基线：`claim→goals` 3→4、`localtask→goals` 8→9（都收敛在
  `goals/prompt-hook.ts` 单文件出口）。
- **多词 help 主题**：`help` 的 `topic` 改为尾部收参（rest），`nx-kv help localtask get`、
  `nx-kv localtask help get` 与 `nx-kv localtask get --help` 现在是**同一份**单条详情；
  只写组名（`help localtask` / `localtask help`）仍给该组骨架表。
  解析顺序：完整命令路径（含别名）→ 模块 id → 命令组首段 → action id，未知多词主题
  仍报「未知帮助主题」。

  收位置参数的命令里 `help` 仍是参数值（`nx-kv docs get help` 查的是名为 help 的文档，
  不是求助）：只有当 `help` 之前的 token 解析不出「收位置参数的命令」时才当求助词。

### Changed（#315）

- **三段 timecheck 提示词重构为「只讲事实、判断归插件」**：
  - `timecheck-oncheck` 只留进度行、上一轮自报、固定 check 命令与 `rt` 路由块；
    删掉 1/6、过半、时间尚足等阶段提示，删掉静态「可用角度」菜单（review/空转/口径全部改由
    router 插件的节点与 prompt-plug-hook 决定）。rt 缺席时不再给兜底菜单。
  - `timecheck-onget` 只留启动契约（计时 / 固定 check、done 命令 / 附加要求）。
  - `timecheck-ondone` 只留门禁事实与命令，并支持 done 阶段的 `rt` 路由块。
  - prompt golden 基线随之重生成。
- **router 插件决策日志升级（storage v3）**：每条决策存完整输入上下文
  （task / goal / check 历史 / evidence / params / 候选节点 / 策略 / 耗时 / 模型失败原因），
  下一轮 check 时把「上一轮之后实际发生了什么」（证据是否推进 + 本轮 summary）回写到上一行
  `outcome_json`；新增 `decisionsRecent` RPC（跨任务最近 N 条 + 统计，可按仓库过滤）。
  决策策略 rule 的判定顺序在设置页提示与代码注释里写明：到点→收口；连续两轮自测→外部节点；
  过 30% 无新提交→独立评审；其余按 check 次数轮转（先剔除上一轮，非固定顺序）。
- **router 插件 UI**：设置页新增「决策日志」区块（统计徽章 + 列表 + 展开看完整上下文与结果回写）；
  dock 决策条目也支持展开上下文、显示耗时 / 模型失败 / 推进徽章。
- **done 阶段也走 prompt-plug-hook**：router 插件对 `phase=done` 同样产出 rt，供 ondone 模板渲染。
- 单测：`router-nodes` 增加 storage v3 上下文/回写/最近日志/统计与 v2→v3 迁移用例；
  `taskgoal` 断言更新为新 check 段文案。

### Fixed（#316）

- **router 插件设置页无法上下滚动**：插件页宿主 `.plugin-page-host` 固定 `height:100% + overflow:hidden`，
  约定插件页根元素自带 `flex:1; min-height:0; overflow:auto`；router 设置页根缺这几条被裁掉。
  新增 `.pr-settings` 给根元素自己滚（dock 里的 `.pr-root` 仍由 `.mdw-dock-body` 滚）。

### Build（#318）

- **`INEFFECTIVE_DYNAMIC_IMPORT`（doc 页假懒加载）**：`use-intro` / `refs` / `repos` 三处
  只为 `useWikiNav` 静态 import 了整个 `page/doc/index`，把 `panels.tsx` 的 `lazy()`
  拖成无效动态导入。改为直接 import `page/doc/use-wiki-nav.js`，doc 页真正独立分包
  （`doc-*.js` 28.6kB，主 chunk 213.8 → 136.1kB）。
- **chunk > 500kB 告警**：唯一超限块是 `crepe-editor`（@milkdown/crepe 整包，1073kB /
  gzip 341kB），只在打开文档编辑器时懒加载；试过 `codeSplitting` 按 vendor 分组反而把
  更多模块并进来（1.48MB），故 `chunkSizeWarningLimit` 调到 1200，其余块超 500kB 照常告警。
- **`PLUGIN_TIMINGS` 提示**：rolldown 的构建性能诊断（只说 hook 占比高、无可行动项），
  在 `build.rolldownOptions.checks` 里关掉 `pluginTimings`。
- 浏览器回归：doc / refs / repos 页正常加载，零 console 错误（`.tool/present/318/`）。

### Changed（#319）

- **路由节点改成逐行启用开关**：去掉「铺开默认节点」按钮（它只是把内存里的 7 个出厂默认写进库，
  名字不表意）。现在点某行开关 = 默认先落库 + 翻转该行 `enabled`；停用行降权且不参与本轮决策。
  某仓库有行但全停用仍等于「显式关闭路由」；行全删光回落到内存默认。
- **新增/编辑节点的表单紧贴按钮组**（原来落在整张表下面，按钮到编辑框隔 80px）；
  启用开关移进编辑器标题行（原来占网格第四列，把三列压成窄缝），性质说明改成独立整行；
  顺带修 `.pr-meta-line` 的 `word-break: break-all` 把 `consolidate` 劈成 `consolid/ate`。
- **修编辑出厂默认节点报「key 已存在」**：行 id=0 时保存会先落库再用同 key 走新增。现在先落库
  并按 key 认回行 id；编辑已有行时 key 输入框锁定（只有新增可填）。
- **文案**：规则策略下不再显示地址 / model / key / 超时（会让人以为规则也要配连接）；节点提示把
  代码术语 `kind` 改成「性质」并写明「全部停用 = 关闭路由」；决策日志的仓库 key 加「仓库」标签，
  节点来源显示中文（本仓库节点 / 全局节点 / 出厂默认（未落库））。
- 停用行整行降权时保留开关与行尾操作的全亮（否则看不出还能点回来）。
- 证据：`.tool/present/319/router-rule-demo.log` —— 隔离环境跑 6 轮 check，五条规则分支
  全部命中（⑤轮转 / ③换外部 / ②连续自测 / ④无提交→独立评审 / ①到点→收口），
  每轮带完整 `promptRendered`、route/reason、`rt.prompt`、`context_json`、`outcome_json`。

### Fixed（#320）

- **CI 上 `hook-bus` 三个用例连环失败**（`超时 → 跳过该 provider 走兜底` 及其后两条）：
  `withTimeout` 的超时计时器调了 `timer.unref()`。provider 返回 pending promise 时不占句柄，
  Linux 上进程会先于超时退出，node:test 判「Promise resolution is still pending but the event loop
  has already resolved」并取消后续子测试。超时是兜底语义，计时器必须自己撑住事件循环——
  去掉 `unref()` 并加 `settled` 守卫防重复结算。

### Changed（#322）

- **router 输入上下文精简**：`context_json` 只留三样——原始任务 / 之前的反馈历史 /
  这一轮的反馈；去掉 goal 数值、evidence HEAD/提交数/变更文件、params、候选节点等结构化字段
  （对没有上下文的模型没意义）。`instructionsOf`（Jev / OpenAI 的 state）同步改成这三段。
- **决策日志补「输出上下文（完整提示词）」**：设置页决策日志与 dock 决策条目展开后显示
  router 动态拼出的整段 `rt.prompt`（以前只存了但界面没展示）。

### Changed（#323）

- **底部信息面板能拉到整页 + 顶部刚性吸附**：高度上限从「宿主 62%」放开到
  「宿主高 − 状态栏 − 面板前的固定头（面包屑 / 工具栏）−1px」，满高时编辑区被压到 1px、
  状态栏仍完整可见；距满高 56px 以内直接锁满高（与左侧目录越线切轨同一手感），
  已吸附后要再拖出 80px 才回落（死区防闪）。判定抽成 `page/dir/dock-drag.ts` 纯函数，
  新增 `tests/unit/dock-drag.test.mjs` 7 条；窗口变小自动夹回存量高度。

### Changed（#324）

- **timegoal check 的返回带完整任务本体**：`timecheck-oncheck` 段模板在进度行后加
  「〔任务本体〕+ `{{task.text}}`」，check 返回的本轮提示词自带整段任务原文；
  CLI 人读渲染去掉 2000 字截断，块外「任务 #N 实时原文」只在提示词不含正文时兜底。
  `coversBody` 改为按渲染结果判定（不再静态扫模板），避免无时间目标的普通任务
  get 交付正文被指令块吞掉。golden 基线 4 份更新；新增 4 条单测。

### Changed（#325）

- **router 设置页小字收进 ⓘ 悬浮**：新增 `InfoDot`（CSS tooltip，hover / focus 显示），
  标题说明、策略 / 字段解释、节点描述、出厂默认提示全部移入悬浮；API Key 状态改小徽章；
  决策日志说明同样收进 ⓘ。
- **新增「测试连通」**：`probeModel` 按当前表单值发一次最小请求（jev `systemone` /
  openai `chat/completions`，只读、不写决策流水、不回显 key），设置页显示
  `模型连通 ✓ Nms` 或错误原因；改动配置自动清掉旧结论。

### Fixed（#325）

- **Jev 测试连通跑不通**：systemOne 的 choice 题至少要 2 个 criteria 选项（只给 1 个会 422），
  探测改为 `{ok, err}` 两选项；探测超时不再复用路由超时（至少 15s、上限 20s）。
- **超时对齐 nx-sk 的 Jev 默认**：默认 8000ms、上限 15000ms（原 3000/4000 对真机
  jev-latest 1.4~6.9s 太短），`prompt-plug-hook` 总线预算放到 20s 免得模型算完被总线丢掉；
  探测结果若超过当前超时会提示「实际路由会被掐断」。

## [0.82.0] - 2026-12-26 插件中心收敛 + 文档/评论编辑器补齐 + 侧栏打磨

### Changed

- **命令组 / 模块不带子命令**（`nx-kv localtask`）：不再报「未知命令」，直接给出该组
  `--help` 并点明「缺少子命令: localtask」（`<参数>` 必填 / `[参数]` 可选 / `[选项]` 可选开关）；
  退出码仍为 1，`--json` 返回 `INVALID_INPUT` + `details.subcommands`。
- **缺必填参数**（`nx-kv localtask done`）：错误从 zod 泛化文案改为
  `缺少必填参数: --id --summary`（仍以「用法:」开头），并把该命令的 `--help`（必填/可选表）
  补打到 stderr；`--json` 的 `details.missing` 列出缺失项。
- 真未知命令保持「未知命令」；`printCommandHelp` 可注入输出通道（错误路径走 stderr）。
- 测试：`tests/unit/help.test.mjs` 新增 5 条。

## [0.82.0] - 2026-12-26 插件中心收敛 + 文档/评论编辑器补齐 + 侧栏打磨

### Added

- **外部插件按更新通道收敛**：插件按 npm / git / 来源不明三类管理，设置页标注内置 / 外部、登记
  npm 来源、可点更新与卸载；来源不明插件可在面板绑定到声明的 git 仓库；git 取仓失败给诊断，
  复用目录与非插件克隆不再误装。
- **插件逐项显示控制**：插件中心按 hook 点位逐项显示 / 隐藏，skill-ref 支持逐技能显示控制，
  显示控制列表支持收起 / 展开；技能显示控制只管 hub 目录，并补筛选与全部开启 / 关闭。
- **任务模板接入任务 dock**：多模板绑定 + 仓库 / 全局作用域编辑；目录要求路径不存在时可直接
  创建目录 / 文件。
- **文档 / 评论编辑器补齐**：评论锚定位改走编辑器装饰，引用原文在主区旁列面板打开；工具区
  「评论」不再强制划段落，无选区默认评整篇；评论 / 反馈编辑页 dock 补齐到与正文编辑器一致，
  与正文逐项对齐；支持拖文件即附件；编辑器支持 GitHub 风格提示框（`> [!NOTE]` 等五类）。
- **任务链改整棵谱系树**：旁支任务的兄弟分支也画出来；pending 输出带出正在跑的任务（防
  「领了忘 done」）并加 `text` 字段供外部消费方逐字复用命令输出。
- **侧栏与设置打磨**：内置「近期活跃」ns 与命名空间可视开关；运行中视图并入正在跑的任务、
  徽标自解释；仓库行快速成组、看板行快速添加成员；置顶可取消并还原原位；搜索框加清空按钮；
  仓库管理「移出本组」收进「更多」菜单；侧栏设置齿轮移到底栏「更多」行；快捷键可绑定、
  Ctrl+滚轮缩放改为开关、Ctrl+, 打开设置。

### Fixed

- 队首提示词改回 `get` 且不带 `--json`（回退统一 `show` 的尝试）：提示词要的是「领取并开始做」，
  `show` 只读不领，agent 拿到后不会动手。
- 反馈派生的新任务不再继承父任务的时间目标——子任务和父任务抢同一个 deadline 没有意义。
- ns 切换按钮最小宽取当前内容宽，侧栏更宽时按 1/2 实时撑开；文档目录轨钉死右侧垂直居中；
  目录轨按钮去 box-shadow；侧栏拖拽删去提示气泡；搜索输入框聚焦不再出现描边。
- 置顶、归入 / 移入等行菜单项按视图语境收敛：无意义入口去掉，不误导操作。

## [0.81.0] - 2026-12-12 插件工具区动作槽位 + localtask pending

### Added

- **插件工具区动作槽位（第三生命周期点 `toolbar`）**：插件可声明一个动作
  （`id` / `label` / `description` / `icon` / `scopes` / `rpc`），宿主把它并进工具区模块表，
  与宿主按钮一样参与「自定义工具栏…」编排——可拖上栏、可排序、可收进「更多」。
  两处渲染点：主题页（dir / group）与任务编辑页；点击调 `POST /api/plugins/rpc` 并 toast 结果。
  服务端 action `plugin.toolbar`（`GET /api/plugins/toolbar`，CLI `nx-kv plugin toolbar`）：
  只聚合已启用插件，声明非法或插件报错只跳过该条目并记 warning，不让整次请求失败。
  SDK 新增 `PluginToolbarAction` 与 `NxkvPlugin.toolbar?(ctx)`。
- **`localtask pending` 命令**（`--cwd` / `--limit` / `--json`）：一条 SQL join tasks 与 topics
  查 pending 行（排除软删除、迁出墓碑、归档残留），直接给出主题名、主题 key、cwd、任务编号、
  标题、轮次、是否可领、创建时间；ready 复用现有 `isReadyToClaim`，与 `list` / `tasks` 同一口径。
  进程内查询 0.5–0.8 ms（`listTasks` 为 34.5–76.9 ms），输出 1 KB 对 1.9 MB。

### Fixed

- 侧栏头部改成横排图标栏：设置从底部控制行上移，与收起 / 隐藏同尺寸同基线；搜索行的
  「＋ / ⋯」同一尺寸语言；底部只留左下角「更多」栏目。
- icon 轨宽度由 `RAIL_PX` 钉死（min/max 同值）：只靠 weight 时兄弟 tabset 权重一小，轨道会被
  撑到上百 px；展开 / 拖宽时删掉 maxWidth，不留轨道的钳制。读盘归一按态比对库默认，读盘幂等。
- ns 切换器常态不填底不带阴影，hover 只描细边，点开列表才浮起阴影——阴影只属于「展开」这
  一个状态。
- 持续 get 的阻塞窗口默认值 10 分钟改为 0（不阻塞）：老数据或只开开关不填分钟的场景不再
  意外阻塞 10 分钟。
- 块手柄在鼠标移出编辑区后自动隐藏。

## [0.80.0] - 2026-12-10 @ 引用升级：任务/文档/附件三段搜索 + 正文内链跳转

### Added

- **`localtask search` 命令**（`--cwd` / `--key` `--q` `--status` `--sort` `--limit`，
  HTTP `GET /api/localtasks/search`）：单主题内按关键字搜任务。原来只能 `list` 拉整个主题、
  再在前端筛，主题一大就把全部正文搬进浏览器；现在过滤下沉到 SQL（`repo_topic_id` 索引 +
  LIKE 分词 AND + 最新排序 + LIMIT），只回 seq / rowId / 标题 / 状态这类轻量行，
  不算 ready 图、不构造完整 task view，数字 token 同时命中编号前缀。
- **@ 引用面板扩成任务 / 文档 / 附件三段**：任务走 `localtask.search`（180ms 防抖 + 请求序号防竞态，
  只取最新 6 条，带状态徽标），文档按 `docs.bindings` 的仓库 / 组视图取，存量 task/ref 附件补进
  对应分组并标「已引用」；命中关键字高亮，空查询也给候选。选中即插入标准 markdown，
  保存时与图片走同一条 inline 关系同步路径。
- **正文 `nxkv://task/<id>` / `nxkv://ref/<refId>` 可点击跳转**：此前会被浏览器当作未知协议。
  编辑器在捕获阶段接管点击交给页面——文档页开文档，任务页按全局 rowId 在快照里反查所在队列
  再开任务页（跨队列引用也能落地）。
- 任务对象透出全局 `rowId`（`tasks.id`）：主题内 `seq` 会随搬队列变化，内链与附件关系必须按
  全局 id 定位，否则链接迟早指错人。

### Changed

- 文档页附件区允许关联任务（`allow.task`），并给附件区加 `refreshToken`：正文保存会按 @ 引用
  重算 inline 关系，附件区跟着刷新，避免用户以为没存上。
- 任务页在组锚定时 @ 候选按组域取（与文档同范围），目录页才收窄到本队列。

### 验证

- `pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test:smoke`、`pnpm test:unit` 全绿
  （单测 1404 条、smoke 91 条）；新增 search / mention-scope / picker-model 单测钉住排序、
  编号命中与范围筛选。
- 面板实测（隔离 `NX_KV_HOME` + 临时端口 7991 + Playwright）：任务页输入 `@` 出任务候选、
  Enter 插入 `nxkv://task/2`、点击内链跳到 `?task=2`。

## [0.79.1] - 2026-12-09 任务模板管理页重做 + 补回 plugin-perf 的锁文件

### Added

- **任务模板列表支持拖拽排序**：改排序从「一行行点上移/下移」变成拖——左侧 grip 手柄起拖，
  拖动中目标行上/下缘画落点线，松手即 `reorder` 落库；内置「ref 生成」固定第一、不参与拖拽
  （它会跟着容器走，允许拖走等于允许把内置模板删到看不见）。用原生 HTML5 DnD 而不是引 DnD 库：
  一屏几十行、只有纵向一条轴，指针事件 + `dragover` 的落点判前后足够，不值得为此多背一个依赖。

### Changed

- **模板行重排成三栏**（名称/摘要 | 元信息 | 操作，限宽 900px）：摘要里过滤掉 markdown 分隔线
  和与标题同名的行——模板正文第一行常常就是 `# 标题`，直接显示等于把标题写两遍；内置行加锁图标、
  accent 徽标与左缘线，扫一眼能分清「出厂」和「自己写的」。
- **操作从文字按钮换成 16px 图标**（编辑/删除），删除二次确认收成「删除？ + 删除 + 取消」一条，
  支持 Esc 与点行外取消：原来两个文字按钮挤在行尾，行宽一缩就换行。
- 空状态改成带「新建模板」按钮的虚线卡片，头部说明拆两行。

### Removed

- **「插件默认」这套逻辑整体移除**：模板行的 `default` 字段、`setDefault` RPC、默认项读写、
  v18 存量数据里的 legacy 默认写入全部删掉；`removeTemplate` 的返回也从 `{defaultId}` 改成
  `{removed}`。原因：新建页用哪个模板本来就该由使用者的主题决定（`配置新建页行为…`），
  插件再记一份「默认」等于同一个决定存两处，谁后写谁赢，删除模板时还得替用户猜回落目标。
  宿主侧文案「跟随插件默认」相应改成「不指定（空白任务页）」。

### Fixed

- **`pnpm-lock.yaml` 补回 `packages/plugin-perf`**：上游 `5021d641` 把性能面板拆成
  `@nx-kv/plugin-perf`（含 `react` / `react-dom` / `@nx-kv/plugin-sdk` 三条依赖），但锁文件没跟着更新。
  CI / contract-guard / npm-publish 三条流水线都用 `pnpm install --frozen-lockfile`，
  于是从那次提交起全部在安装阶段 18s 秒红（`ERR_PNPM_OUTDATED_LOCKFILE`）——**0.79.0 之后 main 上
  没有一次绿色构建**。本次 `pnpm install --no-frozen-lockfile` 重生成锁文件一并带上，否则这版也发不出去。

### 验证

- 门禁：`pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test:smoke`（91/91）、
  `pnpm test:unit`（1390/1390）全绿；`pnpm gen:dart --check` 无差异。
- `test:wizard` 在本机 Windows 上跑不了（不是本次改动引入）：clack 在无 unicode 支持的终端走 ASCII
  符号兜底，`scripts/wizard-smoke.mjs` 是按 unicode 的 `◆` 认屏的，于是永远等不到按键（exit 13）。
  CI 是 ubuntu，走 unicode 分支，这条在 CI 上照常通过——修它属于另一个任务。
- 行为：`tests/unit/plugin-task-template.test.mjs` 覆盖删除只回 id（不再回落内置）、v18 存量模板
  导入后不再暴露 `default` 标记；契约 `src/web/frontend/api/client.generated.ts` 与
  `packages/plugin-task-template` 的 RPC 声明一致。

## [0.79.0] - 2026-12-08 侧栏编辑态拖拽排序 + 空行往返统一 + 存量评论补锚

### Added

- **侧栏编辑态可拖拽：选项卡排序、目录树排序、sfoot 可拖进「更多」**（#330）：侧栏编辑态下
  选项卡条目可拖拽排序（落点按左右半边判前/后，指示线画在药丸左/右缘）；sfoot 条目可直接
  拖进底部「…」收进更多，「…」在编辑态即使为空也显示（它是落点），常态仍是有条目才显示；
  常态右键 sfoot 条目同时给「上移至选项卡」和「移入更多」——藏一个入口不该先切编辑态。
  同时修掉目录树拖拽首次落位不对（prefs.order 常为空时旧逻辑只会把被拖项顶到最前，
  applyDrop 改以当前可见行的渲染序为底）与编辑态提示条在窄侧栏折行的问题（改写死两行；
  没有选项卡时不提它，避免指向一个看不见的落点）。
- **覆盖率测试车道**（#333）：Vitest（src 同目录 `*.test.ts(x)` + `__tests__/` + tests/integration）
  与 coverage v8（src/shared + components）入 `pnpm test` / `pnpm test:coverage`；RTL 上车，
  `tsconfig.test.json` 独立编译；Playwright e2e 保持 opt-in（`pnpm test:e2e`，CI 不装浏览器所以
  不进 `pnpm test`）；相关门禁随车道适配。

### Fixed

- **存量划选评论自动补锚：旧评论的原文标注不再永远缺席**：评论锚（P3）上线前创建的
  评论只有正文引用块（`> 锚定：…`），没有 `ext.ext_anchor`，前端反向标注（原文虚线）
  对它们永远不生效。现在 serve 启动时自动回填一次：从评论正文引用块提取候选引文 →
  `resolveAnchor` 引文兜底定位父正文块 → 命中才写锚（漂移 / 无引文 / 父正文空一律跳过，
  宁可少标不标错）；父任务缺块索引（v26 建表无回填的存量正文）时先发号补建索引再解析。
  同时 `localtask blocks` 读端点对缺索引的存量正文**惰性补建**，消除「索引缺失 →
  新评论造锚时安静退化成 quote-only」的口子。回填幂等：已有锚的评论跳过，回填完空转。
- **md 编辑器空行往返统一：`<br />` 占位行不再入侵**（#331、#338）：聊天窗口 / 网页复制
  出来的纯文本常把空行带成 `<br />` 行，remark 解析成 html 原子节点后序列化原样吐回，
  空行从此永久是 `<br />`，交付给 agent 的提示词随之带上。先在粘贴（`transformPasted`
  换回真空段）与读入（`collapseBrLines`）两路收口；随后发现读入侧清洗与 emit 侧不洗
  形成两侧不同形，外部变更误判触发整树回灌（新敲空段被吞、光标弹回），遂**回退读入侧
  单侧清洗**、彻底移除 `collapseBrLines`（milkdown 7.23 起空段落序列化为 `<br />` 占位行、
  解析时由 remark-preserve-empty-line 折回空段，本就是原生稳定往返，两侧同走 stripTitle
  比对即可）；粘贴路径 `stripPastedBr` 保留（独立问题）。顺带把选区底色从 crepe reset 的
  灰盖回淡绿（accent 18%）。

### 验证

- 面板改动用真实 Chrome + CDP 在隔离实例（`NX_KV_HOME` 指向 `temp/`，端口 7879）实测，
  未碰用户真实队列：#330 侧栏拖拽编辑态 8 项断言（tab 排序落位、sfoot 进「更多」、
  右键双入口、树首拖落位、重载后持久）全过；#338 编辑器 6 场景（列表/文字多换行往返、
  选区底色）全过、零 pageerror。
- 门禁：`pnpm test` 全链 exit 0——`pnpm lint` 0 error、`pnpm typecheck` 通过、`pnpm build`
  通过、`pnpm test:smoke` 91/91、`pnpm test:unit` 1388/1388、`pnpm test:vitest` 79/79（11 文件）。

## [0.78.4] - 2026-12-07 侧栏拖拽闪屏修复 + 模板编辑器质检修复

### Fixed

- **侧栏宽度拖拽闪屏（拖拽过程中侧栏宽度持续抖动）**：三个叠在一起的根因，全部用真实 Chrome +
  Playwright 在隔离实例（`NX_KV_HOME` 指向 `temp/`，端口 7879）实测定位：
  1. **绝对阈值 vs 实际渲染宽**：侧栏展开态的渲染宽由 FlexLayout 按 weight 比例分，窄窗口下只有
     150px 上下（838px 视口实测 159px）——本就低于拖拽手感的刚性下限 200px。旧判定拿绝对像素阈值
     （200 / 166 / 24）去比「起拖宽 + 指针位移」，于是「右移 4px」算出的目标宽 163 < 166，被判成
     「越线收起」→ 侧栏塌成 icon 轨 → 下一帧又弹回 = 肉眼看到的闪。
  2. **px ↔ weight 不是线性**：FlexLayout 按 flex-grow 比例分行内空间（侧栏宽 = `A*w/(w+S)`），
     旧的线性换算 `next = w*目标px/当前px` 从 icon 轨（29.6px）跳回展开态时误差极大，宽度要爬好几帧
     （实测 `29.6 → 166 → 196 → 207 → …`），每帧一次全工作区重排；而且旧算法读 DOM 实测宽做分母，
     DOM 比模型慢一帧 → 每帧都判成「还差一截」→ 逐帧加码 = 宽度越走越快。
  3. **换态把整棵目录树卸载重建**：展开态与 icon 轨是两棵不同的 React 子树，切一次就重建一次
     （真实实例 67 行树实测 91ms 主线程长任务），且 Sidebar 内部「哪些仓库展开了」的 state 随之
     丢失 → 拖回来时整棵树从任务行塌回仓库行，内容整体变形。

  修法：手感判定抽到 `components/sidebar/width-drag.ts`（纯函数，可单测）——**下限按起拖时的实际宽度
  缩放**（窄窗口下下限即它自己的实际宽，右移永远只增不减）、**模式切换带迟滞**（展开→收起看下限-34，
  收起→展开要回到下限）、**px ↔ weight 改用精确反解** `w = 目标px*S/(A-目标px)`（A 与 S 起拖时取定
  快照，不再每帧重算），收敛判定改用模型空间的预测宽而不是 DOM 实测宽；渲染层改成**展开态与 icon 轨
  共用同一棵树的 DOM**，换态只切 `hidden` 可见性，不再卸载重建。宽窗口手感不变（下限仍是 200）。

  实测（838×627 与 1600×950 两个视口）：宽度序列全程单调跟手，**逆指针方向的回退 0 次**；回程从
  icon 轨拖回展开**一步命中**（`29.6 → 201.3`，旧实现要爬 4 帧以上）；模式切换次数与用户手势一一对应
  （边界横跳 20 次只切 1 次）；目录树全程不卸载、行数 70 → 70 不丢；往返全程无 >50ms 长任务。
- **提示词模板编辑器：草稿、名字与「出厂内置」正文三处对不上**：卸载自动落盘只传 `text`，后端会把
  模板名重置成「未命名模板」；注册表刷新（保存/改名/删除/重载）会把当前模板未保存的输入覆盖回旧值；
  「出厂内置」取的是启用中的正文而不是真内置模板；切段 flush 因编辑器不重挂而根本没生效。逐条修正
  （落盘带上 name、条目已删则跳过、同步条件改为「切换了模板」或「正文停在上次同步值」、内置正文取
  `templates[0].text`、给编辑器加 `key` 强制重挂），顺带修掉新建重名、重命名状态跨行残留、Ctrl+S 在
  重命名框里保存旧名、option 角色内嵌按钮导致 ARIA 无效。

### 验证

- 面板改动用真实 Chrome + CDP 在隔离实例（`NX_KV_HOME` 指向 `temp/`，端口 7879）实测，未碰用户真实
  队列：838×627 与 1600×950 两个视口 11 条断言全过——窄窗口右拖不误触收起（模式切换 0 次）、宽度不逆
  指针方向回退（0 次）、回程一步命中不爬行、换态后目录树行数 70 → 70 且树节点身份不变、收起阈值横跳
  20 次只切 1 次模式、树与图标轨互斥、全程无 >50ms 长任务、无 pageerror。
- 门禁：`pnpm lint` 0 error、`pnpm typecheck` 通过、`pnpm build` 通过、`pnpm test:smoke` 91/91、
  `pnpm test:unit` 1376/1376。

## [0.78.3] - 2026-12-07 侧栏拽线拖拽卡顿修复

### Changed

- **存储运维命令归入 system 域，CLI 不再出现 `db.*` 命令**：`db status / verify / backup / migrate`
  四条命令更名为 `system status / verify / backup / migrate`，action id 同步改为
  `system.*`，实现并入 system 模块（system 是唯一允许跨模块聚合 service 的域）。CLI 从此不直接
  暴露 db 级别命令；迁移本就由 `openStore()` 首次触库时自动完成，命令仅保留为手动触发入口。
  随迁移清掉了 service 层残留的 `db data` 死代码（`data() / userTables() / columnsOf() /
  renderData()`）。SOP 文档（B04 / B08 / A09 等）中命令引用同步更名。

### Fixed

- **侧栏拽线（宽度 splitter）在部分电脑上拖不动、十分卡顿**：拖拽热路径每个 pointermove
  同步跑全链——强制回流 → `doAction` 触发 FlexLayout 整树重渲染 + 全文档回流 →
  `onAfterAction` 每拍无条件剪枝+落盘（`toJson` 全量序列化），且无节流；快机器单帧跑得完，
  慢机器事件积压、逐帧自校正回环随之震荡（清缓存、换浏览器均无效，属运行时计算而非资产问题）。
  现改为：pointermove 走 rAF 节流（每帧只取最后一次坐标）；拖拽期挂「落盘闸门」，
  `onAfterAction` 见闸跳过剪枝+落盘，松手补一次（拖拽全程仍只在松手时落盘一次，语义不变）；
  weight 收敛阈值（差超 1.5px 才写：写 weight 会触发 FlexLayout 整树重渲染 + 兄弟
  tabset weight 归一化反馈，旧 0.2% 阈值在 1.25 倍 DPI 取整下永远收不了敛，逐帧
  全工作区重渲染——实测主线程零长任务、满帧率仍整块「闪」；1.5px 定位误差肉眼不可见）；
  编辑态行拖拽的 dropHint 同值去重，dragover 高频事件不再整树重渲染。
- **删除任务只保留一个撤回窗（#226）**：编辑页、侧栏任务行、进程页单条/批量删除原先都是
  先 `toast('已删除…')` 再弹 5 秒撤回窗，一次删除同时出现两条「已删除」。抽出
  `notifyDeleted()` 统一分流：撤回窗在场时只弹撤回窗，没有撤回能力时才退回普通 toast；
  新增 `tests/unit/delete-feedback.test.mjs` 钉住「只出一条反馈」。

## [0.78.2] - 2026-12-02 目录要求面板重做 + 插件页自动布局 + 侧栏当前任务标记

### Fixed

- **目录要求面板：取消「管理模式」，编辑 / 删除行内直达（#224）**：原来点「管理条目」才会出现
  编辑 / 删除，启用 / 停用只留在浏览态——想启用一条得先退出管理态，用户反馈「操作逻辑奇怪」。
  现在每条条目自带「启用 / 停用 · 编辑 · 删除」，操作不再藏在模式后面；编辑表单是列表上方的
  一张卡片，标题写明「新增 / 编辑目录要求」并写「正在编辑：<标题>」，正在编辑的那条永远排在
  列表第一位（筛选也藏不掉它）；删除改走行内二次确认，不再用 window.confirm 打断流程；
  新增时焦点直接落在路径输入框，聚焦也不再自动弹出路径建议浮层（原来一开表单就被浮层盖住）。
  视觉上：插件作用域内补了 `.btn.sm` / `.btn.xs`（宿主原本没有这两个尺寸类，此前所有按钮
  都是同一个 28px），行内按钮收小到 22 / 24px；表单与挑树容器改实线（虚线在本面板专指
  「未启用」，容器不该占用这个语义）；「编辑中」徽标改中性深色、不占绿色通道，
  未启用的条目进编辑态不再被画成「已启用」（那是状态谎报）。
  主操作「+ 新增条目」移到**滚动层之外的底部动作栏**：dock 被拖矮时它不会被滚出视野，
  用户想加条目时始终有入口（沿用并行那条线的口径：动作栏必须是滚动容器的 flex 兄弟节点）。
- **插件 hook 点对齐（#225 / #228 / #230）**：左下角插件入口块五个图标的 SVG 墨迹盒高度是
  15 / 15 / 16.1 / 20 / 16（24 网格单位）——数据库那个圆柱比旁边大一圈，一列看上去上下不齐；
  重绘 svghub 的 `database` 与 `star` 到统一光学盒（现在 15 / 15 / 15.01 / 14.9 / 16，
  垂直中心差 0.05）。插件页改为**自动布局**：宿主 `.plugin-page-host` 变成 flex 列 +
  `height:100%` + `overflow:hidden`，给插件一个铺满容器的盒子（宽 = 容器宽、高 = 容器高，
  内容在页内滚），插件页根写 `flex:1 + min-height:0 + overflow:auto` 即自动对齐容器的
  上下左右——不再各自猜视口高度（db 插件原来写 `calc(100vh - 150px)`，容器一分屏 / 一浮窗
  就对不上，上下留出一大片空白）。页头通栏、动作按钮贴容器右缘，正文同样铺满容器宽度
  （此前正文限宽 760px，右侧空出一条）。
- **侧栏标出当前打开的任务（#227 / #229）**：任务列表里看不出中间页正在编辑哪一条，
  点击切换也经常没有反馈。现在当前任务行带一点浅阴影 + 文字提一档 + `aria-current`；
  点击先乐观点亮被点的那条，路由跟上后由路由状态接管，1.5s 内路由没跟上就撤掉
  （点了没反应不能一直亮着骗人）；切换过程中只亮一条，旧的那条不会跟新的一条同时亮。

### Changed

- 外部插件 `nx-kv-db`（数据库管理）同步到宿主页框口径：补宿主式页头、欢迎块顶对齐并铺满
  容器宽度（已随 nx-kv-db 0.1.3 发布）。

### 其他（本版本一并包含，另一条工作线的提交）

- **反馈域重构**：派生边独立成篇并改成 OOP 模型（抽象基类 + 每 kind 一个子类），
  反馈词汇收窄到 `reopen` / `comment`，`fork` 归还提交任务；正文改为「当前轮 + 前轮引用」，
  历史轮次移到交付侧 `rounds` 段并支持一跳展开；删除派生边的历史别名与 `task_links.note`。
- **任务链与右栏**：任务链从弹窗改成右栏标签，删掉页内 ack 轨与进程页链条目；
  右栏页签条按区域定值，不被读盘愈合压掉。
- **Dart 客户端**：生成客户端改用具名参数（契约加字段不再打断消费端编译），
  契约补 `board.list` / `file.upload`，面板包补齐正文图片 / 段落评价 / 动效与队列总览。
- **Dart 发布链路**：版本口径改为 `<纪元>.<世代>.<发布序号>`，日常只推 patch 位；
  发布前先跑 `dart pub get` 确认可求解、固定 Flutter 版本、加 `timeout-minutes`、失败重试一次，
  `tag --push` 真正推上去。

### 验证

- 隔离环境（临时 `NX_KV_HOME` + 临时端口）真实 Chrome + CDP 实测：目录要求面板 24 + 12 条断言、
  插件页对齐 16 条断言、侧栏当前任务 12 条断言，全部通过、零 pageerror；截图与断言记录在
  `.tool/present/<任务号>/`。
- 门禁：eslint 0、typecheck 0、test:unit 1215/1215、test:smoke 91/91；nx-kv-db 自测 27/27。

## [0.78.1] - 2026-12-01 目录要求面板代码补齐 + 发布流水线幂等

### Fixed

- **目录要求面板重排与 dock 浅绿描边（#220/#221）代码补齐**：0.78.0 的变更说明先于
  实现被写入 CHANGELOG（UI 改动当时还是工作树遗留），本次补上代码——空态只留一个主按钮；
  新增/编辑表单移到列表上方、面板整体可滚动；管理模式只保留「编辑 / 删除」，启用/停用
  仅在浏览态出现；计数改为「本主题启用 x 条 · 仓库共 y 条」，删空自动退出管理模式；
  dock 条目行虚线/实线与浅绿描边视觉收敛。
- **发布流水线幂等**：`Publish to npm` 先查 npm 上是否已有该版本——已发布则跳过
  构建 / 测试 / 打 tag / 发布（此前普通 push 会因「tag 已存在」把 workflow 跑红）；
  打 tag 前再查远端同名 tag，已存在则跳过推送。

## [0.78.0] - 2026-12-01 组工作区 / 插件自带图标 / 删除连带与分页 / 槽位契约

### Changed

- **文档与脚本精简**：`docs/` 只保留 SQL 表设计相关——`docs/decisions/`（每张表的
  `@decision` 决策记录 + 各版本 vN 说明，`check-schema-decisions` 依赖）与
  `docs/research/entities.sql`（v1 表结构定稿，历史迁移注释引用）；删除过时的术语 /
  插件架构 / 项目 CLI / 图标目录 / 早期研究稿与截图。
- **脚本清理**：删除一次性过渡工具 `scripts/rewrite-json-status.mjs`（JSON 时代重写
  旧状态词用；现已全部走 SQLite 导入的 `mapLegacyStatus`），两处指向它的注释同步改写。
  `db-inspect` / `export-icons` 由开发 skill 引用，保留。
- 引用同步：README、开发 skill（A12/A13/B09）里的旧文档路径改指代码内的唯一真相
  （svghub catalog、plugin host/SDK、A13 本文件），不再有死链。



### Added

- **删登记 / 删分组：一次确认，连带删队列与任务**（#215）：此前两处删除都被前置检查挡回
  「还有 N 条队列 —— 先解绑/先处理再删」，而解绑入口在另一个页面，等于删不掉。
  现在点删除先弹一张确认卡，把代价写死在里面——「会一并删除它名下的 N 条队列与其中的 M 条任务
  （没有任务时只说队列）」，以及「磁盘文件不受影响 / 组里的仓库仍留在中心清单」；
  确认后走 `repo.remove --force` / `board.remove --force`，队列（topic）真删、任务经 FK 级联清，
  回执把删掉的数量写进 toast。列表接口多带 `queueCount / taskCount`（一次 group by 算全表），
  面板的确认框直接读它，因此「看到几条队列」和「删的时候删几条」永远是同一个数。

- **组 → 导出 VSCode 工作区**（#212）：仓库管理页分支头的「更多 ▾」新增
  「导出 VSCode 工作区…」——把组成员的本地路径写成 `.code-workspace`（多根工作区），
  浏览器直接下载；弹窗里勾选**是否把参考仓库一并导出**（组级绑定 + 成员各自绑定的参考仓库，
  按路径去重）。占位成员（本机没有登记）不进文件，导出后 toast 报跳过数量。
  CLI 对等：`nx-kv board workspace <组> [--include-refs]`（输出即文件全文，可 `> x.code-workspace`）。

### Changed

- **目录要求面板：把「启用」和「管理条目」拆清**（#220）：空态不再同时出现「管理条目」和
  「新增第一条」（只剩一个主按钮）；新增/编辑表单移到列表上方，面板整体可滚动，dock
  默认高度下不再被裁掉；管理模式只保留「编辑 / 删除」，启用 / 停用只在浏览态出现；
  计数改成「本主题启用 x 条 · 仓库共 y 条」，删空后自动退出管理模式。

- **目录要求 dock 视觉收敛**（#221）：只调整任务编辑页下方的「目录要求」面板——条目行
  未启用用虚线、启用用实线，线色取主题浅绿（accent 与白混合），不再用黑白粗线；主操作
  按钮改透明底 + 浅绿描边，表单、输入框、挑树与建议列表内外同色，不再铺实色块。设置页
  与目录批注页保持原样。

- **仓库表 / 参考仓库表分页**（#219）：main 的两张全局表此前一次渲染全部行（19 个开发仓库、
  96 个参考仓库，每行还带文档 chips、绑定 chips 与工具区），行数随登记增长没有上限。
  现在仓库表 12 行/页、参考仓库表 20 行/页，表下共用 `Pager`（只有一页时只报「共 N 个…」）；
  从文档徽标或参考仓库的「仓」chip 跳到某一行时，若目标不在当前页，表格先翻到它所在页，
  再由原有的滚动/高亮定位。派生（分支配方、反向索引、文档计数）仍按全量算，分页只收敛
  DOM 与渲染——这两张表的规模还不需要服务端分页，也不该为一个数字拆掉派生所依赖的全量。

- **文档列表分页 API + 面板分页**（#218）：仓库管理 main 页的「文档」区块此前一次性
  `docs.list` 拉全库（每篇正文都要读回来算标题/摘要）再全量渲染，篇数无上限、内存随库增长。
  现在 `docs.list` 支持 `offset / limit / q`，返回 `docs`（当前页）+ `count/matched`（命中数）+
  `total`（全库数）；不给 `limit` 仍是全量，CLI、双链索引等老调用语义不变。面板每页 50 篇，
  表格下方用共享 `Pager`（只有一页时只报「共 N 篇」），关键词走服务端过滤（200ms 防抖），
  翻页/搜索后回到第一页，删除后也回第一页；页头的文档总数改用 `limit: 1` 只读 `total`。
  注：服务端仍需扫一遍全库来算总数，这次解决的是**传输与渲染无上限**，不是扫描成本。

- **工具栏按「作用域」统一管理**（#216）：自定义工具栏此前按页面各存一份，于是
  ① 参考仓库行是手写的一排按钮（同步/打开/绑定… 全平铺，没有「更多」），开发仓库行才是
  编排工具区（编辑/打开/删除上栏、「对齐 remote」进更多）；② repo 主题页与组主题页的
  栏位/更多菜单各自漂移（组页连「进程」都掉了）。现在 `modules.ts` 引入 `layoutScopeOf`：
  dir 与 group 共用一个 `topic` 作用域、开发仓库行与参考仓库行共用 `repos-row` 作用域，
  作用域内取**并集模块表**（`only` 标记某 kind 专有项，保存时保留、别的页面不渲染）；
  localStorage 收敛成 `nx-kv-tb-topic` / `nx-kv-tb-repos-row`，旧 key 首次读取时迁移
  （topic 以 repo 页那份为准）。同屏多实例（整表几十行各一颗工具区）通过 `nx-kv-tb-changed`
  事件同步，改一处即刻全表生效。参考仓库行改用同一个 `ToolActsBar`：同步/编辑/打开/删除上栏、
  「绑定…」进更多；顺带补上参考仓库的「编辑」（原来是颗点了没反应的按钮）。
  弹窗里的菜单/编排面板 z-index 抬到 160/170（`.pp-back` 是 140），参考仓库面板内也能正常展开。

### Fixed

- **「移出本组」对开发仓库永远失败**（#215）：组分支里点它，前端走的是 `bindRef`
  （参考仓库绑定的入口），服务端按 type 挡回「不是参考仓库（type=dev）——绑定/同步只对 ref 有意义」。
  现在改走 `board.assign` 的 `--remove`（成员边就是 `repo_group_members`），与「从所有组摘除」
  同一条路径；顺带把 `assignBoard` 的入参名对齐契约（`id` 而不是 `key`），
  未绑定区的「移除」也不再撞 `expected string, received undefined`。

- **设置 → 插件：卡片显示插件自己包里的 SVG 图标**（#214）：此前四张卡片左侧都是同一颗通用
  「编排」图标。现在图标**属于插件包**——包根 assets 下的 icon.svg + 清单 nxkv.icon 指向它；
  构建时原样复制进 dist/client，宿主按 `/plugins/<id>/` 的静态路由直发（`/api/plugins` 返回该 URL），
  设置页用 img 直出、加载失败落回通用图标。宿主 svghub 不再参与插件图标；
  内置三插件与外部 db 插件均已自带图标。新增单测：清单声明的 icon 必须是包内 SVG 且文件存在。

## [0.77.0] - 2026-11-30 面包屑树形展开 / 统一任务预览卡 / 备份与 verify 修复

### Added

- **面包屑下拉改成面板内树形展开**（#294/#295）：目录行首「›」在**同一块面板内**原地展开，
  该目录队列的任务缩进列在下面（带引导线），可同时展开多个目录；点箭头 = 展开/收起，
  点行其余部分 = 跳过去。展开态按业务 key（topicKey / hash）记，15s 刷新重建不丢；
  键盘 ↑/↓ 走可见行、←/→ 收起/展开、Esc 关闭。
- **任务悬停预览卡（统一）**（#297）：贴在任务行旁的预览卡——`#id` + 状态胶囊 + 第 N 轮 +
  队列名、标题、正文、时间与图片数；懒开 320ms / 离开 140ms 关，滚列表即关、能挪进卡片。
  卡片在**三种任务表面**共用同一张（面包屑面板、任务列表行、侧栏任务子行），
  侧栏子行不再用浏览器原生 title。

### Changed

- **预览卡可滚动看全文**：正文默认给整篇（不再 8 行钳 / 400 字截），卡内 `overflow-y:auto`
  细滚动条、`max-height: min(70vh, 460px)`；滚卡不关卡、滚到底不带走页面
  （`overscroll-behavior: contain`）。点卡打开任务的语义收窄为「标题行 / 底部打开任务」，
  正文区可选中与滚动不触发跳转。
- **插件包加载并行化**：各插件包 import 改 `Promise.all` 并行；去重与输出顺序仍按登记序
  串行仲裁（第一个占用 id 的胜出，其余报「已被占用」），语义与串行版一致。

### Fixed

- **`db backup` 备份保留按 mtime 取最近 N 份**：旧实现按文件名 sort 切尾，`nxkv-manual-*`
  与 `nxkv-v*` 的字典序与生成时间无关，会把刚写好的那份当最旧删掉（命令成功但备份没了）；
  改为 mtime 降序取 keep，并把本次产物加入幸存集合双保险。
- **`db verify` 放行组队列**：`topics.key = topicKeyOf(cwd, group_key)` 遇组队列
  （key=`group:<组key>`、cwd 为空）会抛错中断整轮；repo_key 校验也误伤组队列绑组行。
  两处放行 `group:` 前缀。

## [0.76.0] - 2026-11-29 插件独立开发宿主 `plugin dev`

### Added

- **`nx-kv plugin dev <插件目录>`**：只加载目标插件、使用隔离的 dev SQLite（默认系统临时目录，
  不写 `~/.nx-kv`），启动一个最小开发宿主：
  - 通用壳注入 React 全局与 `NxkvPluginHost`，加载插件 client/style 并渲染注册的页面；
  - `/api/plugins/rpc` 直连插件 server 的 rpc，`/api/plugins/context` 给最小上下文；
  - `/plugins/<id>/client.js|style.css|assets/*` 从插件 dist 原样发；
  - watch `dist/server` / `dist/client`，变化后 SSE 通知浏览器刷新，server 半侧动态重载；
  - 参数：`--port` / `--host` / `--home` / `--no-build` / `--no-open`。
- **`nx-kv plugin dev <dir> --check`**：只检查 nxkv 清单、server/client/style 产物、server 加载、
  `migrateStorage`、`entries` / `gettask` / `candidates` 声明与 RPC 清单，失败退出码 1，可用于 CI。
- **独立 dev 壳构建**：`src/web/public/plugin-dev/`（`pnpm build:plugin-dev`，`pnpm build` 一起产出），
  与主面板构建解耦，插件开发者不必理解宿主前端。
- 新增 `tests/unit/plugin-dev.test.mjs`：临时插件目录覆盖清单解析、`--check`、RPC、静态资源与 404。

## [0.75.3] - 2026-11-29 插件 SDK 只保留通用契约 + 边界门禁

### Changed

- **`SlotDecl` / `EntryView.slots` 从 SDK 移除**：槽位声明属于 task-template 插件自己的业务类型
  （`TemplateSlot`），插件 client 通过本地扩展类型读取；宿主前端不再声明 `slots` 字段，只透传
  `values` 给 `buildDraft`。
- **`check-plugin-isolation` 增加 SDK 边界门禁**：`packages/plugin-sdk/src` 只允许 `index.ts` /
  `client.ts`，SDK `exports` 只允许 `.` / `./client`，根 `./plugin-sdk` 子路径只允许
  `./plugin-sdk` / `./plugin-sdk/client`，且 SDK 源码不得 import `node:` 内置模块——
  防止数据库、模板等插件业务实现再次回流 SDK。
- 三个内置插件的 SDK 导入面复核：只使用 `definePlugin` / `paramsOf` / 通用 context、
  entry、candidate、client 类型与 `PluginDb` 存储句柄；业务表与迁移全部留在各自插件包内。

## [0.75.2] - 2026-11-29 任务模板归位插件；宿主不再渲染任何模板

### Changed

- **插件 SDK 移除 `nx-kv/plugin-sdk/template` subpath**：`templateSlots` / `renderTemplateBody`
  不再由 SDK 提供；任务模板的槽位抽取与渲染归内置插件 `plugin-task-template` 自己实现
  （`packages/plugin-task-template/src/server/template.ts`）。
- **pretask 草稿的正文完全由插件生成**：宿主删除 `buildDraft` 的 `entry.previewBody` 兜底渲染、
  前端 `PretaskEntry.previewBody` 字段与 `src/modules/plugin/template.ts`；宿主链路收敛为
  「action → 中间页（插件自带）→ 插件返回的任务文本」，宿主不参与任何槽位替换。
- SDK 现在只保留 `nx-kv/plugin-sdk`（生命周期 / context / 候选类型）与
  `nx-kv/plugin-sdk/client`（UI 类型）两个入口。

## [0.75.1] - 2026-11-29 插件 SDK 移除 SQLite 实现（归位到 nx-kv-db）

### Changed

- **插件 SDK 不再内置 SQLite 能力**：`packages/plugin-sdk/src/sqlite.ts` 删除，
  `inspectSqlite` / `readSqliteTable` / `readSqliteStructure` / `updateSqliteRow` /
  `insertSqliteRow` / `deleteSqliteRow` / `runSqliteQuery` / `splitSqlStatements` 不再从
  `nx-kv/plugin-sdk` 导出。数据库（SQLite / MySQL / Redis…）的解析、行级 CRUD 与 SQL 执行
  属于插件自己的实现，宿主只负责插件生命周期、UI 外壳与 pretask / gettask 切入点。
- 对应实现已迁入外部插件 `nx-kv-db@0.1.1`（`src/server/sqlite.ts`）；已发布的
  `nx-kv-db@0.1.0` 因构建时内联 SDK 不受影响。

## [0.75.0] - 2026-11-29 外部插件（独立仓库 / npm）+ 插件页全屏 + 移除 debug 数据库

### Added

- **外部插件（独立仓库 / 独立 npm 包）**：`nx-kv plugin add <目录|npm 包|GitHub 地址>` 登记并加载；
  安装根 `$NX_KV_HOME/plugins`，注册表存 settings；支持 `plugin remove [--purge]`。
- **SDK 子路径导出**：`nx-kv/plugin-sdk` / `nx-kv/plugin-sdk/client` / `nx-kv/plugin-sdk/template`，
  外部插件构建期直接复用宿主 SDK；新增只读 SQLite 能力（概览 / 分页 / 结构 / 行级 CRUD / 多语句 SQL）。
- **插件页全屏**：client 注册 `pages[pageId].fullscreen = true` 后，宿主提供全屏浮钮（Esc 退出，
  组件状态不丢）。
- **nx-kv-db**（独立仓库 / npm）：通用数据库管理插件主页——选择本机 SQLite 文件、表/视图概览、
  数据分页、行级增删改、结构（DDL/索引/外键）、自定义 SQL 多结果集与导出；后续接 MySQL/Redis 适配器。

### Changed

- **彻底移除 debug 数据库 Web 模块**：`#/data` 页面 / 路由 / 侧栏入口、`serve --debug` / `NX_KV_DEBUG`、
  行级 CRUD action、`db data` action 与 AG Grid 依赖全部删除；`db migrate/backup/verify/status` 保留。
  数据库管理改由外部插件 `nx-kv-db` 提供。
- `plugin list` 标注外部插件及来源；设置页可看到外部插件的加载错误。

## [0.74.0] - 2026-11-28 删除全面免确认（撤回弹窗）+ 调试面板 AG Grid + 新建页入口口径

### Added

- **任务删除全面收口为「直接删 + 撤回弹窗」**（#208 补口）：所有软删可恢复的删除入口
  去掉二次确认——任务页工具栏删除、目录/组列表单条删除、勾选批量删除、进程页单条/
  批量删除，删完屏幕中央弹撤回窗，5 秒内在场可一键撤回，也可在「更多 → 回收站」找回。
- **调试面板（#/data，serve --debug 专属）行级 CRUD**（#287）：db.data 表格换
  **AG Grid Community**（MIT），排序 / 快筛 / 单元格直编 / 行选择交给网格标准能力；
  工具条＝新增行 / 存草稿行 / 保存改动 / 删除选中；db 模块新增 rowUpdate / rowInsert /
  rowDelete（表列过 PRAGMA 白名单、值参数绑定、rowid 寻址，仅 debug 模式开放）。
- **「＋ 新建页」默认入口新口径**（#286）：只有本主题显式配置的默认入口才生效；未配置
  （或配置项被隐藏）＝空白任务页 + 直接进编辑页，不再回落插件声明默认 / 第一个可见入口。

### Changed

- **撤回弹窗 UI**：去掉数字倒计时，改固定 5 秒在场——鼠标悬浮暂停计时，移开继续，
  满时渐出消失；批量删除弹一个整批撤回窗（撤回逐条恢复）。
- 调试面板页面维持 lazy 加载，AG Grid 不进主包。

### Fixed

- **修 core/db 只读单例毒化**（#287，调试面板写失败的真根因，波及全库写操作）：
  openStore 的换库判定只比 path——data() 的只读调用与显式 path 调用会在同一文件上
  触发「appDir 错配 → 以 readOnly:true 重开」，可写单例被只读连接替换后全库写静默
  变只读（[孤儿文档] 例行维护 readonly 报错同根因）。
- **dock 插件面板偶发整块刷新、填写进度丢失**：gettask dock 初始化 effect 误把每次
  轮询都重建的 `api` 放进依赖，改为只依赖稳定标量、`api` 用 ref 取最新值。

## [0.73.0] - 2026-11-28 任务实体化：新建即落库 + 插件上下文随 repo 迁移

### Changed

- **Web 取消内存草稿（draft-N），新建即落库**：点「新建任务」立即创建 `status='plan'` 的真实任务，
  编辑页保存默认转 `pending`；工具栏「固定草稿态」开关（plan / pending 都显示）打开后保存仍留草稿，
  关闭后下次保存转待领取。任务页 URL 恒为 `?task=<数字>`，不再有草稿分支。
- **pretask 插件全部落真实任务**：`api.createDraft` 默认创建 `pending`（中间页完成即进队列），
  可传 `status:'plan'` 保留草稿（task-template 的「进入编辑页」显式用 plan）。
- **组任务改归属换 repo 时插件上下文随迁**：`relocateTask` 复制 `fixedDraft`，`promotePlan` 在搬家后的
  新任务上执行；任务页同步更新页签 / docId / URL，gettask dock（目录要求 / 技能引用）按新
  `task.id` / `repoKey` 重新取数，不残留旧仓库条目。
- **CLI**：`localtask add` 新增 `--draft` / `--status plan`（默认仍 pending）；`localtask plan --fixed`；
  `localtask update --promote-plan` / `--fixed-draft`。
- **插件兼容**：`onTaskCreated` / `plugin task-created` 标记 deprecated，Web 不再调用；
  skill-ref 停止写草稿键（历史 draft 表只读保留），`writeTaskSkills` 只接受真实任务号。
- 路由 / 面包屑 / 侧栏删除 `?task=draft` 与「draft」文案；doc-store 只作为任务正文会话缓存。
- **任务页状态提示**：顶条新增浅色状态字「当前为草稿」「当前未保存」；plan 任务的主按钮
  由「保存并转为待领取」缩短为「保存并发布」。

### Fixed

- **dock 插件面板偶发整块刷新、填写进度丢失**：宿主任务行每次轮询都会重建 `api`，
  两个 gettask dock（目录要求 / 技能引用）的初始化 effect 误把 `api` 放进依赖，导致每次
  刷新都重新拉取并重置表单；改为只依赖 `topicKey / repoKey / cwd / taskId` 等稳定标量，
  `api` 用 ref 取最新值（组任务切换 repo 时仍会正确刷新）。

## [0.72.0] - 2026-11-28 目录批注 gettask（目录要求）+ 插件图标

### Added

- **目录批注插件接入 gettask：目录要求**（`packages/plugin-dir-annotate`）：
  - 仓库维度维护「目录要求」条目（目录 / 文件 + 标题 + 要求正文），面板 dock 内可增删改；
    条目列表带筛选，新增时复用插件的文件树浏览（列表 + 当前目录筛选），可直接选用目录 / 文件；
  - 主题维度保存启用列表（`dir_annotate_topic_requirements`），默认不启用，同一主题下的
    任务共享；组任务按任务所属的具体仓库取条目与候选；
  - 插件内部把启用条目渲染成完整提示词，全局模板只取 `{{prompt}}`，领取时以内置区块
    `nxkv.plugin.dir-annotate.requirements` 追加；插件存储版本升到 v2；
  - 候选条目走标准接口（`kind=dir-requirement`）。

### Changed

- **插件自声明图标**：`definePlugin({ icon })` / `registerPlugin({ icon })` 使用宿主 svghub 资产名，
  左下角侧栏条目、gettask dock tab、底部状态栏、插件页 / 设置页标题统一用同一图标
  （task-template = `template`、dir-annotate = `folder`、skill-ref = `star`）；
- **目录要求提示词头尾可在「目录批注设置」页配置**：开头 / 结尾各一个文本框，
  支持 `{{repoName}}` / `{{entryCount}}` 占位符，留空保存回退出厂默认；
- **两个 gettask dock 的启用方式改为逐条按钮**：目录要求每行显示「已启用 / 未启用」并给
  「启用 / 停用」按钮，技能引用每行显示「已引用 / 未引用」并给「引用 / 移除」按钮；
  点击即时保存，不再用多选框 + 批量保存；
- 目录要求的路径可直接从插件的文件树浏览里选目录 / 文件（列表 + 当前目录筛选）；
- 路径输入改为「边输入边出小看板」：按父目录实时筛选子项，点选即填入，不再需要先点「浏览」
  切换；完整文件树仍可展开；
- 底部常驻状态栏同步显示插件 gettask tab（目录要求 / 技能引用），面板收起时也能直接切换；
- 修正目录要求空列表时「新增第一条」与「管理条目」之间的大块空白；
- **#285**：数据库管理入口改为调试模式专属（`serve --debug`），并新增 `database` 图标。

### Fixed

- **草稿状态预览提示词时 gettask 区块缺失**：预览链路补 `taskKey` / `repoKey`，
  草稿按 `draft-N` + 所属仓库取插件数据；技能引用与目录要求两个区块都能在草稿预览中出现。
- **#282**：浮窗内容塌陷的真根因是入场动画期 `transform` 扭曲测量；改为动画稳定后再取尺寸。
- **#283**：验收条去掉展开 / 收起与绿色背景，只保留完成总结与反馈入口。
- **#284**：md 编辑器首行占位文字清空，编辑时不再残留占位符。

### Removed

- **附件类型 `mdfile`（外部 `.md` 路径指针）整体移除**：附件 kind 收敛为
  file / url / task / ref / folder / repo 六种。
  - CLI：`localtask attach --mdfile`、`docs attach --mdfile`、`docs mdfile`、
    `docs mdfiles`、`docs link-file` 全部删除，生成的 action 契约同步收缩；
  - 提示词：attachment 插件去掉 `mdfile` schema 与「外部 md」正文段，交付模板不再出现该类型；
  - 面板：任务编辑页 dock 的「md」tab、状态栏 md 入口、附件区的 md 预览与 `@` 引用语法一并删除；
  - 历史数据：库内既有 `attachments.kind='mdfile'` 行保留不迁移，但不再列出/交付；
    旧外部文档（`origin=external`）仍能按路径读回历史行，不阻断已有绑定。

### Verification

- `lint`（含插件闭合门禁）、`typecheck`、`build`、`test:unit`（1160/1160）、`test:smoke`（91/91）全绿。
- 目录要求：条目按仓库、启用按主题；dock 筛选 / 文件树实时选择 / 逐条启用；提示词头尾设置生效。
- 草稿预览实际输出 `<nxkv.plugin.dir-annotate.requirements>` 与 `<nxkv.plugin.skill-ref.skills>`。
- 插件图标在左下角、dock tab、底部状态栏、插件页 / 设置页标题一致。

## [0.71.0] - 2026-11-27 gettask 插件生命周期 + 第三个内置插件 skill-ref

本轮把插件从「新建任务入口」扩展到**任务全生命周期**：同一个插件对象可以在 pretask 之外实现
`gettask`（任务编辑页 dock tab + 领取交付插件区块）、`candidates`（可搜索/可引用候选）与
`onTaskCreated`（草稿提交迁移）。新增第三个内置插件 **skill-ref**，第一个 gettask 案例。

### Added

- **gettask 第二生命周期**（`packages/plugin-sdk`、`src/modules/plugin/gettask.ts`）：
  - `gettask(ctx)` 声明任务区块（id/label/tag/template/fields/ui/data），宿主聚合为
    `plugin gettask` / `GET /api/plugins/gettask`；
  - 领取交付时 `data(taskCtx)` 按任务取数，套模板后包成 `<nxkv.plugin.<pluginId>.<tag>>`，
    排在 get 链末尾；单插件失败只记 warning，不阻断领取；
  - 任务编辑页底部 dock 自动挂载 `ui.panel` 插件 tab；设置 → 提示词模板自动出现
    「插件区块（gettask）」，支持复制/编辑/启用/删除。
- **第三个内置插件：技能引用 `skill-ref`**（`packages/plugin-skill-ref`）：
  - 扫描仓库根 `.claude/skills`（组任务按任务落库的 `repoKey` 解析执行仓库），也支持左下角
    「技能引用设置」追加目录；
  - 任务页 dock 可搜索/多选技能，按 `task.id` 绑定；领取时内置模板要求 agent **强制加载**
    选中的 `SKILL.md` 并给出绝对路径；
  - 草稿页同样可用：`draft-N` 暂存，提交后 `onTaskCreated` 迁移到真实任务号；
  - 候选条目走标准接口，供面板和后续正文内搜索/引用。
- **candidates 候选条目标准接口**（SDK `PluginCandidate`、`src/modules/plugin/candidates.ts`）：
  `plugin candidates` / `GET /api/plugins/candidates`，支持 `pluginId` / `q` / `limit`，统一
  `id/label/description/kind/path/text/meta`；候选不绑定任务。
- **onTaskCreated 任务创建钩子**（`src/modules/plugin/task-created.ts`）：
  `plugin task-created` / `POST /api/plugins/task-created`；草稿提交后广播 `draftKey + task`，
  插件自行迁移；迁移失败只记 warning，不回滚已创建的任务。
- 插件上下文补任务仓库定位：claim 与 dock 透传 `repoKey`，组任务按任务执行仓库解析目录。
- 文档：`docs/pretask-plugins.md` 新增 §15 gettask / §16 标准插件开发流程（十步、gettask 检查清单、
  登记点、SOP、验收、失败分支）；A13/B09 同步 gettask / candidates / onTaskCreated 与登记点。

### Changed

- **任务编辑页「新任务」与目录页「＋ 新建页」同口径**：先执行本主题默认 pretask 入口
  （面板入口直接进插件页，草稿入口进参数页/按插件正文落库），不再一律建空白草稿。
- gettask 首个案例只保留 `skill-ref`；目录批注仍是 pretask + panel + 设置页，不注册 gettask。
- 明确生命周期口径：pretask / gettask 是**同一个插件对象上的可选方法**，不是插件类型；
  左下角设置页是插件自己的 client sidebar，与生命周期无关。
- 外部段模板的启用/删除也接受插件段；用户模板与内置实质相同时继续跟随内置更新。

### Fixed

- **草稿页 dock 没有插件 tab**：`plugin.gettask` 的 `taskId` 改为接受任务号或 `draft-N`，
  dock 不再排除草稿。
- **草稿页选中项提交后丢失**：`onTaskCreated` 迁移草稿键数据；先写新任务、成功后再删草稿行。
- 插件页 `createDraft` 重构到共享 `client-api` 后，创建草稿成功仍会释放插件页 session。

### Verification

- `lint`（含插件闭合门禁）、`typecheck`、`build`、`test:unit`（1171/1171）、`test:smoke`（97/97）全绿。
- 真机：真实任务出现「技能引用」tab → 选中保存；草稿页出现 tab → 提交后新任务仍保留；
  设置 → 提示词模板出现「插件区块（gettask）」并可改模板；左下角「技能引用设置」可进入。
- `localtask preview` 实际输出 `<nxkv.plugin.skill-ref.skills>` 与 `SKILL.md` 绝对路径。
- 新增 `tests/unit/plugin-gettask.test.mjs` 覆盖声明、候选、任务取块、交付区块、草稿迁移、模板覆盖。

## [0.70.0] - 2026-11-27 内部插件体系（任务模板迁出 + 目录批注）+ schema v19~v21

本轮主线：把 pretask 能力改造成**自封闭的内部插件**——插件自带 server 契约、client UI、自有存储与
自注册入口/页面/侧栏，`nx-kv` 只负责生命周期控制与调用。两个内置插件随 npm 包分发，`npx nx-kv`
安装后直接可用（无需另装插件）。

### Added

- **插件 SDK + 宿主**（`packages/plugin-sdk`、`src/modules/plugin/`）：`definePlugin`（entries /
  buildDraft / rpc / migrateStorage / migrateLegacy）与 client `registerPlugin`（components / pages /
  sidebar）；宿主按 `nxkv` 清单发现包、聚合入口、按 scope 控制可见性与「新建页」默认项。
- **第二个插件：目录批注**（`packages/plugin-dir-annotate`）：新建页下拉只注册一个面板入口；
  repo 主题直接进项目目录，group 主题先列组内仓库（选择在插件内部），给文件加批注后通过
  `createDraft` 生成任务草稿；左下角自注册「目录批注设置」（隐藏文件 / 当前目录 / 标题前缀）。
- **插件上下文与宿主 HTTP 能力**：`PretaskContext` 携带完整 `topic` / `location`；
  新增 `/api/plugins/context|tree|file`（realpath 约束、拒软链与重目录、限目录项数与文件大小）。
- **插件边界门禁**：`scripts/check-plugin-isolation.mjs`（清单一致、双向 import 闭合、发布面规则）
  与通用构建 `scripts/build-plugins.mjs`（不再在根 package.json 逐个列插件）。
- **schema v21**：`plugin_entry_visibility.is_default`——每个 scope 可指定「＋ 新建页」默认触发项
  （草稿或面板）；默认优先级：scope 配置 > 插件声明 > 首个可见草稿 > 第一个可见入口。
- 开发手册：`dev-nxkv` 新增 `A13-开发或扩展插件.md` + `B09-插件架构与契约.md`。

### Changed

- **任务模板整体迁为插件**（`packages/plugin-task-template`）：旧 `src/modules/templates/**`、前端模板页与
  `seed-templates.ts` 全部删除；v19 把旧 `templates` 行暂存到 `plugin_legacy_data`，插件首次激活按 id
  幂等导入自有表，v20 删除 `templates`。
- 「管理任务模板…」不再出现在每个主题的新建页下拉——插件自管理页只在左下角侧栏出现。
- 「新建页行为」配置页：主区单选默认项，可见性多选收进默认折叠的「高级」区；下拉行移除「默认」徽标
  （插件级默认改称「插件默认」，只在插件管理页展示）。
- **发布形态内置**：插件包 `private`，server 由 Vite 打成单文件（SDK 内联）；根 `files` 带 `packages/`，
  `dependencies` 不含任何 `@nx-kv/*`，`tsx` 移入 `dependencies` 供 `bin/kv.mjs` 运行时使用。

### Fixed

- 左下角两个插件页无法互切：插件页 `view/key/task` 恒空，`sameRoute` 与路由 effect 的 `routeSig` 补齐
  `pluginId/pageId/sessionId`。
- 组主题下插件自选仓库时，草稿归属仍按默认成员落库：`createDraft` 支持 `{ project, board }` 覆盖。
- 目录批注生成的标题/正文误用默认成员名：组场景改按「组 / 所选仓库」生成。

### Verification

- `lint`（含插件闭合门禁）、`typecheck`、`build`、`test:unit`、`test:smoke` 全绿。
- 浏览器走查：repo 主题直接进目录、group 主题选仓库、文件批注生成草稿、左下角插件页互切、
  新建页默认直接进插件页、插件设置页生效。
- 旧库自动升级到 v21；打包内容自检（tarball 含 `packages/*/dist`，依赖无 `@nx-kv/*`）。

## [0.69.1] - 2026-11-25 frontmatter 残留清零 + v18 幽灵队列修复

### Changed

- **frontmatter 残留彻底清零**：契约文案（localtask add 的 summary/describe 还在教
  「正文 frontmatter」）、编辑器 blockKind 的 fm 分支与 .mdw-fm/.kind-fm 死样式、
  board-target 的 fields 死代码全部移除——frontmatter 一词只剩迁移内联、SKILL 解析
  与「已删除」说明注释。

### Fixed

- **v18 迁移：恢复「带待领任务的软删队列」**（幽灵队列）——存量数据里 pending 任务
  挂在软删队列上，任何 cwd 都领不到（生产库 4 条）。v18 恢复这类队列（不删任务）；
  只挂 done 的软删队列与组队列不恢复。
- prune 的旧模型分支（无 cwd 主题）补 pending 守卫——此前带活任务也会被清成幽灵。

### Verification

- 全量单测 1171/1171（新增 v18 迁移测试：pending 恢复 / done 不动 / 组队列不恢复）；
  lint / typecheck / build 全绿；生产库 v17→v18 真升级成功（幽灵队列 4→0，
  pending 27→31——4 条幽灵任务重新可见可领）。

## [0.69.0] - 2026-11-25 任务归属落库（schema v16/v17）+ frontmatter 彻底删除 + 队列自动持有

本轮主线：**任务归属从正文 frontmatter 搬进库内关联**（用户验收 #197 的彻底化），
配套 schema v16/v17 自动迁移（老库升级无感，数据不丢）。

### Changed（Breaking：库结构升级，自动迁移）

- **任务归属落库**（#197，v16+v17）：`tasks` 重建为两条 topic 外键——`repo_topic_id`
  （必填，编号序列与 `get --cwd` 领取按它，行为不变）+ `group_topic_id`（可空，组归属
  唯一来源）；新增 `ix_tasks_group` 索引。**正文只存 markdown，frontmatter 体系整体删除**
  （shared/frontmatter.ts、前端 FM 块识别、写函数全部移除；迁移时剥掉历史正文头）。
- **哨兵仓库 `__unbound__` 删除**：队列必须绑真实仓库（cwd 匹配，匹配不到自动登记
  `local/<目录名>`，绝不因找不到归属丢任务）；组本身也是一条 topic（`group:<组key>`）。
- **组页/提示词查询 SQL 化**：组任务列表 `WHERE group_topic_id` 走索引，不再全量拉任务
  逐条解析正文；提示词模板的组上下文（组介绍/组文档）改读库内关联。

### Added

- **仓库/组登记即持有队列 topic**（#199）：登记/改路径/建组/成员变更/删组后自动补齐；
  仓库管理页新增「刷新队列」按钮兜历史缺口；新 CLI `localtask sync-queues`（幂等）。
- **ref 生成模板升级**（#195）：新增第 2 步「判断任务来源」——按 `show --json` 的
  `boardMark`/`repoKey` 判组/仓库任务再绑定文档宿主；内置模板改为出厂正文随版本覆盖升级。

### Fixed

- 组任务的 `get` 指令缺「项目组上下文/组介绍」整段（claim 还在解析正文）；
- 组 topic（cwd 空）混进目录队列列表/侧栏的幽灵行；
- dag/progress 页判组任务、改归属从正文解析（#197 漏网点）改读关联。

### Chores

- 项目瘦身：重复实现收拢单点（frontmatter 读/剥、taskTopicColumn、路径归一）；
  测试碎片合并 164 → 153 个文件，用例 1182 个全保留。

### Verification

- 全量门禁通过：lint / typecheck / build / 全量单测 1169/1169。
- 生产库真迁移 v15→v16→v17 成功（326 任务 / 3 组 topic，数据无丢失）；
  浏览器端到端验收组页分流、无 frontmatter 残留（截图 temp/nxkv-197-*.png 等）。

## [0.68.3] - 2026-11-24 设置浮窗弹性缩放开场 + 材质升级

#253 的验收反馈（#260）：「提升设置页面的视觉层级与材质表现，增强界面质感；弹窗过渡
动画改弹性缩放（Elastic Scale）：初始 Scale 从较小值开始，快速放大并超过目标尺寸
（Overshoot），回弹至 100%，建议 Spring 或带超调的 cubic-bezier」。

### Changed

- **浮窗弹性开场**（`styles-v2/shell.css`）：`.flexlayout__float_window` 挂
  `flx-float-pop 0.34s cubic-bezier(0.34, 1.56, 0.64, 1)`——标准 back-out 曲线
  （y2=1.56>1）自动产生「scale 0.6 放大 → 超过 100% → 回弹落定」，等效弹簧动画。
  浮窗元素按 layoutId 复用，只在创建时播一次，拖动/改矩形不重放。
- **浮窗材质三层影**：发丝环勾边（`0 0 0 1px` 8% 黑）+ 近距环境影（`0 2px 6px`）+
  远距主投影（`0 24px 64px -20px` 30%）替代原单层硬影；圆角 10px → 12px。
- **设置页层级分隔**（`page/settings/style.css`）：分区标题（`.setp-h`）压细线与内容
  拉开；相邻设置行画 `--line` 发丝分隔（中间隔了别的元素就不画）；激活导航白底胶囊加
  发丝环。

### Verification

- 全量门禁通过：lint / typecheck / build / smoke / unit 1187/1187。
- Playwright 探针实测（8 项断言全绿）：开窗瞬间 `document.getAnimations()` 捕到
  `flx-float-pop` 在播；计算样式 = 0.34s + cubic-bezier(0.34, **1.56**, 0.64, 1) 超调
  缓动 + 圆角 12px + 三层影；落定后 transform 回 `matrix(1,…)`、opacity 1；设置页
  标题细线与行分隔均为 1px solid。截图目视材质成立。
- 本轮知识沉淀：ref `ref_c7157855dc71e9ca`「设置浮窗二轮验收：弹性缩放开场 + 三层影
  材质 + 设置页层级分隔」。

## [0.68.2] - 2026-11-24 面包屑二轮验收：下拉定宽滚动 + 任务段双按钮

#254 的验收反馈（#259）：「点击出现的面板固定最大高度，超过在容器内滚动；宽度调到
150px；任务的面板 hover 显示两个 icon btn——复制 + 预览，点击出现子侧边栏显示对应
任务原文」。

### Added

- 任务段 hover 出**两个** icon btn：复制（沿「路径复制偏好」两态不变）+ 预览
  （眼睛，`onPreview` 由任务页提供：评论任务跳来源原文，普通任务把自己的原文
  旁路打开——`openBesideMain` 先收旧旁路，同一时刻只有一块；草稿 toast 提示）。
  旁路原文「子侧边栏」即 PagePanel 的 beside 形态（BesideHeader 关闭条），非新组件。

### Changed

- `.pp-menu` 加全局固定最大高度 `min(60vh, 440px)` + 容器内滚动——所有 PopMenu
  的同级清单超长不再顶出视口。
- `PopMenu` 新增可选 `width`（内联同时压 `width + minWidth`，否则盖不过 CSS 的
  `min-width:168px`）；面包屑三段下拉统一定宽 **150px**，缺省行为不变。
- 任务页 beside 三函数（打开来源原文 / 关闭自己 / 预览原文）抽成 `task-beside.ts`
  的 `useBesideOps`——task.tsx 回到 600 行门禁内。

### Verification

- 全量门禁通过：lint / typecheck / build / smoke / unit 1179/1179。
- Playwright 探针实测（独立 store + 压矮视口触发滚动，8 项断言全绿）：任务段 hover
  双按钮可见、下拉定宽 150、scrollHeight > clientHeight（容器内滚）、剪贴板载荷、
  预览打开「原文 #2」旁路页签（`.mdw.is-beside` 在场）。
- 本轮知识沉淀：ref `ref_b000ae6b52e1a8d5`「面包屑二轮验收」。

## [0.68.1] - 2026-11-24 管理命名空间：搜索分区 + 成员增删

用户口径：「顶部增加搜索框，支持搜索ns。对于btn增加管理：支持管理该命名空间具体项目
的增删」。附图即「管理命名空间（分区）」弹窗——此前行操作只有 ↑↓ / 重命名 / 删除，
成员增删散在侧栏行菜单与分区头「＋」里，管理弹窗里反而动不了成员。

### Added

- 管理弹窗顶部**搜索框**：按名称 / id 过滤分区（大小写不敏感），带「N / M 个分区匹配」
  计数；空态区分「没有分区」与「没有匹配」。
- 每行新增**成员**钮 → 行下展开该分区条目清单（分组/仓库 kind 标签 + 显示名 + 悬浮
  × 移除），清单尾「＋ 添加成员」复用既有成员选择弹窗（NsAddModal，带检索与多归属
  标注）。移除走新增的 `removeItemFromNs(nsId, itemKey)`——按 items 键形直接摘出，
  只动指定分区，登记与其它分区不受影响。

### Changed

- 重命名从 `window.prompt` 改走标准表单弹窗（重命名分区）——原生 prompt 违反面板
  「alert/confirm/prompt 一律页内实现」红线，顺手修正；管理 → 重命名 / 添加成员
  均按「先关后开」关闭管理弹窗再开目标弹窗。

### Verification

- 全量门禁通过：lint / typecheck / build / smoke / unit 1179/1179。
- Playwright 探针实测（独立 store + 注入 prefs，11 项断言全绿）：搜索过滤与计数、
  成员展开与 labelOf 名称、移除/添加后 localStorage items 落盘对账、重命名表单弹窗
  预填值。截图目视布局正常。
- 本轮知识沉淀：ref `ref_37c7272803fa2c4b`「管理命名空间弹窗：顶部搜索分区 + 行内
  成员增删 + 重命名走表单弹窗」。

## [0.68.0] - 2026-11-24 任务页 VS Code 式面包屑 + 路径复制偏好

用户口径：「希望 div.mdw-top 换成 vscode 的这种面包屑。不显示标题……点击某一个显示同级
的其余……对于这个路径添加一个悬浮可点击层，支持快速复制路径➕id，方便快速发给 agent」。
参考图是 VS Code 编辑器顶部的面包屑（段间 `>`，点段弹同级清单）。

### Added

- **任务页顶条换 VS Code 式三段面包屑**：`命名空间 > 组/目录 > 任务`，点任一段弹
  「同级的其余」下拉——ns 段=其余命名空间（点击切侧栏分区并落成员页）；组段=同命名
  空间下的其余目录；任务段=同队列其余任务（pending→plan→claimed→done 序，软删/迁出
  过滤）。不在任何命名空间显示「未分组」。旧 `RouteBreadcrumb` 保留服务其余页面。
- **悬浮复制钮**：悬浮面包屑行 → 右侧淡入复制钮；内容按新设置项走。
- **设置 → 偏好 →「路径复制偏好」**（`prefs.copyPathStyle`，localStorage 即时落盘）：
  「原始路径」（默认，`<cwd> #<id>`）与「访问提示词」（任务定位 + `localtask show
  --id N --cwd … --json` + `localtask get --cwd … --json` 三行，agent 拿到即可寻址）。
  草稿没有任务号，两种偏好都退回原始路径。

### Changed

- 任务页不再显示标题行（mdw-title/mdw-path）——路径与任务号由面包屑本身体达；原
  mdw-path 的两个信号（未保存 / 目录已不存在）下沉到顶条保留。文档页（doc-head）
  的同构两行不动。

### Verification

- 新增单测 11 条（纯模型直测：三段解析/同级清单/复制载荷/组锚定/未分组），
  全量门禁 lint / typecheck / build / smoke / unit 1179/1179 通过。
- Playwright 探针实测（独立 store + 隔离 repos DB + 注入 prefs，14 项断言全绿）：
  三段标签、三个段的同级下拉与跳转（ns 切分区、目录跳队列、任务跳 ?task=）、
  悬浮出钮、raw/prompt 两种剪贴板载荷、设置面板两态切换与落盘。
- 本轮知识沉淀：ref `ref_4ef8f359493ae237`「任务页 VS Code 式面包屑」。

## [0.67.3] - 2026-11-24 设置浮窗默认尺寸提到 1295×857

用户口径：「当前设置页面大小过于小了……width: 1295px height: 857px 这个默认大小比较合适」。
设置面板是浮动窗（齿轮 → `openFloatingPanel` → `popoutTab`），旧默认上限 760×700
在桌面屏上显得局促。

### Changed

- 浮窗默认目标尺寸 760×700 → **1295×857**（`workspace/open.ts` 一处表达式）：
  1920×1080 下正好取满 1295×857；视口不足时沿用原有 `min(目标, max(保底, 视口-余量))`
  收缩（1280×720 → 1120×560），小屏保底 560×460 不变。
- 尺寸仍在**每次打开时**重算、不持久化：手动拖过的大小关掉即失，下次打开回到
  1295×857——「临时开一块、看完就关」的既有口径不变。

### Verification

- 全量门禁通过：lint / typecheck / build / smoke / unit 1168/1168。
- Playwright 探针实测（独立 store + 临时端口 + Chrome）：1920×1080 视口打开设置浮窗
  实测 rect 1295×857；切 1280×720 重开实测 1120×560 不溢出。
- 本轮知识沉淀：ref `ref_aa4f9991a5e87ca1`「设置浮窗默认尺寸 1295×857」。

## [0.67.2] - 2026-11-24 主色背景改纯白

用户口径：「当前希望将主色背景改为白色 #fff白色」。面板此前的页面底是微暖灰
`#f7f6f3`（当初刻意避开「纯白底+浅灰」的模板感），用户拍板改为纯白。

### Changed

- 页面主背景 token `--canvas` 由 `#f7f6f3` 改为 `#ffffff`：body、FlexLayout 工作区壳
  （`.nx-shell`）、侧栏宿主、页签条、md 预览底、模板面板容器等全部 `var(--canvas)`
  引用随这一处 token 生效，无其他改动。
- 白底上的层级不靠底色差承载：卡片仍是 1px 发丝环、分区仍是 `--line`/`--soft-2`
  细线；暖灰次级面（`--soft` 族）、近黑主按钮、语义色、移动端地址栏染色
  （theme-color）刻意未动。

### Verification

- 全量门禁通过：lint / typecheck / build / smoke / unit 1168/1168。
- Playwright 探针实测（独立 store + 临时端口 + Chrome）：`:root` 的 `--canvas` 解析为
  `#fff`（构建压缩后写法），body / `.nx-shell` / `.nx-side-host` / `.flexlayout__tabset`
  计算背景均为 `rgb(255, 255, 255)`，截图目视整页纯白、层级清晰。
- 本轮知识沉淀：ref `ref_b4486b768e0cefdc`「主色背景改纯白：--canvas #f7f6f3 → #ffffff」。

## [0.67.1] - 2026-11-24 修复 group 任务未领取时改不了归属 repo（#190 cwd 回归）

0.67.0 删除全局任务池时误把「改任务」提交的 `cwd` 从当前队列改成目标项目路径——
改归属时任务还在旧队列，后端需按当前队列定位再搬家，传错 cwd 导致找不到原任务，
表现为 group 任务提交后、未领取状态下归属 repo 完全固定、改不动。

### Fixed

- 提交编辑（PATCH /api/localtasks/item）的寻址 cwd 改回**当前队列**，不再按正文
  `project` 反查目标仓库；移除随之无用的 `rows` / `projTopic` 入参。
- 后端归属变更守卫放开 `plan` 草稿态（原仅 `pending`）——两者都还没有领取落点，
  已领取 / 已完成仍须 reopen。
- 归属项目下拉的可编辑性与时间目标 `goalEditable` 解耦为独立 `projectEditable`：
  草稿 / 待领取 / plan 可改，已领取 / 完成只读。
- 新增回归测试锁定 cwd 口径与可编辑性；端到端复现 group 提交 → pending 改归属 →
  成功搬到目标队列。

### Verification

- lint 0 errors、typecheck（node + web）、全量单测 1168/1168、build 均通过。

## [0.67.0] - 2026-11-24 删除「全局任务池」（breaking）

用户口径：「全局任务模块和功能安全删了吧，get 的时候也不需要考虑全局任务，项目也不
需要出现全局任务的任何概念了」。

### Breaking

- **全局任务池整条链路删除**：队列一律绑定目录，不再有跨目录共享池。
  - `localtask add` / `get` 不带 `--cwd` → 落**当前工作目录**（原来进全局池）；
  - `localtask add --global` 参数删除（传了报未知参数）；
  - `wait` / `get` 领取顺序只剩「本目录队列 → 阻塞」，删除跨目录全局兜底与全局 FIFO 唤醒；
  - `#/global` 深链与未知路径统一落「仓库管理」；侧栏不再有「全局任务」行；
  - `topicKeyOf('')` 直接报错（不再返回 `__GLOBAL__`）；
  - 迁移旧数据：空 cwd 的队列行**整行跳过**（导入自检与 `db verify` 对账同步扣除）。
- 后端删除：`GLOBAL_KEY` / `GLOBAL_NAME` / `GLOBAL_CWD` / `isGlobalKey` /
  `GLOBAL_TOPIC_KEY` / `TOPIC_EXT.GLOBAL` / `resolveCwd` 兜底之外的全局分支（lifecycle、
  waiting、events、claim/wait、claim/host、boardtasks、action-render、action-flags）；
- 前端删除：侧栏全局行与 globe 菜单、`#/global` 路由与 `registry` 视图、
  `board-view` 的 `GLOBAL_KEY` / `GLOBAL_NAME` / `withGlobalRow` / `globalPlaceholderTopic`、
  dir/progress/dag/group 的 `isGlobal` 分支、`routes/keys.ts` 的 `GLOBAL_KEY`；
- 文档：`A02-提交任务` 删 `--global` 投递路径、`A03` docs detach 口径、`B02-CLI速查` 同步。

### Removed

- 库内 `__GLOBAL__` 队列及其 16 条任务（按用户决定一并删除，删除前已备份原文）。

### Verification

- lint 0 errors、typecheck（node + web）、build、smoke 97/97、全量单测 160 文件逐个全过；
- CDP 实测侧栏无「全局任务」行、`#/global` 落仓库管理。

## [0.66.3] - 2026-11-23 附件挂参考仓库 + 内部资源强制访问 + 移除只解除关联（#183–#189 / #251）

### Added

- **附件支持参考仓库（kind=`repo`）**：`localtask attach --repo <key|路径|名称>`、
  面板「添加附件」新增「关联参考仓库」区块。附件是**登记指针**（不 clone / 不复制），
  行内 meta 带 `repoKey / name / desc / repoType / localPath / branch / docs[]`，
  按 repo key 去重（同一仓库重挂不建新行）；未登记仓库明确报错，不退化成 folder。
- **内部资源强制访问**（task / ref / repo）：附件段先声明「其中 N 个是系统内部资源——
  必须被实际访问：任务读正文、文档读全文、仓库读源码；未访问不得直接开始实现或交付」，
  再逐条给出可执行的 `access`（含 localPath 与命令）；参考仓库额外强制
  「实现必须参考该仓库源码，禁止凭记忆臆测 API / 文件结构」。
- 模板变量新增 `{{mandatory}}` / `{{access}}` / `{{attach.mandatoryCount}}` /
  `{{attach.hasMandatory}}` 与 `{{repo.localPath}}` / `{{repo.cmd}}` 等，设置页可检索。
- 组页记住归属项目（#187）：按组记录上次选择（localStorage），下次进去直接用。

### Changed

- **schema v15**：`attachments.kind` 新增 `repo`（`target_kind` 同步），12-step 重建 + 关系表快照回填。
- dst：`dir` / `group` 任务页合并为同一份模板组件（#251），组页补批量与行尾菜单；
  组 / 项目介绍行在无文档时不再整块消失。
- 附件弹窗「关联任务（本主题）」搜索收口到 `modules/board/task-search`，
  与 topic 页同一引擎（分词 AND / 剥 frontmatter / 通配 / 编号前缀）。
- 删除「系统提示词追加方式」选择：系统提示词**固定 XML 区块**，`plain` 直拼模式与
  `--append-mode`、`APPEND_MODES` 全部下线。
- 侧栏「…还有 N 条」改为**点一次加载 10 条**（默认 8 条），不再一次铺开全部。
- 内置模板更新可传导：启用的用户副本若与当前内置实质相同（只是复制没改过）→ 跟随内置；
  组主篇正文内嵌（`{{group.intro}}`），repo / group 主篇独立加载。

### Fixed

- 旧提示词模板引用已删除的 `group.note` 导致模板功能整体不可用（读时惰性迁移为
  `group.introDesc` + 装配兜底）。
- **附件移除只解除关联**（#189）：删掉 `purge` 能力（ops / action / 契约 / 前端弹窗 /
  render 文案 / 死代码 `deleteAttachment`）。此前「连资源一起删」实际只对 file 删仓内字节，
  其余 kind 只删指针行，与文案承诺不一致；清理统一交给库级 GC（`file prune`：
  只删无引用行，file 只删附件根目录内字节，repo 指针按 key 幂等重建，实体表不碰）。

## [0.66.2] - 2026-11-23 修复旧提示词模板数据不兼容导致模板功能整体不可用

### Fixed

- **根因**：`40cb35d`（11-19「移除项目组上下文的组内描述 note」）删掉了 context 段的
  `group.note` / `group.position` / `peers[].note` / `hasNote` 字段与内置模板引用，
  但**没有升级已落库的用户模板**；`6ac1074`（#153）起每段模板只允许引用 seed ∪
  自己的 dataSchema，旧模板一被装配就在 `assertPluginList` 抛
  「context: 模板引用了本段没有的变量 group.note」，预览 / 领取 / 设置页读取全线失败。
- **读时惰性迁移**（`template-store.migrateLegacyTemplateVars`）：读取用户模板时把
  `group.note` / `group.position` 换成合法的 `group.introDesc`，清掉成员行的
  `note` / `hasNote` 引用，并**一次性回写 settings**，之后不再重复处理。
- **装配兜底**（`factory.buildPlugins`）：用户层模板若仍含未声明变量，装配前回退出厂
  内置模板，绝不让一条旧数据把整条提示词链抛成「读取失败」；开发者显式传入的
  overrides 仍严格校验（#153 契约不变）。
- 回归测试：旧模板迁移落盘、整链校验通过、用户数据兜底、显式 overrides 仍报错。

## [0.66.1] - 2026-11-23 工具按钮回归第一行（#182 验收）

### Fixed

- 侧栏设置 / 收起 / 关闭三个工具按钮从底部挪回**第一行**右侧（#182 验收反馈
  「这个怎么变到底部去了」）：紧凑排布（图标 19px、间距 2px、ns 切换器 flex 占剩余），
  不再挤压命名空间文字；删除底部 `sfoot-tools` 块与样式。
- 切换器样式误嵌入 `.searchrow` 块导致完全失效（CSS 嵌套）→ 移到顶层；
  弹层被内容区遮挡 → portal 到 `body` + `position:fixed` + 顶层 z-index。

## [0.66.0] - 2026-11-22 侧栏命名空间体系 + 任务链树图 + 审查检索（#167–#181）

### Added

- **侧栏 namespace（命名空间）体系**（#167→#181 多轮验收收敛）：命名空间是**可切换的显示视图**（标签语义，同一个 topic 可同时属于多个 ns），配置落 settings 表单个 JSON 字段 `app.sidebarNamespaces={groups,focus}`，浏览器 localStorage 优先恢复、后台同步 settings 作跨浏览器备份。第一行 `▦ 当前空间 ▾` pill 切换器：筛选框 + 计数 + 当前✓ + 内置「全部 topic / 运行中（有任务）」+ 新建 / 管理；筛选行「更多」打开命名空间详情观察。支持拖拽加入、行菜单移出、添加弹窗 filter 检索、管理弹窗排序/重命名/删除。**无「未分组」「全部分区」概念**。
- **任务链树图可视化**（#177）：SVG 纵向树（根在上、子并排），节点卡片 = 类型胶囊 + 编号 + 状态 + 时间，类型配色（评论蓝 / 反馈橙 / 分支紫）；评论改为**并行旁支**（同一任务评论两次 = 两个同级子节点，原任务不被取消）；fork 成为任务链第四类节点（schema v14 扩 `task_links.type` CHECK）。
- **A07「任务链回顾与检索」skill reference**（#173）：`localtask tasks --q <关键字>`（标题+正文匹配）/ `--limit N`（最新 N 条，冲突以最新为准）+ `chain --id` 树 + 回顾 SOP（收 WARNING 原文 → 重总结 → 评审落盘）。
- **`localtask tasks --q / --limit`**（#173）：关键字过滤与按时间倒序截取最新 N 条。

### Changed

- schema v14：`task_links.type` 扩 `fork`（12-step 重建 + 决策文档 `docs/decisions/versions/2026-11-22-v14.md`）。
- 删除「全部目录总览」页面/路由/面板与设置页「侧栏显示」编排、`prefs.hidden` 体系——显示范围完全由 namespace 控制（纯 UI，不动底层数据模型）。
- 交付提示词口径透明化：链面板 hint 明示库中正文 = 旧正文 + 程序生成 callout（用户原文在 WARNING 块内），agent 实收为交付重排版（最新轮在前）。

### Fixed

- 评论分支不再取消原任务（#172/#177）；多评论不串成链、不丢内容。
- ns 切换器 CSS 嵌套导致样式完全失效、弹层被内容区遮挡（portal 到 body + fixed 定位）等视觉返工。

## [0.65.4] - 2026-11-19 反馈轮次 callout 语义治理：类型为主判据，写反可检出

### Changed

- **callout 类型承担语义**（warning/note 混用审计）：此前重排 / 定位轨 / 去重都靠**标题
  文本**（完成总结 / 验收反馈）判定语义，`[!NOTE]` / `[!WARNING]` 只是给渲染器看的
  装饰——「琥珀色警告块在结构上被当成上轮总结」这类分叉无人能拦。现收口到
  `feedback-text.ts` 三个统一原语：`parseCalloutHead()`（解析类型/标题/轮次号）、
  `calloutRoleOf()`（**类型为主判据**，NOTE=完成总结 / WARNING=验收反馈；标题仅在
  类型不认识时回退）、`calloutTypeTitleConflict()`（写反守卫）。下游四处
  （`countAckRounds` / `bodyHasAck` / `reorderRoundsForDelivery` / `extractAckNodes`）
  全部改走这套，各文件本地正则删除。
- `.md-callout-note` 显式样式选择器补齐（editor.css），与 WARNING/TIP/IMPORTANT/CAUTION
  四类对齐，避免调基础 `.md-callout` 时连带改动完成总结块。
- `localtask.reopen` 契约 hint 校准为 callout 口径（zod `.describe()` 源上修改，契约与
  Dart 包按流程重新生成，指纹 `cfca3960fe798c82`）；术语表新增「轮次 callout」条目与
  NOTE/WARNING/`note` 注解字段/`warnings[]` 告警数组三组易混词对照；A05 措辞统一。
- 守卫测试：写反的 callout（`[!WARNING]` 标完成总结）按类型归类、冲突检测恒可检出，
  锁死正反两种情形。

## [0.65.3] - 2026-11-19 五域制目录重组：删除引擎门，领取/交付/目标各归其位（#237）

### Changed

- **五域制目录重组**（#237，承接 #236 的方案）：`tasktool` 目录消失，内容按动词域归位——
  - **claim**（新域）：领取域——`localtask.claim` / `localtask.wait` / `localtask.preview`
    三个 action + `get.ts` / `wait.ts`（阻塞窗口）/ `params.ts` / `panel-escort.ts` /
    `waitgoal-config.ts`（持续 get 配置）
  - **delivery**（新域）：交付域——`host.ts`（宿主取数）/ `assemble.ts`（组装核，原
    `promptplug/delivery.ts`）/ 附件四件 / 组上下文 / 人读排版 / 预览
  - **goals**（新域）：目标域——三族目标插件（timegoal / taskgoal / blockgoal）+ 存储与
    运行时 + `timegoal` CLI 命令族
  - **localtask**：保持队列本体语义，吸收派任务编排（`add.ts` / `update.ts` /
    `group-store.ts` / `support.ts`）；**claim / wait / preview 三个 action 迁出**
  - **promptplug**：回归纯引擎（八段插件 / 注册表 / 模板存储 / 渲染），不再 import 其他模块
- **引擎门删除**（#237）：`tasktool/facade/`（submit / get / wait 三门）+ 消费钩子
  （`plugins/runtime.ts` 的 `runGetHooks` / `plugins/waitgoal.ts` 的 pull-poll）一并删除——
  它们无 CLI 无 HTTP、只有测试在用；**领取的唯一入口收敛为 `localtask.claim`**。
  冻结布局治理文档（`core/workflow/layout.ts` / `edges.ts`）同步删除。
- **对外零感知**：CLI 路径、HTTP 路由、action id、交付渲染字节（golden）四样全部未变——
  契约指纹 `f132179e14f836c8` 不变，golden 基线零改动；本次只动「文件住在哪」。
- 手册校准：dev-nxkv 的 A02 / A03 / A08 / B01 / B03 路径与模块名同步到新结构。

## [0.65.2] - 2026-11-19 getloop 残留预渲染链清理（#230 审计）

### Changed

- **getloop 段模板清理**（#230，审计裁决「没删干净的残留」）：#182 下线仓库级 template
  口子时，`getLoopInstruction → getLoopTpl → loopText Supply → data.getloop.text` 这条
  预渲染管道没拆——预渲染上下文缺 `getloop` 键，产出的 `text` 是残缺副本（分钟子句被
  丢），插件内置模板也从不消费它；同一段文案存在三份（两个别名常量 + BUILTIN）。
  已整条删除：getloop 插件改收 `enabled` 开关 Supply，`dataSchema` 去掉 `text` 字段
  （变量目录与 `prompt.registry` 同步收窄），文案唯一真相 = 插件内置模板。
  **交付渲染输出逐字节不变**（golden 仅 ctx 基线重生成，`.txt` 正文基线零变化）。
- 契约与 Dart 包按流程重新生成（`pnpm gen:dart`，变量目录变化同步）。

### Removed

- `tasktool/plugins/waitgoal-config.ts` 的 `DEFAULT_GETLOOP_INSTRUCTION` /
  `DEFAULT_GET_LOOP_TEMPLATE` 常量与 `getLoopInstruction()`（随预渲染链一并删除；
  外部取文案请读 getloop 插件类内置模板）。

## [0.65.1] - 2026-11-19 交付组装收编 promptplug（#227 重构）

### Changed

- **交付组装收编 promptplug**（#227）：`buildTaskDelivery` 的组装下半段（seed 构造 /
  平面扩展键保护 / getloop 预渲染 / get+check+done 三链合并 / coversBody 判定）从
  `tasktool/wait.ts` 收编为 `promptplug/delivery.ts` 的 `assembleDelivery()`；宿主取数
  （附件标注 / timegoal 起表 / 组上下文 / 队列余量）留在新文件 `tasktool/delivery.ts`，
  `wait.ts` 只剩阻塞编排（跨进程轮询 / goal 到点收尾 / 面板随行）。边界从此可查：
  **promptplug 管模板正文 + 变量 + 组装 + 渲染，tasktool 管取数 + 阻塞**。
  交付输出**逐字节不变**（prompt-golden 等 1106 项单测 + smoke 96/96 全绿钉住）。
- **任务级 timegoal 提示词模板归位**（#227）：`goal-template.ts` 从 `tasktool/plugins/`
  迁为 `promptplug/plugins/goal-prompt.ts`——模板正文归提示词模板体系；领取路径
  （taskgoal-store）与 check 路径（timegoal-task-store）改从 promptplug 取用，
  依赖方向单一（tasktool → promptplug），不再依赖「模板夹在两个互相 import 的
  store 之间」来防环。

## [0.65.0] - 2026-11-19 提示词三段化 / 段模板管理 / check 历史警告

### Added

- **提示词段模板管理**（#161）：设置页「提示词模板」每段可**复制出多条模板、启用哪条自己挑、
  就地编辑、删除、一键回出厂**（出厂 builtin 仍在代码里，永远可回）；
  保存前按该段变量白名单校验，引用了不存在变量的模板会被拒收。
  新增 `prompt.template.save / activate / delete`（HTTP + CLI）。
- **check 历史进变量域**（#161）：时间目标的段模板新增 `goal.checks`（检查流水列表，
  `{{#each goal.checks}}` 遍历：时刻 / 当时进度 / 那轮现状）与 `goal.sinceLastCheckSec`
  （距上次检查秒数）。
- **10 分钟重复检查严重警告**（#161）：check 段与 done 段在「两次检查间隔 <10 分钟」时
  输出严重警告——防 AI 死胡同原地打转甚至 sleep 空转，要求派 sub agent 换全新切入角度
  拿新产出；首次检查不触发。
- **仓库管理页「所在组」列**（#162）：main / default 视图的仓库表显示每个仓库属于哪些组
  （组 chip 点击直接跳到该组分支）；分组视图不显示。
- **仓库页记住分支选择**（#158）：切到某个组分支后重开面板仍停在该分支（localStorage，
  所选组被删时自动回落）。

### Changed

- **timegoal 提示词三段化**（#161）：get 一段（启动介绍）/ check 一段（进度 + 每轮检查提醒，
  原 timecheck 壳 + goalhint 进度行合并）/ done 一段（完成门禁）——出厂指令正文完整写在
  段模板里（所见即所得）；`nx-kv timegoal check` 的「本轮提示词」从硬编码改为**走 check 链
  实时渲染**，与 get 交付同源，设置页改段模板两处同时生效。
- `goals.prompt` 只存用户自定义（`timegoal set/update --prompt`）；出厂原文视为未自定义，
  段模板编辑对旧任务同样生效。

### Fixed

- **带槽位模板创建时「直接提交」不生效**（#156）：提交意图的 key 两端不一致（存裸草稿 id、
  取 docId），自动提交从未触发——「直接提交」退化成「进入编辑页」。修复后点「直接提交」
  自动落库为待领取任务并跳到任务页。

## [0.64.0] - 2026-11-18 模板插槽修复 / 幽灵目录可视化 / 变量目录带含义

### Added

- **`localtask prune --missing-dir`**（#155）：显式清理「工作目录已不存在且没有待领任务」的主题
  （删掉的临时目录 / 测试残留；外接盘未挂载也会命中，所以默认关闭、必须显式开，`--dry-run` 可预演）。
- **设置页变量目录显示含义**：提示词模板的「可使用变量」从光秃秃的键名升级为
  「`repo.name` 项目名（登记名；未填时回落 key）」——含义由插件 schema 的 `.describe()`
  单一来源驱动，90+ 个变量（含数组元素内字段）自动带说明，前端零手写表；
  过长截断、悬停看完整。

### Changed

- **任务页头部标注幽灵目录**（#155）：主题的工作目录被删 / 盘未挂载时，路径旁显示
  「· 目录已不存在」（任务本身还在，只是不再有对应目录）。
- **群组页「新建」入口与目录页对齐**：按钮文案「＋ 新建页」、主按钮样式、
  下拉兜底项与空态提示统一（以 repo 为准）。

### Fixed

- **带槽位模板创建时不进参数填写页**（#153，两层根因）：
  ① 库里的内置模板正文是旧编辑器「渲染后保存」的产物——`{{content}}` 早被替换成
  提示文字，检出 0 个槽位就直接进草稿；出厂正文自愈新增判据：内置行整行没有插槽、
  但还留着出厂提示文字 → 以出厂正文 + 默认值恢复（用户手写的正文照旧不动）。
  ② 面板路由比较只看 view/key/task，`#/templates` → `#/templates/fill/<id>` 三者相同
  被判「没变」→ 新路由被丢弃；改为全字段比较（mode/id/topic/scope/repoKey/boardKey）。
- **段的产出不再能覆盖任务本体**：交付编排里 seed（任务 id / 时间目标）优先于段的
  `buildData`，防止身份字段被某一段改写。

## [0.63.0] - 2026-11-17 文档主篇 / 全局检索 / 模板插槽三块收口（#144–#147、#217、#218）

### Added

- **文档列表「⋯ → 设为主篇」**（#144）：面板行尾菜单可以直接把某一篇设成宿主的**主篇**，
  主篇行多一枚绿色「主篇」标签（以前只有标题颜色不同，看不出谁是主篇）。
  新增 `docs.main`（CLI `nx-kv docs main --repo|--board --ref`，HTTP `POST /api/docs/main`）：
  语义是**换位**——目标从附加篇摘出、**原主篇退回附加篇**，两边都不丢归属；
  目标没绑在这个宿主上直接报错，重复设同一篇幂等。
  （老的 `docs bind` 只换指针、不动附加篇：目标本来在附加篇会出现「同一篇两份」，
  原主篇则失去归属、3 天后被孤儿清理——面板因此不走那条。）
- **任务模板成为独立列表页**（#217）：侧边栏新增「任务模板」入口，`#/templates` 是真正的
  列表页（设置页的「任务模板」tab 下线）；每张模板卡可「预览」渲染结果
  （没值的槽位显示成〔槽位名〕）。
- **模板骨架只读 + 插槽可编辑**（#217/#218）：模板正文里含插槽的段落，在用它建出的任务里
  **只读**、插槽块可编辑（`template-locks.ts` 纯派生下标集合，零数据迁移）；
  模板身份写进任务正文 frontmatter `template:<id>`；插槽统一一个名字 **`{{content}}`**
  （可写多次共用同值），出厂模板正文自愈成 `{{content}}` 版（旧编辑器渲染后写回的产物，
  下次开库恢复；差一个字都不动）。
- **分组选择器底部「＋ 新建分组」**（#145）：弹窗问名字即建组并切过去，不用再绕「分组管理」。

### Changed

- **仓库页文案统一「分组」**（#145）：界面上一律「分组」，「分支」只是当初的比喻；
  同时删掉选择器底部与分组信息条里的解释文字（一行只留必要信息）。
- **搜索框上移到分组信息条 + 检索改成全局**（#146）：搜索框与分组名同行（不再跟着区块按钮走），
  有词时区块按钮让位给「搜索结果」页——`仓库 N · 参考仓库 M · 文档 K` + 三段各一张表
  （同样的行与动作，不是只读视图），一键清除回到原视图。
- **文档列表行尾只留一个 ⋯**（#147）：原来那个红色 ×（移出）也收进菜单，与
  「设为主篇 / 复制 refId」并列，hint 写明「只解除归属，文档本身不删」。
- **md 窄列排版补齐紧凑档**：编辑列被挤到 ~640px 以下时标题、块距、代码块按档收紧
  （宽栏排版零变化）。

## [0.62.1] - 2026-11-16 仓库页第二轮：计数去重、按钮收拢进 ⋯、行内补图标（#143）

### Changed

- **重复的计数去掉**：分支信息条不再报「N 仓库 · M 参考 · K 文档」——区块按钮上已经各报
  一次，两处都写只会让人怀疑数字对不上；
- **重复的文档入口去掉**：区块条上的「组文档在右侧」删除，只保留分支条上带数字的
  「文档 N →」（同一个动作只留一个入口）；
- **分支条按钮收拢成「一个主操作 + ⋯ 菜单」**：
  - 组分支：主操作 `文档 N →`，⋯ 里是 `添加成员 / 刷新状态 / 分组管理`；
  - main / default：主操作 `刷新状态`，⋯ 里是 `分组管理 / 参考仓库管理 / 导入导出`；
  - 复用面板已有的 `RowMenu`（`components/popup`），并给它加了 **每项图标 + 悬浮提示**
    （图标说类别、文字说动作，不再只给一个图标让人猜）；
- **行内动作补 SVG 图标**：编辑 / 打开 / 删除 / 移出本组 / 绑定… 都带上对应图标
  （仓库表与参考仓库表同步）；
- **修掉每行底部的横向滑块**：`styles-v2/views.css` 里 #152 那条「不换行 + 行内横向滚动」
  在按钮补图标后彻底放不下，改成**允许换行 + 不横向滚动**，操作列宽由表头定死 322px。

## [0.62.0] - 2026-11-16 仓库管理页重构：组 = 分支，三块横向切换（#143）

### Changed

- **仓库管理页按「分支 × 区块」重排**（用户口径：「完全把 group 作为分支概念，原生本地
  开发 repo 作为主分支」「把参考仓库和文档全部融合进，主分支就是全部」）：
  - **分支下拉**（照 GitHub / GitLab 的 branch 选择器）：标题右侧「⑂ main ▾」，点开是
    带**筛选框**的分支清单——`main`（全部）→ 各组（= 分支）→ `default`（未归组的落点），
    每行报这一支的仓库数，当前分支打勾；
  - **`default` 是前端虚拟分支**：不写库、不建组，只表达「未分组」这个视图；
  - **三个独立区块横向切换**：`仓库 / 参考仓库 / 文档`，计数长在按钮上，右侧统一搜索框
    （切区块保留关键词）；
  - **组分支没有文档区块**：分支条上直接给「文档 N →」，点了打开右侧栏「<组> · 文档列表」
    并提示「在右侧看」——组的文档本来就收敛在那里；
  - **main 的文档区块装「全部文档」**：含没有主篇、也没绑宿主的 ref（右侧栏按宿主收敛，
    这类文档在那边看不见），归属列用徽章列出「仓 / 参考 / 组 / 组内」并支持点击跳宿主，
    行内可删除；
  - **仓库表删掉「分组」列**：组已经是「分支」这个全局维度，再摆一列只是重复上下文；
    组分支里改为在仓库名下方显示**组内描述**，并多一枚「移出本组」（只摘这一支的归属）；
  - **参考仓库从弹窗提升为与仓库同构的区块**：同样的表头、同样的搜索，`main` 与组两个
    视角口径一致（组视角第三列换成组内描述）；克隆 / 存储根 / 批量检查仍在「参考仓库
    管理」面板里；
  - 新增一套**内联 SVG 图标**（分支 / 仓库 / 参考仓库 / 文档 / 搜索 / 同步 / 打开 / 摘除…），
    替掉原来靠文字和 emoji 表达的地方。

### Removed

- `page/repos/filters-bar.tsx`（旧筛选条）、`page/repos/doc-search-modal.tsx`（旧文档检索
  弹窗，其「删除文档」能力并入文档区块的行内动作）、`page/repos/board-refs.tsx`（组参考
  区块，内容被参考仓库区块 + 分支信息条覆盖）：三者的能力全部并入新骨架，文件删除。

### Added

- `tests/unit/repos-branch-rows.test.mjs`（8 条）：分支清单顺序（main → 各组 → default）、
  计数只算 present 成员、`main` = 全部 / 组 = 按 key 认成员 / `default` = 未归组、
  关键词同时命中仓库字段与它自己的文档标题、参考仓库三视角（main / 组 / default）与
  名称·远程地址检索。
- 分支计算提成纯函数（`use-repos-derive.ts` 的 `branchOptions` / `branchRepoRows` /
  `branchRefRows`），页面只做装配——页面本身从 573 行降到 564 行，逻辑可单测。

## [0.61.0] - 2026-11-16 正文里的 HTTP 链接自动识别为可点外链（#142）

### Added

- **文档 / 任务正文里的 `http(s)` 地址不再是「裸文本」**——用户在面板里看到的每一条
  网址，现在都是可点链接，点开在新标签打开（`target="_blank"` + `rel="noopener noreferrer"`）：
  - **裸 URL 自动识别**：`见 https://example.com/a?b=1 这篇` 里的地址自己变成链接；
    句末的 `. , ; : ! ?` 与中文标点不算地址的一部分（`https://x.com/a。` 的句号留在链接外）；
  - **markdown 语法**：`[文本](https://…)` 用方括号里的文本当显示名（以前这一整串原样显示）；
  - **覆盖面**：标题 / 列表 / 引用 / callout / 表格之外的段落全走同一条 `inline()`，
    文档页、任务页正文、完成总结、模板预览都是同一份渲染器；
  - **不误伤**：行内 `code` 与 fenced code 里的 URL 保持纯文本（命令示例不能被点走），
    已经在 `<a>` 里的地址不重复包一层，相对路径 / `ftp:` / `nxkv://` 内链口径不变；
  - 地址里的引号与尖括号仍是转义后的（`&quot;` 等），逃不出属性。

## [0.60.0] - 2026-11-16 去掉「分类标签」这个无效概念（tag 整个退役）

### Removed

- **「分类标签」（`--tag qa` 那一套）从整个应用里删掉**——用户判断：「tag 又是什么参数呀
  是不是压根 web 里面没有这个」「在整个应用里把 tag 这个概念去掉 移除无效概念」。
  它在整个应用里**没有落点**：面板没有编辑入口、检索几乎不用，却让宿主 ext、
  `ref_bindings` 索引、API 形状、CLI 输出到处背着一个字段。
  - **存储版本 12**：`ALTER TABLE ref_bindings DROP COLUMN tag`（纯 DDL）；
    宿主 ext 的 `docLinks[].tag` 不再被读写（盘上旧数据保留但忽略）；
  - **接口**：`docs link` / `repo doc add` 的 `--tag` 入参删除；附件注解只剩 `note`
    （一句话说明——那是有用的，不在删除范围）；
  - **视图与输出**：文档绑定视图、知识索引、仓库文档列表、组文档集、`docs link` /
    `repo doc list` / `repo knowledge` 的 CLI 输出里的 `[tag]` chip 全部去掉；
  - **前端**：API 形状去掉 `tag` 字段，仓库页检索不再按 tag 匹配；
  - **导出/导入**：附件注解只带 `note`；旧 JSON 里的 `tag` 按 note 读入（不引入新概念）。

### Changed

- **关系描述文档的定位改回「desc 就在 ref 上」**（用户追问：「link_notes？ desc 不是直接在
  ref 上吗 描述关系干什么」——原来的 `link-note:<关系 key>` 定位器其实就是把分类标签
  当成了索引，属于绕远路）：
  - 同一组 / 同一仓库与参考仓库的关系 → 该参考仓库文档列表里 **desc 等于
    「在组「X」里参考什么」/「在仓库「Y」里参考什么」**的那一篇；
  - 重复写只是改内容，不新增；留空 = 删掉那篇；
  - 定位实现落在 `src/modules/repos/ref-note-doc.ts`（desc 由系统生成，用户可在面板改）；
  - 因此**不需要**任何「关系 → 文档」的索引表——关系本身在 `group_refs` / `ext_linked` 上，
    描述在文档里，两者靠「宿主 + desc」对上。

### Fixed

- 历史迁移 `v8-data.ts`（v7 → v8 的数据搬运）在**当前** schema 上跑（legacy JSON 导入会这样）
  时不再撞上已删除的 `tag` 列：按列是否存在裁剪，真升级路径行为一字不变。
- `localtask` / `docs` 等模块的迁移映射表与孤儿 GC 用例随新版本号更新。

## [0.59.0] - 2026-11-16 孤儿 ref 到期清理（3 天 TTL）+ 软删留痕

> 这一版的 schema v11 与孤儿清理由**并行会话**完成（同一工作树），本会话代为校准门禁并发布。

### Added

- **孤儿 ref 自动回收**（用户要求：「孤儿满 3 天后自动删除，删除前可看清单、删除后可审计」）：
  - **孤儿定义**：`deleted_at IS NULL` 且 `ref_bindings` 里没有任何一行的 ref（不看 `state`）；
  - `refs.orphan_since`：失绑起算时间（毫秒，0 = 未计时）——由「有归属」变「无归属」时写入，
    **重建索引不刷新已在计时的孤儿**（否则每次 `syncRefIndex` 都把倒计时重置，永远到期不了）；
  - `ref_gc_log`：清理的**不可变留痕**（ref_id / desc / origin / body_bytes / unbound_at /
    deleted_at / ttl_days / reason / source / snapshot）；
  - 到期清理为**软删**（`refs.deleted_at`，`ref_bodies` 保留），可回滚；
    **只清空正文的孤儿**，有正文的到期孤儿只列清单、不自动删；
  - 新增设置项 `app.orphanTtlDays`（默认 3 天）、CLI / HTTP `docs orphans`（看清单）、
    `docs orphans purge`（执行清理）、serve 每小时例行维护、设置面板「文档清理」分区。
- **存储版本 11**：`src/core/db/migrations/v11.sql`（纯 DDL）+ `v11-data.ts`（存量孤儿起算时间回填）；
  存量孤儿在升级时统一从迁移时刻起算，保证升级后仍有完整 TTL 缓冲；回填不改 `updated_at`
  （避免打乱文档列表的最近更新排序）。
- 决策见 `docs/decisions/2026-11-15-orphan-ref-gc.md`，版本说明见
  `docs/decisions/versions/2026-11-15-v11.md`。

## [0.58.0] - 2026-11-16 新建任务模板只留一条内置「ref 生成」；旧内置下线（#137）

### Changed

- **新建任务的内置模板只剩一条「ref 生成」**（用户原话：「现在的内置的任务模板真是毫无价值
  删除当前内置 编写一个新的内置 ref生成」）——它的正文是一份**零知识起步的 SOP**，
  agent 照着走就能把「一轮问答」归档进仓库的文档列表：
  1. 先摸清仓库（`repo list` / `docs list` / `docs get` / `localtask show`，只读）；
  2. 初始化：建一篇 ref（`docs ref add --owner repo --repo <key> --desc "<一句话短描述>"`），
     **desc 与标题都要给**（desc = 列表里的定位标签；标题 = 正文第一行的 `# <标题>`）；
  3. 回答问题，再把问答写进那篇 ref（`docs set --ref <refId> --body-file <文件>`——
     **长文本走文件**，不受命令行长度限制）；
  4. 收尾（`localtask done --id <id> --cwd "<项目目录>" --summary "<… + refId>"`），
     必须报告 refId：用户能在「<仓库名> · 文档列表」里看到这一轮。
- **旧的五条内置空骨架（默认模板 / 缺陷修复 / 功能开发 / 调研任务 / 文档修订）下线**：
  改 seed 清单 + 开库时对 builtin 行**软删**（`deleted_at`）——用户自己复制/新建的条目
  （`builtin=0`）一律不动；先下线再插入，新内置才拿得到「新建任务」的默认位。
- **出厂正文只有一份**：删掉 `NEWTASK_BODY` / `NEWTASK_VARS`（后端）与
  `NEW_TEMPLATE` / `NEW_TEMPLATE_VALUES`（前端 md-parse）——前端不再自带第二份副本，
  模板正文直接按模板自己声明的 `values` 渲染（旧模板的 `{{槽位}}` 仍渲染成文字，不留标记）。
- 内置 skill：A03 补「把一轮问答归档成一篇」流程（含 desc/标题要求与「别重复挂」提醒）。

### Verified

- 端到端实跑（隔离库）：用「ref 生成」模板正文建任务 → 领取（交付里带 SOP 正文）→
  `docs list` 确认零知识起点 → `docs ref add` → `docs set --body-file` 写入 10KB 正文 →
  `localtask done` → 仓库文档列表里出现这一轮（`docs bindings --host` / `repo doc list` 可见）。
- 面板实测（真实 Chrome/CDP）：设置 → 任务模板只剩「ref 生成（内置）」+ 用户自己的「main（默认）」，
  旧五条内置已消失（截图 temp/nxkv-137-templates.png）。
- 单测新增 `tests/unit/seed-templates-ref.test.mjs`（新库只剩一条且是默认 / 内置正文含四步与关键命令 /
  老库旧内置被软删而用户条目不动）；`template-render.test.mjs` 改成断言唯一的出厂文本。

## [0.57.2] - 2026-11-15 A02 讲透整个提示词模板体系 + 规范扩展方法与检查点（#136 第 1 轮）

### Changed

- **`A02-提示词模板与扩展.md` 重写**（验收反馈：「A02 讲解整个提示词模板模板体系和扩展方法呀」）：
  - **讲透整套体系**（原来只覆盖了「怎么加一条上下文知识」）：
    交付提示词的五个环节（取数 → 投影 ctx → 选生效模板 → 渲染 → 包标签）、
    **七个部件各管一段**（区块定义 `BLOCK_DEFS` / 模板条目 `lt.blockTemplates` / 生效条目解析 /
    ctx / 渲染 `composeSystemBlocks` / 引擎 `instruction-template` / 设置面板），
    以及八个交付段各自的含义与出现条件；
  - **规范的扩展方法**：三种动作（给已有区块加变量 / 加新区块 / 加一条模板条目），
    每种都有「落点表 + 步骤 + 该步的检查点」；
  - **检查点清单**（8 条，逐条带判据与验证命令）：模板语法、变量解析、空数据闸门、
    老交付逐字对比、坏模板回落不炸队列、参数表同步、门禁、说明书；
  - 现状体检保留并补上「区块定义与 ctx 装配分离」「变量写错静默变空」两条的处置建议。

### Added

- **自动检查点** `tests/unit/prompt-block-params.test.mjs`：拿共享层的 `BLOCK_DEFS` 对前端的
  变量速查表 `BLOCK_PARAMS` 逐项核对——**每个区块都要有变量表**（漏同步会被拦）、
  **表里不能有已删区块**（删块要清表）、变量名必须是点号路径形态（便于与 ctx 契约对账）。
  A02 的检查点第 6 条与 `A06-改提示词交付.md` 都指向它。

## [0.57.1] - 2026-11-15 dev skill 重排：A 序列 = 标准 SOP，B 序列 = 相关知识（#135）

### Changed

- **dev-nxkv 的两个序列按新口径重排**（此前是 R 需求原型 + P 原语）：
  - **A 序列 = 标准 SOP**（照着做）：`A01-加一种附件类型` / `A02-领取任务与扩展上下文`（新写）/
    `A03-加或改命令与业务规则` / `A04-改面板交互` / `A05-加面板页面` / `A06-改提示词交付` /
    `A07-发版` / `A08-排障与定位` / `A09-查库与改数据` / `A10-改编排闸门` / `A11-校准skill`；
  - **B 序列 = 相关知识与特殊规则**（可查的表 + grep 关键字，不贴无意义的代码量）：
    `B01-概念与寻址`（新写）/ `B02-命令与接口契约` / `B03-提示词模板与上下文`（新写）/
    `B04-存储与迁移` / `B05-前端面板地图` / `B06-测试与夹具`（新写）/ `B07-契约与生成` /
    `B08-交付门禁与红线`；
  - SKILL.md 改为「A 序列照着做，B 序列查知识」的路由，frontmatter 触发词同步。
- **A02 是新写的核心 SOP**：领一条并读懂交付（`get` 的关键指令：`--timeout` 是**秒**、
  `--param` 进 ctx、默认输出即交付原文），以及**如何规范扩展一条任务的上下文知识**：
  先判定「事实 → 文档 / 规则 → 区块 / 运行时状态 → 插件 / 一次性要求 → 任务正文」，
  再按落点走 B1（写文档）/ B2（加区块：ctx 字段 + 模板 + 变量表两处同步）/ B3（插件）。
- **A02 内含一次项目现状体检**（写它之前查的）：交付 ctx 的装配分散在 4 处
  （`wait.ts` / `delivery-template.ts` / `attach-template.ts` / `plugins/`）、变量知识化两处手写
  （模板 `vars_schema` + 前端 `BLOCK_PARAMS`）、区块定义与 ctx 装配分离、模板变量写错**静默渲染成空**。
  据此定了四条可优化项与「新的上下文代码集中在 `src/modules/tasktool/` 下的 context 目录」这条约定。

### Fixed

- **skill 门禁按新口径收紧**（`scripts/check-skill-sop.mjs`）：文件名约定改 `<A|B><两位序号>-<动作>.md`；
  **A 序列**必须四段骨架（前置 / 动作 / 自检 / 失败分支）+ 至少一条可执行命令；
  **B 序列**必须至少一张表 + 至少一条 grep / 命令线索（否则判「这不是知识，是散文」）。
  门禁输出：19 条骨架完整、68 处路径存在、23 条命令可解析。

## [0.57.0] - 2026-11-15 绑定描述完全归档到文档列表；面板去掉描述弹窗与「写描述」按钮（#134）

### Changed

- **绑定描述（组 ↔ 参考仓库 / 开发仓库 ↔ 参考仓库）= 参考仓库上的一篇文档**：
  - 描述**完全归档**到右侧栏的「<参考仓库名> · 文档列表」，定位靠
    `ref_bindings.tag = link-note:<关系 key>`——同一组 / 同一仓库重复写 = 改同一篇，
    不新增；`--note ""` = 清除（删掉那篇文档）；
  - `repo ref note` 的返回多出 `refId` / `docId`，CLI 会告诉你「文档在它的文档列表里」；
  - 面板上**没有**「组级绑定描述」弹窗，也没有「写描述」按钮：组页参考仓库行与
    参考仓库面板里的描述入口整块删除，写描述就在文档列表里写；
  - 关系边上留一份**冗余副本**（导出/导入要带走描述，备份不能丢），真身是文档；
    只读展示（面板 chip、交付上下文的 `group.refRepos[].note`）取自文档。
- **前端清理**：删掉 `LinkNoteModal` 组件与两个入口、`page/repos/api.ts` 的 `refNote`
  与 `refs/api.ts` 的 `setRefNote` 包装、失效的 `.rp-ref-note-chip` /
  `.rp-link-chip-note-btn` 样式。
- **模块拆分**：`repos/ref.ts`（绑定描述的校验 + 落库）独立到 `repos/link-note.ts`
  （docs 域的落点实现独立到 `docs/link-note.ts`）；`repos/ref.ts` 649 行，
  仍在行数门禁之下。

### Added

- 单测 `tests/unit/link-note-doc.test.mjs`：写描述 → 参考仓库文档列表多一篇（tag 定位、
  desc 写明是哪条关系）／重复写改同一篇／留空清除／组级与仓库级各一篇／未绑定显式报错。

### 验证

- 全量单测与 lint / typecheck / build / 冒烟全过；`check-skill-sop` 与
  `skill-cli-accurate` 全绿（内置 skill 的 A03 / A04 / B02 已同步新口径）。
- 实机（隔离库）：`repo ref note --id <参考仓库key> --board <组id> --note "…"` →
  `docs bindings --host <参考仓库key>` 立刻能看到那篇（`hostKind=ref`、
  `tag=link-note:board/<组>`、desc=「在组「<组名>」里参考什么」）；再写一次同一篇；
  留空清除后条目消失。

## [0.56.2] - 2026-11-15 dev skill 按需求原型重排（R 需求 10 条 + P 原语 5 条）

### Changed

- **dev-nxkv 的组织轴从「架构层」换成「需求原型」**：按层拆（A 表结构 / B server / C 前端 /
  D 跨层）命中率太低——需求天然跨层，一张任务单要拼 3~4 条 SOP，每条只相关 30%
  （A03「A 牵头实为 ABC」就是层分类装不下跨层需求的自证）：
  - **R01~R10 需求原型做唯一入口**：加资源类型 / 加改命令与业务规则 / 改面板交互 /
    加面板页面 / 改提示词交付 / 发版 / 排障定位 / 查库改数据 / 改编排闸门 / 校准本手册，
    命中一条端到端走完；SKILL.md 第 0 步从「判层」改为「判需求原型」；
  - **P01~P05 原语单点维护**（被引用、不是入口）：迁移与决策 / action 形态与事务 /
    契约生成 / 面板探针 / 交付门禁与提交——R 引用 P 不复制，防膨胀回知识库；
  - **补上两个真空**：R06 发版（近 200 commit 里 release ×23 是最高频 chore，此前零覆盖，
    现含定级规则、契约重生成、对外四处收口、CI 发布与失败分支）、R03 面板交互
    （panel+web+ui 是最高频需求类型，探针实测从「可选」升为强制环节）；
  - D01+D03 合并为 R07 排障与定位（本就是一条链的前后两段，现作为现象分诊台统一收口）；
  - `scripts/check-skill-sop.mjs` 门禁同步：序列 ∈ R/P 且各至少一条；四段骨架、
    路由↔文件、路径与命令真实性检查原样沿用（lint 全绿：15 条骨架完整、53 处路径存在、
    18 条命令可解析）。

### Fixed

- 代码生成物内容没变就不落盘：修掉「跑一次测试刷新二十个 mtime」的噪音（0.56.1 之后
  进主干但未发版的 `fix(gen)`，随本版一并带出）。

## [0.56.1] - 2026-11-15 dev skill：新增「加一种附件类型」SOP

### Added

- **`.claude/skills/dev-nxkv/references/A03-加附件类型.md`**（dev skill 的 A 序列新增第 3 条 SOP，
  `SKILL.md` 的 A 场景表与 frontmatter 触发词同步登记）：
  - 把手写「加一种附件类型」的完整链路沉淀成可照做的动作序列：
    **A 库（迁移）→ B 资源登记 + 提示词模板（序列化 + 知识化）→ C 附件区（前端）→ 说明书与测试**；
  - 库层：决策文件固定字段（`date/status/decision/tables/drops/producers/consumers/migration`）、
    `v<N+1>.sql` 的 12-step 重建（扩 CHECK 必须重建）、`DIRECT_EDGES` / `VERSION_NOTES` 登记、
    `CURRENT_SCHEMA_VERSION` 与版本注释、版本说明文件；
  - 模板层：登记函数（规范化 / 稳定 id / 幂等 / `ensure`）、正文引用解析（`nxkv://<kind>/<id>`）
    与分派、视图模型（`KIND_LABEL` / `usage` / `cmd`）、模板 ctx 序列化（专属子对象）、
    默认模板 `{{#if <kind>}}` 分支、**知识化**（设置面板模板变量表新增分组）；
  - 附件区：`AttachAllow` 来源档、徽标显示名、请求体字段名、`normAttachment` 的 href
    （路径指针类留空）、弹窗入口、条目展示与徽标样式；
  - 自检清单按层给判据（迁移不丢数据 / 登记幂等 / 提示词给到关键值 / 变量表可查 /
    附件区无假链接 / 老类型没回归）、失败分支表、反模式、**总结反思**；
  - 判层表先分清「新类型要不要迁移」：只是字节→`file`、库内实体→`task`/`ref`、
    链接→`url`，这些**不必动 schema**。
- dev skill 门禁随之扩容：13 条 SOP 骨架完整、55 处路径存在、20 条命令可解析。

## [0.56.0] - 2026-11-15 新建按钮的两级命中区补上明显分割（#204 第 2 轮）

### Changed

- **「＋ 新建任务 ▾」的分割一眼可见**（#161 拆了命中区，但视觉上仍是一颗整钮）：
  参照 Notion「New ▾」拆分钮，箭头区从「浮在文字旁的 17px 小方块」改成**贴满按钮右侧
  整段高度的独立色块**——左缘一条半透明白竖线（`rgba(255,255,255,.32)`）做分割，
  右缘圆角随按钮；hover/展开态用浅白叠加（深底按钮上原来的深色 hover 完全不可见）；
  箭头的 rotate 只作用在图标上，整段不再带 transform（否则布局会转歪）。
- 行为不变：主区点击 = 按默认模板直接新建；箭头区点击 = 模板下拉。
  group 页与 dir 页（landing）同一套样式（`styles/repos.css` 的 `.rp-newtask-caret`）。

### 验证

- Playwright 探针（隔离库，temp/probe-204）：组页与目录页断言全过——
  caret 高度 = 按钮高度（28px，贴满整段）、右缘对齐、左缘 1px 竖线、
  hover 背景 `rgba(255,255,255,.14)`、下拉可开（展开态 `.2`）、
  主区点击进草稿（`?task=draft-N`）、零页面错误；截图人工复核分割清晰。
- `pnpm lint` 通过；纯 CSS 改动，typecheck / unit 不受影响。

## [0.55.3] - 2026-11-14 「添加附件」面板补上文件夹支持（#133）

### Added

- **面板能挂文件夹了**（后端早就有 `kind=folder`，缺的是面板入口）：
  - 任务页 / 文档页 →「添加附件」弹窗 → 新增一行「**添加文件夹（本机绝对路径，如 D:\repos\ref）**」
    输入框 + 「添加」按钮，填完进待确认清单 →「确认添加」即登记一个文件夹附件；
  - 浏览器拿不到目录的**绝对路径**（File API 只给相对路径），所以面板用**路径输入框**
    而不是目录选择器：填相对路径会提示「会按服务端工作目录解析，建议写绝对路径」；
  - 附件区里文件夹条目显示「**文件夹**」徽标 + 目录名 + **绝对路径**（mdfile 的同款口径），
    目录已不在时标「· 目录已不在」；
  - 任务页 / 文档页两侧都通（`allow.folder`），`@` 附件选择器复用同一个弹窗。

### Changed

- **前端附件口径**：`AttachAllow` 增 `folder` 档；`attachBodyOf` 对 `source=folder`
  发 `{ folder, name }`（**不是** `fileId`/`path`——那会被当成文件上传）；
  `badgeOf('folder')` = 「文件夹」；`normAttachment` 给文件夹留空 `href`
  （路径指针没有可打开的 URL，别编一条会 404 的链接）。
- **skill**：A02「随任务带附件」补面板口径（路径输入框，不是目录选择器），
  B02 `localtask attach` 行标注「面板同款」。

### 验证

- 真实 Chrome（CDP）实测：打开任务页 →「添加附件」→ 弹窗里出现文件夹输入框 →
  填 `D:\a_js\js_proj\nx-kv\docs` → 点「添加」→ 待确认清单出现「本地文件夹 … 文件夹」→
  「确认添加」→ 附件区出现「文件夹 docs D:\a_js\js_proj\nx-kv\docs」。
- HTTP 实测：`POST /api/localtasks/attach` 带 `folder` → 返回 `kind=folder`、
  `id=att_folder_*`、`area=area`（noEmbed 不写正文）；清单里带 `absPath`。
- 徽标「文件夹」三字曾在 38px 宽的徽标里折行 → 徽标改 `min-width` + `nowrap`。
- 单测：新增 `tests/unit/attach-folder-panel.test.mjs`（面板请求体字段名 / 徽标 / 不给内容链接）；
  全量单测与 lint / typecheck / build / 冒烟全过。

## [0.55.2] - 2026-11-14 A03 补齐「参考仓库也能构建文档列表」

### Changed

- **内置 skill 的 A03（文档与归属）把参考仓库写成文档列表的一等主题**：
  - 宿主表从「三层」改成「**四类**」：开发仓库 / **参考仓库**（kind=ref）/ 项目组 / 组内仓库，
    并写明参考仓库与开发仓库**只有 kind 差异**（`ext_legacy_type` = `dev` / `ref`）——
    文档宿主、绑定表、宿主 ext 结构全都一样；
  - 新增 **§四「参考仓库也能构建文档列表」**，两条路都写全：
    - 面板侧：仓库管理页 → 顶部筛选选中某个组 → 「『<组名>』的参考仓库」区块 →
      参考仓库行的文档入口 → **右侧栏「<参考仓库名> · 文档列表」**
      （同一套归属筛选器、打开时落在「仓库」档、同一个「＋ 新建」、标题用名字不甩 key、
      新建文档的徽标是「参考 · <名>」）；
    - CLI 侧：`docs ref add --owner repo --repo <参考仓库key>` → `docs bind --repo` /
      `repo doc add --id` → `docs bindings --host <参考仓库key>` → `repo doc list --id`
      → `docs bindings --group <组key>`；
  - 口径要点四条：只有 kind 差异 / `--host` 精确到宿主（不掺组域文档）/ 组视图里参考仓库排在
    最后（组 → 组内仓库 → 成员仓库自己 → 组内参考仓库自己）/ 「组级描述」是**关系**说明不是文档；
  - 陷阱表补 5 条：以为参考仓库只能读不能建列表、把组级描述当文档、用 `docs list` 找某宿主的
    文档、组视图里找不到参考仓库的文档、看不出宿主是 dev 还是 ref（看 `hostKind`）。
- **SKILL.md 路由**：③ 的说明改成「四类宿主（含参考仓库）」，A 序列后加一行指路
  （参考仓库的文档列表 → A03 §四）；A04 里 kind 差异那行也加了指路。

### Fixed

- **skill 准确性守卫认得平台命令**：`nx-kv serve` / `help` / `version` 属于
  `src/runtime/cli.ts` 的 BUILTINS，**不在 ACTIONS 注册表里**——守卫只查注册表，
  于是 skill 里写一句 `nx-kv serve` 就会被误判成「命令不存在」。现在按同样的形状登记这三个
  平台命令（含各自的合法参数），口径与 `scripts/check-skill-sop.mjs` 的 PLATFORM 名单一致。

### 验证

- 现场核对（0.55.1 实机）：`nx-kv docs bindings --host github.com/ccch1mneyyy/dsh-go --json`
  返回该**参考仓库自己**的文档且 `hostKind=ref`；`nx-kv repo doc list --id <同 key>`
  返回主篇（1 篇）——参考仓库的文档列表确实可建可查。
- 单测：`skill-cli-accurate` / `bundled-skill-sop` 全绿；lint（含 check-skill-sop、check-lines）全绿。

## [0.55.1] - 2026-11-14 参考仓库成为文档列表的一等主题（#132 收尾）

### Changed

- **参考仓库和开发仓库在文档列表里完全同构**：
  - 组的「参考仓库」区块里，每个参考仓库现在有**文档入口**（和开发仓库行里的那个一样），
    点开就是右侧栏的「<参考仓库名> · 文档列表」——同一个面板、同一套归属筛选器、同一个「＋ 新建」；
  - 面板标题用**名字**而不是 key（`powertoys · 文档列表`，此前是
    `github.com/microsoft/powertoys · 文档列表`）：打开方把名字随 config 带过来，
    侧栏数据里没有参考仓库时回落到 key 末段；
  - 归属徽标区分宿主：参考仓库的文档标「参考 · xxx」，开发仓库标「仓库 · xxx」；
  - 面板的 `scope` 从 config 真正透传（此前没接上，导致「查看详情」打开的是「全部」档），
    从仓库管理页打开落在精确的「仓库」档——和参考仓库那条路完全一致。
- **组级绑定描述仍留在关系侧**（那是「组 ↔ 参考仓库」这条关系的说明，不是文档），
  编辑它的弹窗保持原样。

### 验证

- 浏览器实测：仓库管理页筛到 quickget 组 → powertoys 的文档入口 → 右侧栏
  「powertoys · 文档列表」＋「＋ 新建」可用（新建的文档带「参考 · powertoys」徽标），
  删除后宿主不留悬空引用；对照开发仓库 nx-kv → 「nx-kv · 文档列表」＋ 筛选器落在「仓库 1」。

## [0.55.0] - 2026-11-14 A 序列重排为 5 个专项场景 + 参考仓库文档同构（#132）

### Changed

- **内置 skill 的 A 序列重排为 5 个专项场景**（原 7 篇按「常见 case」平铺，现按用户给的
  5 个专项场景重组，每篇都补了机制说明、判定分支与「偏差与陷阱」表）：
  - `A01-领取任务` —— 领取闭环（领 → 读 → 干 → 回填 → 按反馈派生下一轮）：get 的机制、
    三种结局、领指定编号、阻塞等待、时间目标、完成回填、reopen 派生、草稿态；
  - `A02-提交任务` —— 把上下文 + 工程知识 + 关键路径写成自包含任务：正文的五要素、
    三种投递路径、**多行/长文本的三种输入方式**、依赖与闸门、随任务带附件；
  - `A03-文档与归属` —— 三层宿主（repo / group / group_repo）与 kind=ref 的参考仓库、
    可绑定的文档列表清单、「用户要一份详细安装说明」时的六段式写法；
  - `A04-仓库与项目组` —— 远程仓库 git 到指定位置（存储根 / clone / 登记）、key 与 remote
    的口径、绑定关系（仓库↔组 / 参考↔组 / 参考↔仓库）、占位修复与导出导入、强制读纪律；
  - `A05-任务链与反馈汇总` —— 一个 topic 下多块任务链怎么看、怎么识别最新更正与验收反馈、
    怎么把结论回写成这个 topic 的 ref。
  - 合并掉的旧篇（A03 完成与重开 / A04 阻塞等待 / A05 附件 / A06 仓库与组 / A07 参考仓库克隆）
    内容全部归入上面 5 篇，没有丢信息。
- **B 序列同步**：B01 补三层宿主与 `kind=ref` 口径、加「场景 → 哪篇 A」路由；B02 补
  `localtask add --file`、`setting get/set`、`docs bindings` 的 `hostKind` 与组内参考仓库口径。

### Added

- **`localtask add --file <文件|->`**：从文件或标准输入读任务正文（多行长文本不必靠引号硬拼，
  Windows 终端尤其容易踩转义坑）；正文与文件都不给会明确报错，不再默默建空任务；
  `--file -` 只在 CLI 下可用（HTTP 误用给明确错误）。
- **参考仓库的文档与开发仓库同构**（#132 产品部分）：
  - 组视图（`docs.bindings --group`）带上**组内参考仓库**自己的文档，排序为
    组 → 组内仓库 → 成员仓库自己 → 组内参考仓库自己；
  - 归属行新增 `hostKind`（`dev` / `ref` / `group`），右侧栏文档列表对参考仓库的文档标「参考」；
  - 修掉删文档留悬空引用：`doc.remove` 现在会清掉宿主 ext 里指向它的主篇/文档集引用
    （口径抽到 `docs/host-scrub.ts`，与 `docs gc` 共用一份）。
- **skill 守卫同步加固**：`skill-cli-accurate` 支持带 flag 的 CLI 变体（如 `repo import --diff`
  是独立 action，原先会误报「不认识 --diff」）；A 序列篇名与顺序被钉死，防止以后又散开。

### 验证

- 单测：新增 `docs-ref-repo`（参考仓库文档宿主 / host 视图 / hostKind / 组视图排序 / 删文档不留悬空引用）
  与 `localtask-add-file`（文件/stdin/空正文/文件不存在）共 9 条；skill 结构与准确性守卫 9 条全过。
- 实机：`localtask add --file`（文件与 stdin 两种）都验过；组视图行数 22 → 23（多出参考仓库 dsh-go 的一篇）。

## [0.54.6] - 2026-11-14 修两处会在 CI 上偶发红的用例（#130 后续）

### Fixed

- **mdfile 台账用例不再依赖行顺序**：`listMdfiles` 按 `updated_at DESC, id` 排序，而
  `updated_at` 是毫秒级——两条登记落在同一毫秒时排序退化成按 id 哈希，「第一行」是谁
  就不确定了（CI 机器快 → 偶发红）。断言改成按 id 查自己那行；失效过滤用例从
  「恰好一行」改成「含自己那行且都标 missing」，前一条用例失败不再连坐后一条。
- **SSE 用例改成等条件而不是等时长**：`watchEvents` 那条原本「睡 200ms 就喂任务」——
  满载时 `waitForTask` 的准备超过 200ms，任务先落地 → 等待被直接回填 → 永远看不到
  `waiting` 事件。现在先等到 `waiting` 快照真的出现再喂任务，等待预算也从 5s 放宽到 30s
  （正常路径不等预算，不影响耗时）。

### 验证

- 全量单测连跑 3 轮（默认并发，与 CI 同）：稳定只剩 1 条 Windows 侧 `node:sqlite`
  ExperimentalWarning 噪音（Linux CI 不受影响）。

## [0.54.5] - 2026-11-14 读交付内容用默认输出，别拿 JSON 解析器读（#130）

### Changed

- **口径写死：交付类命令（`localtask get` / `preview`）的标准动作是默认输出**——
  stdout 就是引擎封装好的 context 原文（提示词块 + 类 XML 区块 + 回执位），原样喂给模型。
  `--json` 只留给**需要结构化字段的查询命令**；用在交付命令上时，instruction 会被转义成一行，
  再套 JSON 解析器读 = 精心封装的上下文全丢。
- **CLI 主动提醒**：交付类命令带 `--json` 时，往 **stderr** 打一句提示（stdout 仍是纯 JSON，
  不影响程序消费）：「instruction 是引擎封装的 context 原文……按原文读用默认输出或 `--xml`」。
  新增 `deliveryJsonHint()` 便于测试。
- **skill 同步改口径**：主文档路由表、A01 领取、A04 阻塞等待都不再用 `--json` 领活；
  B02 的全局约定改成「查询类加 `--json`，交付类用默认输出」；`--xml` 保留给脚本单独取原文。
- `nx-kv help` 的全局 flag 说明补上这句口径。

### Fixed

- **skill 命令守卫的解析器加固**（`skill-cli-accurate`）：改成按字符走，命令后面紧跟
  反引号 / 中文说明（`` `nx-kv localtask get`（默认输出…） ``）时不再把词粘坏误报
  「命令不存在」；命令词仍必须以字母开头（`nx-kv 0.54` 这类版本号不算命令）。

### 验证

- 实机：`preview --json` 的 stdout 仍是合法 JSON、stderr 出现提醒；`--xml` 逐字输出区块；
  `--json --xml` 仍报互斥错误。
- 新增 `cli-delivery-json-hint` 单测 3 条（提示语只对交付数据说 / JSON 确实转义成一行 /
  skill 的标准动作不得带 `--json`）；全量单测 1000/1001（唯一失败仍是 node:sqlite 警告环境噪音）。

## [0.54.4] - 2026-11-14 任务页也能切 plan 态（#131）

### Fixed

- **任务详情页的「更多」菜单补上 plan 入口**：上一版把 plan 开关只放在**目录页**
  （工具区「草稿」批量切换 + 行尾 ⋯ 单条切换），在**任务页（MD 编辑器）里找不到**
  ——用户问「web 里有地方把 task 设成 plan 态吗」时，答案是「得回目录页勾选」。
  现在任务页「更多 → 转为草稿（plan）」一键切，草稿态再点变成「转回待领取」。
- **文案去歧义**：plan 态与 MD 编辑器的「存草稿」（未提交的正文）容易混，plan 项统一
  带 `plan` 字样并附提示「不进队列」；目录页工具区按钮改名「草稿态」。

### 验证

- 浏览器实测：任务页「更多」菜单含「转为草稿（plan）」→ 点击后该任务状态变 `plan`
  （状态栏显示金色虚线「草稿」药丸）；再点「转回待领取」→ 状态回到 `pending`。
- 单测新增 1 条（plan 默认进「更多」、老布局自动补出该项、与「标为完成」同组）；
  全量单测 997/998（唯一失败仍是 node:sqlite 警告环境噪音），typecheck/lint/build/冒烟 96 全过。

## [0.54.3] - 2026-11-14 交付 XML 区块与 --json 的关系（#128）

### Fixed / Added

- **结论**：`--json` 不会丢 XML 区块（`<nx-kv>` 等标签不做实体转义），但会把整段
  `instruction` 序列化成一个 JSON 字符串，换行写成 `\n`；下游若把 stdout 当文本或严格 XML
  解析，区块结构就会退化成一行。
- **新增全局 flag `--xml`**：把交付的 `instruction` **逐字原样**打印（真实换行、标签不变），
  给按文本/XML 读 stdout 的消费方；与 `--json` 互斥（同时给会报明确错误）。
  普通（不带 flag）渲染本来就是原样区块，`--xml` 只是给脚本一个干净的输出通道。
- `nx-kv help` 补上两个全局 flag 的说明；skill A01/B02 写清「用 JSON 解析器读 --json，
  按文本读区块就用 --xml」，准确性守卫把 `--xml` 列为全局 flag。
- 单测覆盖全局 flag 摘取、原样 instruction、JSON 转义对照；实机
  `localtask preview --xml` 输出逐行 XML 区块。

## [0.54.2] - 2026-11-14 附件支持本地文件夹（#127）

### Added

- **第六种附件类型 `folder`**：把本机文件夹路径当作附件登记。库里只存规范化绝对路径 +
  展示名（`storage=external`、`size=0`、`hash=''`），目录内容**不入库、不复制、不打包**；
  交付给 agent 的是路径 + 「先列目录看结构，再用 Read 读需要的文件」的取用说明。
- **CLI / HTTP**：`localtask attach --folder <目录>`、`docs attach --folder <目录>`；
  正文里写 `nxkv://folder/<attId>`，同一路径重复登记幂等（大小写不敏感唯一索引）。
- **提示词模板变量**（用户明确要求）：`attach.list[]` 新增 `folder` 子对象
  `{absPath, exists, missing, readCmd}`，内置附件模板清单行加 `{{#if folder}}` 分支，
  设置面板的模板变量表新增「文件夹型」分组；`kindLabel` 为「文件夹」。

### Changed

- **schema v10**：SQLite 不能 ALTER CHECK，按 v5 的 12-step 模式重建 `attachments`
  （`task_attach` / `ref_attach` 快照 → DROP 前清空 → 回填），5 个既有索引原样重建，
  新增 `ux_attachments_folder_path`。真实库已自动 9→10 升级（106 条附件全部保留）。
- 附件资源视图 / 模板 ctx / CLI render / skill A05·B02 同步支持 folder。

### 验证

- 单测覆盖 v9→v10 数据不丢、CHECK 生效、目录登记幂等、正文 `nxkv://folder/…` 可解析、
  模板 ctx 有 `folder.*` 且把绝对路径交给 agent；实机 `localtask attach --folder` 通过。

## [0.54.1] - 2026-11-14 任务新增 plan 临时草稿态（#126）

### Added

- **第五个任务状态 `plan`**：头脑风暴时把想法写成任务存进库，但完全不参加
  `localtask get` / `wait` / 主题队列 / 全局池 / 闸门扫描。因为全链路待领取判据是
  `status === 'pending'` 的正判定，新状态天然被排除，不用逐条改 SQL。
- **`localtask plan --id N --to plan|pending`**：双向切换（只允许 pending ↔ plan），
  另有 HTTP `PATCH /api/localtasks/plan`。
- **面板工具区新增「草稿」选项**：勾选任务后批量转草稿 / 转回待领取；行尾 ⋯ 菜单
  也能单条切换；状态药丸新增「草稿」金色虚线样式。
- **schema v9**：SQLite 不能 ALTER CHECK，按 v5 成熟模式 12-step 重建 `tasks`（关系表
  `task_links/task_deps/goals/task_attach` 快照 → 回填），旧库启动时自动 8→9 升级。
  决策见 `docs/decisions/2026-11-14-plan-status.md`。

### 验证

- 真实库已升到 v9（200 任务 / 23 链 / 2 目标全部保留）；
  新增单测覆盖迁移数据不丢、CHECK 生效、plan 不被领走、转回 pending 后重新可领。

## [0.54.0] - 2026-11-14 契约铺到写操作：领 / 改 / 完成 / 重开都能被端侧强类型调用

### Added

- **`localtask` 六条 action 出参进契约**：`get`（任务详情 + 附件清单）、`claim`、`add`、
  `update`、`done`、`reopen`。端侧不再为「领一条任务」手写 HTTP。
- **一份共享出参视图 `src/modules/localtask/contract-views.ts`**：任务/附件的字段只写一次，
  六条 action 引用同一份 —— 写成六份的话，字段迟早分叉成「同一个东西两个名字」。
- **写操作只回编号**：`claim` / `add` / `update` 的视图只给 `id`（`claim` 给 `taskId`），
  正文与附件一律留给 `localtask.get` —— 领一条不必顺带解码 200KB 正文。
  实现方式是在返回值上**附加**一个顶层字段，CLI 的 `--json` 与 HTTP 的原有键一个不少：
  契约只描述视图，不裁剪运行时响应。
- **新增 `localtask.tasks`（`GET /api/localtasks/tasks`）**：看**一个主题**的任务清单，
  只回列表需要的字段（标题/状态/轮次/可领），正文留给 `localtask.get`。
  为什么不给 `localtask.list` 加 `tasks`：那会让首页每次刷新都吞几 MB（某主题 194 条），
  而首页真正要的只是「几个主题、各几条待领」。

### Fixed

- **生成器两处真实缺陷**（铺到写操作才暴露）：① 同一字段的驼峰/连字符别名
  （`goalPrompt` / `goal-prompt`）会撞成同一个 Dart 形参名 → 编译不过，现在按「留驼峰」去重；
  ② 位置参数上不该写 `required`（Dart 只允许命名参数带它），必填字段的 query 也不再生成
  `if (x != null)`。
- **T2 保真测试会先造任务**：写操作的 action 在空库里没有返回可校验，现在按 action 打各自的
  夹具（待领 / 已完成 / 可改 / 可完成），并断言 `claim` 真的把 `taskId` 提到了顶层。

## [0.53.4] - 2026-11-14 修掉 reopen 的「名实不符」

### Fixed

- **`localtask reopen` 的 CLI 帮助/输出文案与源码对齐**：源码是 T04 派生模型——按反馈
  **派生一条新编号的 pending 任务**（round+1），旧任务 `done` 保持 done、claimed/pending
  变 `cancelled + supersededBy`，链记在 `task_links`；旧文案却说「回写原任务正文、旧态压进
  history、已完成回到 pending 待再领」，与实现相反。`render` 改成「已派生 #新 ← #旧」。
- **skill A02 / A03 / B02 与插件主文档同步改正**：写明「不要自己 add 新任务，用 reopen
  派生下一轮」「后续动作都用新编号」「`chain` 读 task_links」；A03 补了旧/新任务状态表、
  反馈段与完成总结 callout、顺链走到当前尖、时间目标重新计时等细节。

### Added

- 语义守卫单测：文档与 CLI 帮助必须出现「派生」、不得再出现「就地重开/同号回写/已完成→
  pending」，A03 必须写明「done 保持 done」——防止旧模型再被写回来。

## [0.53.3] - 2026-11-14 skill 按源码校准：命令与参数逐条对齐 action 表

### Fixed

- **skill 里的过时命令全部改正**（对照运行时 action 表逐条核）：`localtask clone` → `fork`、
  `localtask restore` → `localtask task restore`、`repo bind --note` 不存在（改用 `repo ref note`）、
  `file prune --dry-run`、`timegoal set --cwd --duration --prompt` 等。
- **补全被漏掉的命令**：`localtask events / presence / prune / fork / remove-many / detach /
  timegoal-log / topic add | remove-many`、`repo detect / doc add|list|remove / knowledge /
  key * / remote * / bind-topics`、`board assign / prefix / rekey / prune`、
  `docs set / ref add / ref unbind / remove / attach | detach / mdfile`、
  `timegoal show / log / update / prune`。
- **参数补全**：`add` 的 `--project / --board / --block-by / --gate / --fork-of`、`attach` 的
  `--url / --task / --ref --inline / --mdfile / --noEmbed`、`update` 的 DAG 与闸门开关、
  `reopen` 的 `--feedback / --quote`、`repo ref clone` 的 `--board / --bind / --no-bind / --depth`。

### Added

- **skill ↔ 源码准确性守卫单测**（`skill-cli-accurate`）：把文档里每条 `nx-kv …` 解析成 CLI
  路径去 registry 里查，`--flag` 也要在该 action 的入参 schema 里——写错子命令或参数名直接变红，
  不再靠人眼对源码。

## [0.53.1] - 2026-11-14 内置 skill 合并为一个：A 序列（SOP）+ B 序列（知识）

### Changed

- **`nx-kv` 成为唯一内置 skill**：原 `kv-get` / `kv-submit` / `kv-repo` 三个分身合并进来，
  `assets/groups.json` 收敛为一组。skill 只讲**怎么用**，不讲怎么开发。
- **重排为两个序列**：A（A01 领取 / A02 提交 / A03 完成与重开 / A04 阻塞与时间目标 /
  A05 附件 / A06 仓库与项目组 / A07 参考仓库克隆）是可照抄的 SOP；B（B01 概念与寻址 /
  B02 CLI 速查）是只在 A 覆盖不到时才查的知识表。主文档只做路由。
- **领活口径写死**：标准动作是 `localtask get`（自带上下文封装），不要先 `list`/`show` 翻队列；
  领指定编号 = `show` → `reorder` 提到队首 → `get`。

### Changed（CLI）

- **`localtask get --timeout N` 独立具备阻塞能力**：显式给上限时，即使项目没开「持续 get」
  也会阻塞到 N 秒（旧 `localtask wait` 的能力并入 get）；`wait` 降级为兼容别名，新流程不再使用。

### Added

- **skill 结构守卫单测**：只有一个 skill、A 序列每篇有编号步骤与「偏差」小节、B 序列必须是
  知识表、主文档 `[[ref]]` 不断链——改文案随便改，删步骤/删参考会红。

## [0.53.0] - 2026-11-14 文档列表回到「直觉」：右栏一处、归属可筛、口径统一

### Added

- **`docs gc`**：清掉没有正文的 ref。默认只报数量，`--apply` 才删；删之前先清宿主
  `ext`（`repo.doc` / `docLinks` / `board.doc` / `docLinks` / `repoDocs`）里指向它们的
  引用，不留悬空 refId。
- **归属筛选器**：文档列表顶部 全部 / 仓库 / 组 / 组内 四档，带实时计数，点即过滤；
  从仓库管理打开时带 `scope=repo`，直接落在这一行的精确归属上。
- **「持续 get」阻塞窗口可配 0**：0 = 不阻塞（没活立即返回 timeout），提示词里那句
  「最多阻塞 N 分钟」在 0 时整句不出现。

### Changed

- **文档列表收拢为一个模块**（`src/web/frontend/refs/`）：`ops` 写操作 / `api` 传输 /
  `rows` 展示规则 / `follow` 跟随路由。面板、文档页介绍集、仓库管理入口共用同一份实现
  与同一次 `notifyDocsChanged`，不再各写一套。
- **仓库级列表只给这个仓库自己的文档**：组级与组内仓库文档只在组视图出现。
- **组文档入口统一到右侧栏**：仓库管理的组上下文条、组管理表的文档入口都开右栏列表，
  不再把组介绍文档顶进正文区，也不再顺手创建空壳文档。
- **文档页「描述」行内可改**：失焦 / 回车保存、Esc 放弃，不再点「改」弹窗。

### Fixed

- **点「查看详情」把正文区顶掉**：面板位置存在 localStorage，老布局把文档列表记在主区
  时 `openPanel` 只 selectTab 不搬位置；现在读盘时愈合回右栏，打开时也自愈。
- **组文档建不了（「组不存在: group/nx」）**：组的身份是冻结 key（历史组 `group/<name>`，
  新算 `board/<name>`），定位只比派生 key 必然匹配不到；改为 id → 冻结 key → 派生 key → 名字。
- **提示词模板存不进（「请至少指定一项」）**：设置面板调 `saveLocaltaskSettings` 时多包了
  一层 `{ method, body }`，服务端把两层未知键全剥掉；参数类型同时收窄，写错会过不了 typecheck。
- **点开列表某一行会跳回别的项目**：文档页路由不再回落面板 config，改按路由自带的
  repo / board 认宿主。

## [0.52.0] - 2026-11-13 契约派发：出参也进契约，Dart 客户端由生成器产出

### Added

- **`@action` 新增可选 `output`（zod）**：跨语言客户端凭它在**编译期**知道字段类型，
  而不是靠人猜。首批三个只读 action 已声明：`localtask.list`（视图刻意不含 `tasks`）、
  `system.bootstrap`、`system.contract`。
- **契约快照 + 指纹**：`contract/contract.json` 入库，指纹 = `sha256({app, actions})` 前 16 位。
  算法**刻意不含版本号** —— 版本升级不该让端侧报「契约漂移」。
- **`GET /api/contract` 与 `nx-kv contract`**：端侧 / CI 据此对账自己是不是跑在旧契约上。
- **Dart 客户端生成器**：`pnpm run gen:dart`（`--check` 只比对不写），产出零依赖包
  `contract/dart`。方法名用**整条 action id** 驼峰（`localtask.list → localtaskList`），
  信封 `{ok,data}` 的拆解只写一份。
- **`contract guard` workflow**：快照与源码一致 / 生成物新鲜 / 生成包能被 pub 解析并
  `dart analyze` / 禁入库项（`.dart_tool`、`pubspec.lock`）。带 bootstrap 门控，缺件时跳过而不报红。

### Changed

- **分层**：`buildContractSnapshot` 会碰 zod，模块不能依赖 runtime 装配层 → 新增
  `core/contract-snapshot.ts` 发布格子，registry 装配期 publish，`system.contract` 只读
  （与 command-table 同款）。

### Fixed

- **生成的 `pubspec.yaml` 描述改为 ASCII**：pub 读 **git 源**的 pubspec 时按系统 ANSI 码页
  解码（Windows 中文 = GBK），UTF-8 中文尾巴会吞掉行尾换行，于是 `description` 与 `version`
  被拼成一行，报「Mapping values are not allowed here」——错误指向 `version` 的冒号，看着像缩进。
  `path` 源按 UTF-8 读，所以本机联调永远复现不出来。

## [0.51.0] - 2026-11-13 ref 只按 id / locator 寻址，rel 概念彻底删除（v8）

### Breaking

- **删除 `refs.rel` 列与 `ux_refs_rel` 索引**：ref 的地址只剩两种——
  `refs.id`（`ref_<16hex>`，DB 身份）与 `refs.locator`（外部文件 / URL 的实际位置）。
  界面、CLI、模板、docId 一律不再出现文档路径，也不再有「约定路径」这层隐式寻址。
- **不做运行时兼容**：旧程序读不了 v8 库，也不给旧形状留回退分支；
  升级走**存储版本号 + 迁移脚本**（`db migrate`），升级前自动 `VACUUM INTO` 备份。
- **导入导出格式升 v5**：`layout.refs` 带 `refId / origin / locator / desc`，
  zip 内文档改按 `docs/<refId>.md` 落盘（不再按路径树）。
- **CLI 契约**：`docs add` 删除（建 ref 走 `docs ref add`）；`docs bind` / `docs link` /
  `docs notebind` / `repo doc add` 改成 `--ref <refId>` 或 `--path <外部绝对路径>`。
- **`docs get` 只认 refId**（`ref:<id>` / 裸 id）；`path:<绝对路径>` 只用于外部目录里的裸文件。
- **`ref_bindings` 新增 `tag` 列**：组内附加文档的分类标签从 `ext_doc_links.tag` 搬进绑定表。

### Changed

- **归属成为绑定表唯一语义**：宿主 `ext` 里旧的 `doc` / `docLinks` / `repoDocs`
  全部迁成 `DocRef{ref}`，docId 统一 `ref:<refId>`；`ref_bindings` 是唯一的绑定真源。
- **仓库 / 组的描述改为读文档集**：不再有「描述字符串」，一律是绑定文档的标题 + desc。
- **显示名补齐摘要兜底**：正文标题 → desc → 正文首行摘要 → locator 末段 → refId。
  路径删除后，没有 `# 标题` 的旧文档不再一律显示「未命名文档」。
- **`refs.body_bytes` 跟正文同步**（原来只在迁移时写一次，列表页大小长期失真）。

### Fixed

- **`repo doc list` 的 `exists` 与其它视图口径一致**：统一为「有正文（或外部镜像）」，
  并补 `title` / `missing` 字段；面板简介轨的标签不再退化成「主篇」。
- **双链索引的外部 path 精确匹配**：比较时同样走 `normalizeWikiTarget`（剥 `.md`），
  修掉「有目标文件却解析不到」的问题。

### Notes

- **数据库自动升级 v7 → v8**：迁移决策见 `docs/decisions/versions/2026-11-13-v8.md`；
  升级前自动备份到 `~/.nx-kv/backups/`。
- 验证：lint 0 error / typecheck / **919 单测** / 冒烟 / build 全通过；
  真实库迁移后回归（`docs list` / `repo doc list` / `repo knowledge` / `docs bindings` /
  导出导入往返）+ 浏览器实机验证：仓库页、文档检索、文档页均无路径与 `rel:` 文案。

## [0.50.0] - 2026-11-13 移除云端清单与登录，任务全面本机化（v7）

### Breaking

- **删除云端清单 / 登录 / 工作空间**：`modules/todo`、`modules/auth`、`core/kvapi`、
  `core/fileapi`、`core/attachstore`、云端同步与自动下载设置全部移除；
  CLI 不再有 `todo` / `auth` / `group` / `prompt` 命令族。
- **附件只在本机**：`file sync` / `file list` / `file remove` 与「读任务时自动下载」
  一并删除；上传即落 `~/.nx-kv/attachments/local/`，交付直接给 `localPath`。
  `file` 只保留 upload / get / content / orphans / prune。
- **配置只剩本机路径**：`~/.nx-kv/config.json` 不再读写凭据；
  `setting get/set` 只剩 `gitRepoRoot` / `gitDevRoot`。

### Added

- **v7 schema：`refs.desc` + 直接 ref**。ref 是 DB 实体（`refs` + `ref_bodies` +
  `ref_bindings`），没有物理路径；新建只给 desc 与归属，正文为空可立即编辑。
  `docs ref add` / `docs ref unbind` 与 `POST /api/docs/ref` / `POST /api/docs/unbind` 同步提供。
- **文档列表（refs）重做**：标题取正文首行（与 md 编辑器一致），desc 作为浅色小字；
  归属改为彩色勋章（仓库=蓝 / 组=紫 / 组内=组+仓库两枚拼接）。
- **文档页描述行**：标题下展示 desc 并可就地修改；`DocItem` 前端类型删除无用的 `rel`。
- **提示词模板只内嵌仓库主篇**，其余文档给 `refId` + `desc` 与
  `nx-kv docs get --ref <refId>` 引导；`ref.relPath` 移除，新增 `ref.desc`。

### Changed

- **skill 文档本机化**：`assets/nx-kv` 重写为本机任务知识
  （新增 `references/localtask-commands.md`，删除 `todo-commands.md`）；
  kv-get / kv-submit / kv-repo / groups.json 中的远程清单表述同步清理。
- **仓库管理主表**：组筛选视图隐藏「参考仓库」与「分组」列（当前列表已限定在该组）。
- **冒烟测试纯本机化**：删除假后端与 todo/topic/auth 分组；附件链路改为本机仓。

### Notes

- **数据库自动升级 v6 → v7**：`ALTER TABLE refs ADD COLUMN "desc" TEXT NOT NULL DEFAULT ''`，
  迁移决策见 `docs/decisions/versions/2026-11-12-v7.md`。
- 验证：lint 0 error / typecheck / **934 单测** / **98 冒烟** / build 全通过；
  7878 隔离实例真机验证 refs 列表、文档页描述行、附件弹窗与组筛选列。

## [0.49.0] - 2026-11-12 ref 正文入库（v6）与 DOCS_DIR 收口

### Added

- **`ref_bodies`：文档正文的唯一真相**。`refs` 增加 `rel/origin/body_bytes`，
  `docs add/set` 只写库不落盘；`docs list/get`、`repo knowledge`、交付注入、
  面板文档页全部改为读库，删掉磁盘扫描分支。
- **读路径区分 `normal / legacy / external / empty`**：`legacy/<id>`、`external/<sha1>`
  与无正文行在列表、文档页、交付清单里显式标「无正文」，`docs get` 返回 `missing`
  并给出原因，不再渲染成空文件。
- **`docs-dir-policy` 单测**：扫描 `src/**`，`NX_KV_DOCS_DIR` / `docsRoot` /
  `mdfileDirFromEnv` 只允许出现在 paths、attachment 层与迁移脚本里。

### Changed

- **`NX_KV_DOCS_DIR` 语义收敛为 mdfile 的默认附件目录**（环境变量名不变，既有配置
  继续生效）：`docsRoot()` → `mdfileDir()` / `mdfileDirFromEnv()`，唯一读入口为
  `readMdfile`，任何模块不得直接扫盘。
- **外部 md 交付不再自动内联**：未登记为附件时显式提示「该文档未登记为附件，
  无法内联」，并给出可直接执行的 `nx-kv localtask attach --mdfile <abs>` 命令。
- **删除 O9 守卫**「文档树内禁止登记 mdfile」及其 `RegisterMdfileInput.docsRoot`
  参数——默认目录本就是 mdfile 的存放地，二者语义矛盾。

### Notes

- **数据库自动升级 v4 → v6**：新建 `ref_bodies`（PK `ref_id`，FK CASCADE），
  `ref_attach` 重建（role 增加 `source`），外部文件仍在时登记 mdfile +
  `ref_attach(role='source')`，不在则只留空壳；逐篇 sha256 硬门禁，任一不符整步回滚。
  升级前自动备份为 `backups/nxkv-v4-<时间戳>.db`。
- 存量 133 行 `refs.id` 全部保留（公式仍为 `ref_<sha1(rel)>`，输入从 locator 换成 rel）。
- 31 份盘上 `.md` 入库后磁盘副本只留档，不再读取、不再自动登记 mdfile。
- 验证：unit 921 / smoke 200 / lint 0 error；真实库副本 5 项端到端（迁移计数
  133/31/67/87 + `foreign_key_check` 空、CLI 全链、面板走查、故意违规被拦、壳行 missing 回归）。


## [0.48.2] - 2026-11-12 zod 契约内联进 action 文件（#178 第 4 轮）

### Changed

- **不再有独立的 `schemas.ts`**：每条 action 的 zod 契约（运行期契约）直接声明在
  自己的 action 文件里，模块私有、就在类上方，命名为 `input`。12 个 `schemas.ts`
  （1201 行）随之删除，154 个 action 文件各带一份契约。
  契约内容**逐字保留**——`.describe()` 是 CLI 用法串与 help 文案的来源，动了就改口径。
- **前端入参类型改为从 action 类反推**（`z.input<InstanceType<typeof XAction>['_input']>`）：
  类型经基类泛型模板流到前端，契约常量降级为「文件内的实现细节」，
  生成物不再 import 后端契约文件。
- **删掉 `<camelCase(actionId)>Input` 命名约定**：旧方案靠约定拼 import 名，
  约定破了会生成指向不存在符号的代码；现在约定不再存在，也就没有破的可能。

### Notes

- 纯结构调整，对外行为不变（契约内容与位置语义不变：字段、用法串、help 文案均不变）。
- 验证：node 侧 strict 0 错误 / 生成物及传递依赖 web 编译 0 错误 / eslint 0 error /
  unit 906 / smoke 194。

## [0.48.1] - 2026-11-11 action 入参泛型化（#177 第 3 轮）

### Changed

- **action 入参类型走基类泛型模板**：`ActionBase<TInput>` 绑定 schema，
  handler 统一写 `override run(ctx: ActionInput<this['_input']>)`——入参类型由类上的
  类型实参推导，**schema 只声明一次**，154 个 action 文件不再手写 `z.output<typeof …>`、
  也不再落 `ctx: any`（迁移器生成的那 151 条全部清掉）。
- **方法名统一为 `run`**（原按动作语义各叫各的）：`@action` 装饰器只收元数据，
  运行期分派本来就是走 run 闭包，方法名不外泄（`client.generated.ts` 的类型锚点
  随之从 `['get']` 之类改为 `['run']`，重新 `pnpm gen` 即可）。
- **类型化顺带抓出 6 处「读未声明键」的死路径**（zod 会剥掉未声明键，这些读取恒为
  undefined）：`localtask.config` 的 camel 读法、`localtask.importRemote` 的 `refs`、
  `localtask.reopen` 的 `attachments`、`board.import` 的 `json`。
  **本次只保证运行期行为不变**（收敛到 kebab 或局部 cast + 注释）；是否给 schema
  补键以复活这些路径，留给后续裁决。

### Notes

- 本轮为纯类型层重构，对外行为不变（smoke 194 / unit 906 全绿）。
- 已知约束：TS 对类成员声明没有上下文类型注入通路（override 与装饰器都试过），
  因此注解必须存在——但它是全项目统一样板，不再重述 schema 结构。

## [Unreleased]

### Changed

- **前端页面 API 收口到各页 api.ts**（模板约定，#176）：10 个页面（overview / dag / refs /
  progress / group / settings / cloud / doc / dir / repos）共约 97 处 `api()` 调用搬到
  各页私有的 `api.ts` 具名函数——请求路径、方法、body 形状、返回值处理、错误分支与 toast
  文案逐字保留；页面组件只消费具名函数，不再直接调 `api()`。
- **eslint 收口规则**：页面组件（`page/**`，不含各页 `api.ts`）禁止出现 `api()` 裸调用
  （`no-restricted-syntax`），防止形态回潮。

## [0.48.0] - 2026-11-11 全仓 TypeScript 毕业（#175）

### Changed

- **服务层全部毕业 TypeScript**（`src/shared` 9 个 + `src/core` 47 个 + `src/modules`
  12 域约 200 个文件，合计约 3 万行）：strict 全开（`strict` / `noUncheckedIndexedAccess`
  / `noImplicitOverride` / `verbatimModuleSyntax` / `useUnknownInCatchVariables`）。
  语义零改动，`pnpm test` 全绿作为兜底。
- **前端全部毕业 TypeScript**（98 个 `.jsx` → `.tsx`、63 个 `.js` → `.ts`）：
  按裁决**保留 FlexLayout 多面板工作台**（不引入 react-router、不改交互范式），
  只做类型化 + 引入模板的页面目录约定。共享契约集中在新文件
  `src/web/frontend/types.ts`（路由 / 面板 / 全局上下文 / 队列数据形状）。
- **移除 `allowJs` / `checkJs`**：两份 tsconfig 的迁移期过渡配置退场，
  `include` 只留 `.ts`/`.tsx`。仓库里唯一的 `.js` 是 `src/index.js`
  （面向包外 `import('nx-kv')` 的 tsx 垫片，不属于编译单元）。
- **eslint 的 `no-undef` 对前端 `.ts/.tsx` 退场**：那三条历史 bug（`useMemo` /
  `dialog` / `<CliHints>` 漏 import）当时只有浏览器能看见，是因为 `checkJs:false`
  让 tsc 不看这些文件；现在同一批错误变成编译错误，比 lint 更早也更准。
  而 `no-undef` 不做类型分析，会把类型位置上的 DOM 类型（`HTMLDivElement` /
  `Element` / `File`…）误判成 undefined。

### Added

- **`routes/<名>.ts` 路由声明层**（模板 `definePage` 约定）：每个 hash 视图一份文件，
  写清「路由 → 面板 config」与「面板 config → 地址」两个方向。`route-map.ts`
  退化成纯适配层，对外 API 不变；加一个页面 = 加一个文件 + 一行登记。
  「两个方向必须逐字互逆」（#86 裂面板的根因）由
  `tests/unit/fixtures/route-table.json` 基线夹具 + `route-table.test.mjs` 钉住。
- **前端共享契约 `types.ts`**：`AppRoute` / `PanelSpec` / `PanelCtx` / `SpecCtx` /
  `LocalTask` / `LocalTopic` / `RepoData` / `Prefs` / `TemplatesApi` /
  `OpenPageSpec` / `ShellApi` / `TemplateEditorOpts`。

### Fixed

- **行数门禁的扫描面**（`scripts/check-lines.mjs`）：`SCAN_RE` 原本只认
  `.js/.jsx/.mjs/.css`，全仓改成 `.ts` 后门禁会「扫不到文件、全绿放行」。
  补上 `ts/tsx`，并豁免 `*.generated.ts`（`client.generated.ts` 是 154 条 action
  的契约全集，瘦身靠改生成策略而非拆文件）。

### Breaking

- **不再接受 `.js` / `.jsx` 源码**（`src/index.js` 垫片除外）。按物理路径读源码的
  工具与夹具一律跟着改：文件名断言换成 `.ts/.tsx`，需要解析 import 说明符的地方
  按工具链同一套后缀替换（`.js→.ts`、`.jsx→.tsx`）解析——tsc 与 Vite 本来就这么做。

## [0.47.0] - 2026-11-11 按 server-cli-web 模板形态 TS 化（#174）

### Changed

- **action 注册层完全重构到模板形态**（154 条业务 action）：每个模块改成
  `src/modules/<域>/index.ts`（ModuleBase 子类，只做装配）+ `schemas.ts`（zod 契约）
  + `actions/<名>.ts`（一条 action 一个文件，@action 装饰器 + ActionBase）
  + `actions/_manifest.generated.ts`（codegen 产物，模块 index 零手工列举）。
  加一条 action = 新建一个文件 + 跑一次 `pnpm gen`。
- **flags 表契约 → zod 契约**：CLI 与 HTTP 共用同一份入参 schema（归一化 + 校验走
  `runtime/zod-bridge.ts`）；flag 的 hint 迁进 `.describe()`，help 的用法串因此仍然说人话。
- **legacy plain-object action 通道仅剩平台命令**（serve / help / version）；
  业务 action 已全部走 zod 通道，Registry / CliApp / ApiRouter 对两通道无感。
- **跨域策略保持不变**（任务 #57 的裁决）：HTTP 层不做「Origin 主机名必须是本机」的拒绝，
  仍走标准 CORS 头 + 预检——模板自带的跨站拒绝会把内网穿透场景的真实用户挡在门外。

### Added

- **模板骨架（对齐 `nx-nx/templates/server-cli-web`）**：`src/runtime/` 全部改写为
  strict TypeScript——@action 装饰器、IoC 容器（`Container` + `DependencyMap`）、
  `Registry` 类、`CliApp` / `ApiRouter` / `PanelServer`、`zod-bridge`、`codegen`。
- **codegen 工具链**：`pnpm gen:actions`（扫 actions/ 生成清单）、`pnpm gen:api`
  （前端 typed client + CLI 树快照），新鲜度由 `tests/unit/api-client.test.mjs` 对账。
- **工具链**：三份 tsconfig（base / node / web，strict + noUncheckedIndexedAccess）、
  `vite.config.ts`、`pnpm typecheck`、`pnpm dev`（vite + 后端一条命令起）。

### Fixed

- **持续 get 的多条模板按空行拼接**（此前落库是 string[]，渲染器 `String(template)`
  会把它变成逗号相连）；默认内文文案提升到共享层（前端此前另存了一份过期副本）。

### Docs

- `plan/174-template-ts-refactor-stage1.md`：范围、分期与偏离模板之处（含理由）。

## [0.46.0] - 2026-11-10 progress 参数彻底退役（#92）

### Removed

- **`localtask done --progress`**：flag 彻底删除（0.31.x 起已废弃不生效）——done 只携带
  `--summary`，完成总结就是本轮终态。
- **`localtask get --summary`**：废弃占位 flag 删除——get 就是单纯的领取语义，不收任何现状。
- **`timegoal check --progress`**：参数语义废除——check 只要求 `--summary`（当轮现状），
  日志每轮只记现状 + 剩余时间；CLI 回显、`timegoal log` / `localtask timegoal-log` 输出、
  任务级 goal 交付模板与 doneguard 默认文案同步去掉 progress 段。
- **存储写入简化**：任务级 `goal_checks.summary` 列改为纯文本（旧库 JSON `{summary, progress}`
  编码在读取侧兼容解析，web 任务页 check 标签的历史 progress 行仍可显示，新行不再产生）；
  目录级 timegoal blob 的 check 流水同样不再写入 progress 字段（历史字段原样透出）。

### Docs

- `assets/kv-get`（SKILL.md / timegoal / timegoal-workflow）、`README`、
  `docs/project&projectsCli.md`：全部 check/done 命令示例去掉 `--progress`；
- 单测：`timegoal.test.mjs`、`taskgoal.test.mjs` 按「check 只要 summary」更新断言。

## [0.45.1] - 2026-11-10 残留 -shm 打开自愈 + 打开失败错误指路

### Fixed

- **Windows 上「serve 退出后 CLI 打不开库」**：库目录留下 `nxkv.db-shm`（`-wal` 常为
  0 字节）时，新进程读写打开会报裸 `disk I/O error`（`SQLITE_IOERR_TRUNCATE` 1546 /
  `SQLITE_IOERR_SHMMAP` 5386）。现在 `openRaw` 会识别该错误，把 shm（连同 0 字节 wal）
  改名为 `<file>.stale-<时间戳>` **留档**，只重试一次；主库与有内容的 WAL 一个字节不动。
- **有活进程时不动手**：rename 本身就是活性探针——Windows 不允许改名仍被其他进程映射的
  文件，serve / 另一条 CLI 持有时会 `EBUSY`，此时直接报清楚的错并提示改用
  `POST /api/localtasks/claim` 或先停 serve；`-wal` 有内容时也一个字节不碰。
- **`unable to open database file` 带上下文**：所有打开失败统一追加库路径、errcode 与
  处置建议（不再只有一句英文）。
- 单测：`tests/unit/db-stale-shm.test.mjs`（判定码 / 改名契约 / 零副作用 / 错误装饰）；
  决策记录：`docs/decisions/2026-11-10-stale-shm-self-heal.md`。

## [0.45.0] - 2026-11-10 模板 helper + 时间目标分档提示 + 未到点 done 拦截可配（#90）

### Added

- **模板引擎内置 helper（25 个，全区块共用）**：比较 `eq/ne/gt/gte/lt/lte/between`、
  逻辑 `and/or/not`、数值 `add/sub/mul/div/mod/round/floor/ceil/percent/ratio/clamp`、
  字符串 `includes/length/default`、时间 `formatDuration`。于是可以按进度换话术，例如
  `{{#if (gte (percent goal.elapsedSec goal.durationSec) 50)}}…过半…{{/if}}`。
  约定写死并测过：helper **不抛错**；比较拿不到数 → `false`；数值坏输入 → 可见的
  `NaN`；除零照 JS；`percent/ratio` 总量为 0 → `NaN`。
- **goalhint 默认文案升级**：显示已过百分比，并按 50% / 67% / 到点三档给不同指引
  （确认主线 / 收尾整理 / 收口交付），发布方可在设置里继续改。
- **doneguard 区块（未到点就 done 的拦截提示可配）**：`localtask done` 被时间门禁拦下时，
  blocked 返回新增 `guard` 字段，内容是 doneguard 模板的渲染结果（默认给剩余时间、
  `timegoal check` 与 `done` 的确切命令）；CLI 展示优先用它，取不到回落到原固定提示。
  设置 → 提示词模板多出「完成门禁提示（timegoal）」一栏；该区块**不进正常交付**、
  不占 `<nx-kv>` 里的段落。

### Docs

- `docs/glossary.md`：区块清单补到 8 个（goalhint / doneguard / ext），新增 helper 条目；
- `assets/kv-get`：wait/workflow 与 waitloop 同步 8 区块、helper 清单与 doneguard 语义；
- 新增 `docs/decisions/2026-11-10-template-helpers.md`（选型与边界）。

## [0.44.2] - 2026-11-10 领取补上 HTTP 路由（serve 在跑也能领）

### Added

- **`POST /api/localtasks/claim`（领取的 HTTP 通道）**：此前 `localtask get` 只有 CLI，
  而 serve 持有 live 库时新进程打不开库（`disk I/O error`），结果 serve 一开着谁也领不了
  任务、`done` 又因 `not_claimed` 被拦。现在领取复用 action 表已有的 `http` 声明方式
  补了 POST 路由，与 `localtask get` **同源同义**（body 同 flag：`cwd` / `param` / `timeout`），
  不改 schema。HTTP 侧强制 `instant`（不阻塞：持续 get 的阻塞窗口只属于 CLI 领取）、
  不自动开浏览器。
- **幂等边界写清**：领取是消费动作——重复调用拿到的是**再下一条**待领取任务；
  队列空固定返回 `{status:"timeout", instant:true}`，重试安全（不会重复消费同一条）。
  `POST /api/localtasks/done` 对未领取任务仍返回 `blocked / not_claimed`（与 CLI 同构）。

## [0.44.1] - 2026-11-10 追加方式收成头部小切换钮（#88）

### Changed

- **「系统提示词追加方式」由两块大卡片收成一行小切换钮（#88）**：设置 → 提示词模板
  顶部原来是两张高卡片（标题 + 长说明），改成一枚两段式分段钮（`XML 区块（默认）` /
  `正文直追加`），常驻头部、只占一行；说明文字退化成当前项的一句提示，选项含义同时
  保留在按钮 `title` 里。选中逻辑、保存行为、`appendMode` 落库不变。

## [0.44.0] - 2026-11-10 时间目标提示词模板化 + 特殊功能提示栏（#152）

### Added

- **提示词模板新增「特殊功能提示（timegoal）」栏（#152）**：设置 → 提示词模板多一栏
  `goalhint`，只在任务带时间目标时出现；模板里可直接写 `{{task.id}}` / `{{task.text}}`
  与 `{{goal.durationHuman}}` / `{{goal.remainingHuman}}` / `{{goal.reached}}` 等
  上下文变量。默认文案给出任务号、持续时长与剩余/到点状态，不改代码即可 DIY。
- **时间目标的 check 返回对象带实时上下文（#152）**：`timegoal check` 现在按**当下**
  的 ctx 重新渲染 goal prompt 模板，返回 `promptRendered`（实时渲染）、`task`
  （任务实时原文）、`goal`（剩余/已过/超时/是否到点）；CLI 展示「实时渲染」并附
  本轮任务原文，agent 每轮都能拿到最新的任务正文与时间状态。

### Changed

- **任务级 goal prompt 改为模板落库（#152）**：`goals.prompt` 存的是带占位符的模板，
  领取交付时用领取那一刻的 ctx 渲染（输出与改造前逐字一致），每轮 check 用当下 ctx
  重新渲染；占位符清单见设置页参数速查与 `plugins/goal-template.js` 注释。
- **附加要求支持领取后动态编辑（#152）**：`localtask update --goal-prompt` 在已领取
  状态下仍可改（服务端放宽为 prompt-only；时长与清除仍锁定，要调整先 reopen）。
  面板同步：已领取时「更多 → 时间目标」保留附加要求输入框，时长改为只读展示；
  改动在下一轮 check / 后续交付即生效。

## [0.43.0] - 2026-11-10 任务面板统一 + 进程链折叠 + 文档绑定收口

### Removed

- **取消两个没有界面入口的命令行参数（#171）**：
  - `localtask done --progress`（完成度/下一步）——面板上没有对应输入界面；
  - `localtask get` / `localtask wait --summary`（当前现状）——同上，且队列现状
    早已不在面板上展示（上轮删掉了「路径 + 现状」行）。
  两个参数**保留 flag 但不再生效**（传了也不写库、不进 ctx）——直接删掉会让
  已安装的 skill 与在跑的旧调用报「未知参数」而中断。
  `done --summary`（完成总结）与 `timegoal check --summary/--progress`（日志内容，
  面板上有展示）**保留**。同步更新：action 声明、service/tasktool 实现、内置
  skill（kv-get）、README / docs 示例、持续 get 默认模板文案与前端弹窗文案。

### Changed

- **任务面板页布局整块抽成共享组件（#170）**：新增
  `components/task-panel/layout.jsx`（TaskPanelLayout）——整页骨架同源：头部
  （图标 + 名字 + 计数 chips + 右对齐动作区）→ 简介 → 批量条 → 任务列表 → 翻页，
  块序与间距由组件定。**路由与数据语义各自保留**（组页 = 多条成员 topic 的视图，
  目录页 = 一条 topic 的视图），两页只往槽位里放各自的内容与动作。
- **目录落地页不再套 MD 工作台外壳（#170）**：`.mdw` 是编辑器外壳（自带 canvas
  米色底 + 一整套 `.mdw` 作用域的按钮/字号口径）。落地页只是队列列表页，套上它
  导致**同款按钮在目录页与项目组页呈现两套观感**、页面底色也不同——落地页与
  项目组页现在同底色同观感（编辑器分支仍用 `.mdw`）。
- **`.btn.ghost` 全站统一观感（#170）**：v1 的 `.btn.ghost{background:var(--soft)}`
  与 `.mdw .btn.ghost`（透明/浅边/中灰字）两套并存，同一个按钮类在不同页面
  呈现灰底或透明两种观感——现在定一份全局口径（透明底 + 浅边 + 中灰字），
  与 md 编辑器内一致。
- **进程面板折叠反馈链旧轮次（#172）**：反馈任务链动辄几十轮，此前进程面板把
  链上每一轮都**累计**摊开，读重复内容太费劲。现在面板只留**链尖**（最新一轮），
  被下一轮取代的旧轮次不再占屏——旧轮次去任务页「更多 → 任务链」里看；面板底部
  说明如实标注折叠了多少条。判据是 reopen 边数（新视图字段 `childRoundCount`）：
  评论派生 / 反馈新需求（comment 边）是**旁支新活**，父任务照旧显示、不折叠。
  编号精确查询（如 `87` / `#87`）仍能把折叠的旧轮次**点名召回**（卡片带「旧轮次」
  标记）；标题模糊与编号前缀命中不召回——一召回就又把几十条旧轮次堆回屏上。
- **任务链节点标注链边类型（#172 顺带）**：`localtask chain` 与面板「任务链」
  弹窗的节点现在从 task_links **边**上取类型——反馈轮次显示「反馈」、评论派生
  显示「评论」；此前任务行上的旧 `forkKind` 字段多半为空，链上每一格都显示成
  「起点」，看不出哪轮是反馈、哪条是评论旁支。

### Fixed

- **文档标题口径统一（#168）**：标题 = 正文**首行**的 `# 标题`——此前有三套口径在打架
  （「任意位置的首个 # 行」会被正文中间的标题带偏、「首个非空行」会让**正文第一行顶替
  标题」），文档页 / docs 列表 / 附件清单 / 项目简介现在同一口径（新增
  `shared/doc-title.js`，前后端共用）。改标题一律改写首行（首行不是 # 就补到文首），
  frontmatter 原样保留。
- **ref 引用在 md 编辑器里显示文档标题（#168）**：用户在文档里填了标题后，附件区与
  正文里的 `nxkv://ref/…` 引用此前只显示文件名——服务端读盘补出标题（附件清单带
  `docTitle`），渲染层按 refId 查表替换链接文字。
- **面板挂文档到任务此前必然失败（两处坏点，#162）**：任务侧 action 收 `ref` 而面板
  一直发 `doc`（未知键透传，服务端收不到文档）；面板给的 `rel:`/`path:` 前缀 locator
  与 refs 索引的裸相对路径对不上——现在请求体按宿主分字段，后端解析额外按剥前缀后的
  locator 再查一次。

### Added

- **面板文档绑定的「说明」与「进原文」（#162 的 UI 收口）**：添加附件弹窗里文档条目可填
  一行说明（desc，随边落库、交付清单透出）并勾「进原文」（交付带全文，与 CLI
  `--note`/`--inline` 同口径）。
- **已挂载绑定的「✎ 说明 / ⇄ 更换」（#168）**：附件区的文档条目可直接改说明
  （新增 `localtask attach-note` / `docs attach-note`，只动说明不改角色），也可把绑定
  换成另一篇文档（换指向时沿用原说明）。

## [0.42.3] - 2026-11-10 组任务面板分页 + 两页彻底同构

### Changed

- **组任务列表加分页（#164 三轮验收）**：「本组任务」面板改用与目录任务页同一套
  分页（每页 20 条，待领取在前、历史按领取时间倒序在后混排当前页，底部翻页条）；
  原「已领取」折叠段被分页取代而移除。至此两页任务面板完全同构：同头部结构、
  同工具区对齐、同面板容器、同分页口径。
- **两页顶部结构对齐**：目录任务页去掉面包屑条（组页没有；返回导航走左侧树）；
  计数 chip 措辞统一为「待领取 N」。

## [0.42.2] - 2026-11-10 目录页外壳与项目组页对齐

### Changed

- **目录（dir）任务页外壳向项目组页看齐（#164 验收反馈二轮）**：根容器从
  `mdw-land`（自带底色差与不同内距）换成与组页同款的 `rp-page`；头部改为
  同构的 `rp-group-head`——h2（图标 + 名字 + 「N 个任务 / N 待领取」计数 chips）
  + **右对齐工具区**（原先左对齐、独立一行）；目录特有的队列路径与现状弱化成
  头部末尾的一行小字。两页的背景、头部结构、工具区对齐方式、间距节奏一致，
  探针断言 + 截图对比实证。

## [0.42.1] - 2026-11-10 仓库页文档列显示主篇标题

### Fixed

- **仓库管理页「文档」列显示文档标题而不是摘要（#165）**：此前该列优先渲染主篇的
  `summary`（正文首个非标题行，即回写 desc 的摘要），`title` 只是摘要为空时的兜底——
  用户改了文档标题后这一行永远不变，看起来像「标题无法修改、标题区头部变成了 desc」。
  现在主行显示文档标题（正文首个 `#` 行），摘要退到悬浮提示；列头提示
  「主篇摘要」改为「主篇标题」。

## [0.42.0] - 2026-11-10 任务面板统一（group/dir 共用组件）

### Changed

- **任务面板统一（#164）**：项目组页的「本组任务」面板抽为共享组件
  `components/task-panel/`（TaskPanel 容器 + TaskRow 行），目录（dir）任务页的
  任务表格换用同一套行结构——两页的行视觉、状态展示、拖拽排序把手、交互口径
  完全一致。目录页保留批量条 / 工具区 / 翻页 / 行操作（编排菜单 / 反馈 / 删除）；
  创建 / 领取时间收进行内；「全选本页」移到面板头右侧；状态从单字徽标（等/跑/完/档）
  升级为全称药丸。
- **组面板补齐任务状态（#164）**：组历史段此前把 已领取/已交付/已取消 全渲染成
  「已领取」（进行中蓝），现在每行走 StatusTag 真实状态——待领取（浅灰）/
  已领取（蓝）/ 已交付（绿）/ 已取消（收口灰）四种状态齐显，与目录页同一口径。

## [0.41.1] - 2026-11-10 组内成员行补本机路径

### Changed

- **交付上下文的「组内成员」每行补本机磁盘路径（#163）**：`- 名字：（描述）`
  变为 `- 名字：（描述）（D:\...路径）`——agent 看到兄弟仓库名就能直接定位盘上
  位置，不用再查清单。数据来自仓库登记的 path（未登记路径的成员行不变）；
  默认上下文模板与旧纯文本渲染器同口径更新，`group.peers` 数组新增 `path` 字段。

## [0.41.0] - 2026-11-10 任务级文档绑定进原文

### Added

- **任务级文档绑定「进原文」（#162）**：`localtask attach --ref <文档> --inline` 落
  「文档资料」绑定（role=doc）——交付时把文档全文附进〔附件〕段末尾的〔文档原文〕段
  （截断 2 万字，截断时给出完整版读取命令；标题取文档首行 `# `），agent 无需再跑
  `docs get`，减少反复访问 nx-kv 的开销。绑定读侧只读（自有树 / 绑定闭包内，
  缺失不播种、闭包外拒绝），读不到全文时 fail-open 退回路径 + 取用命令。
- **绑定说明（desc）全链路透出（#162）**：`localtask attach --note` 现在在默认
  嵌入路径也会落库（此前只落正文、说明丢失），交付〔附件〕段清单行与
  `localtask attachments` 都透出；正文同步整组重写 inline 边时边上说明原样保留。
  文档侧 `docs attach --note` 同样受益（重写保留）。

## [0.40.0] - 2026-11-09 参考仓库两类绑定 + schema v4

### Added

- **schema v4：参考仓库绑定分「组级 / 仓库级」两类**：新增 `group_refs`，组内成员
  共享组上绑定的参考仓库；开发仓库自身的直接绑定同时保留，两类并存，不做继承 /
  覆盖 / 排除。v3→v4 迁移把存量 ext_linked 绑定搬到组级且不丢数据（真实库副本
  验证 20 条仓库级绑定全部归属对应组），`ref-backfill.js` 提供可重复执行的仓库级
  补录。删除参考仓库 / 改 key 时组级与仓库级绑定同步清理，不留指向空 key 的死绑定。
- **参考仓库进入上下文与交付模板**：新增 `repo.refRepos` / `group.refRepos` /
  `refRepos.list|count` 三级变量；交付口径为「本仓库直接绑定 ∪ 本任务所属组绑定」
  的去重并集，未绑定的参考仓库不出现。默认上下文模板追加「参考仓库（可直接读取，
  共 N 个）」段落（无绑定整段省略），设置页补 6 个变量说明。
- **参考仓库管理页两类勋章**：组筛选视图内用不同色调区分「组」（组级共享）与
  「自」（仓库直绑），超过 4 个折叠，可点击跳转 / 定位到参考仓库行。
- **登记仓库前 git remote 探测**：填完路径后只读读取该目录的 `git remote -v`，
  自动填充远程地址与 key（用户改过则不覆盖）；目录不存在 / 非 git / 无 remote
  只提示，不猜地址。新增 `nx-kv repo detect` 与 `POST /api/repos/detect`。

### Changed

- **文档与 skill 按 schema v4 实况对齐**：README 重写为「云端清单 + 本机 SQLite」
  两套存储与术语速查；新增 `docs/glossary.md` 作为术语唯一口径；assets 四件套
  skill 与开发 skill 的存储路径、项目组 / 参考仓库 / 文档描述同步校正。

### Database

- 存储版本 v3 → v4：新增 `group_refs` 表，存量 ext_linked 绑定迁移到组级。
  旧库自动迁移，无需手工操作。

## [0.40.1] - 2026-11-10 新建任务按钮拆两级命中区

### Changed

- **新建按钮拆成两级（#161）**：group / dir 的「新建任务」按钮**视觉上仍是一颗**，
  但命中区分两层——主区点击 = **按默认模板直接新建**；按钮内嵌箭头区 = 模板下拉
  （选模板新建）。组页此前整颗钮点击只开下拉，目录页则是「新建页」+ 独立「模板 ▾」
  两颗钮——现统一为拆分钮（目录页的独立模板钮移除，其下拉内容并入箭头区）。
  工具区模块表随之移除 `tpl` 项（旧布局里存过的 id 由 normalizeLayout 丢弃）。

## [0.39.1] - 2026-11-09 验证确认版

- 零代码变更：0.39.0 的交付上下文「倒序聚焦 + 历史精简」经现场验证确认生效
  （面板预览端点实测：#154 多轮任务已按「骨架 → 最新轮反馈/总结 → 历史一行摘要」
  重排）。单独打 tag 供追溯。

## [0.39.0] - 2026-11-09 交付上下文「倒序聚焦 + 历史精简」

### Changed

- **交付提示词轮次重排（#157）**：多轮任务交付给 agent 的正文原本按时间**正序**
  平铺轮次 callout——最新一轮的验收反馈被压在最底（LLM 对首尾注意力最高），
  历史轮次全文占大量 token。交付渲染时（CLI get/preview 与面板预览同一份
  `buildTaskDelivery`/`deliveryBodyText`）重排为：任务骨架置顶 → **最新一轮**
  验收反馈 + 完成总结完整呈现 → **历史轮次各一行摘要**（反馈「…」；总结「…」，
  截 60 字，标注仅供追溯）。无轮次段的正文原样返回，零影响；面板正文/定位轨
  等人读视图不受影响（只动交付渲染）。

## [0.38.0] - 2026-11-09 编辑器撤销修复

### Fixed

- **编辑器 Ctrl+Z 撤销失效（#156）**，两个叠加的根因：
  1. **typing 合并语义错误**——合并窗口内用「每个键的前置快照」覆盖栈顶，段内
     逐键覆盖后栈顶只剩最后一个字符的前置快照：Ctrl+Z 一次只退一个字符、再按
     就卡死。改为合并窗口**不动 past**（保留段首快照），撤销一次回退整段输入；
  2. **反馈/评论编辑页没接撤销栈**——composer 的 MdPanes 未传 onUndo/onRedo，
     而按键拦截无条件 preventDefault 原生撤销再调 null：连原生 textarea 撤销
     都被拦死。composer 接入 md-history（自己的撤销栈 + Ctrl+Z/Ctrl+⇧Z），
     按键拦截改为只在页面接了自定义历史时才拦截（其余页面回落浏览器原生）。
  新增 tests/unit/md-history.test.mjs（5 条钉子：整段撤销/分段/op 独立条/
  redo/空栈）。

## [0.37.0] - 2026-11-09 反馈/评论编辑页附件 dock

### Added

- **反馈 / 评论编辑页底部附件框（#155）**：composer 页补上与任务页同款的
  `mdw-dock` 信息面板——「附件」tab（计数徽标 + AttachBar 列表 + 「＋」添加
  文件 + 拖高/最大化/关闭）+ 底部状态栏开关，高度与开关独立存
  （`nxkv.cmpDock*`）；附件随提交走原通道（新任务/回写正文）。

### Fixed

- **隐藏文件输入的 FileList 清空 bug（随 #155 发现）**：`e.target.value = ''`
  会清空活的 FileList（先拿引用再清 → `length` 归零，一个文件都拿不到）——
  反馈/评论页「＋」、任务页「添加附件」、附件弹窗三处改为先拷贝再清。

## [0.36.0] - 2026-11-09 仓库表操作列钉宽

### Fixed

- **仓库表操作列过宽（#154）**：#152 的列宽比例让剩余空间按比例也分给了操作列
  （实测被撑到 373px）——其余列百分比抬高到 ≈「100% − 250px」（仓库 16% /
  文档 36% / 参考仓库 18% / 分组 14%），操作列钉在 250px，余量进文档列
  （宽屏实测 操作 250 / 文档 462）。

## [0.35.0] - 2026-11-09 反馈轮次 callout / 项目级设置收敛 / DAG 编排优化

### Changed

- **设置页「项目级设置」tab 删除（#145）**：介绍 / 图标 / 持续 get 与仓库管理页重复——
  统一收进 repos 页。图标编辑改到行内「编辑」表单（新增「图标」字段）；
  介绍文档走「查看详情」文档集弹窗；随删项目卡 / 内嵌持续 get 编辑器的死样式。
- **持续 get 配置迁到仓库行内（#145）**：行「更多 → 持续 get…」打开**配置弹窗**
  （components/repos/get-loop-modal.jsx，原 GetLoopEditor 口径不变：开关即时落库、
  一句话模板 + %s 槽位、阻塞窗口分钟数）；已开启的项目**行名显示绿点**
  （菜单项同款），一眼可见哪些项目在持续 get。
- **仓库管理页头部动作编排化（#145，#147 反馈重做）**：头部默认只留
  「登记仓库（主按钮）· 更多」——分组管理 / 参考仓库管理 / 导入导出**默认收进更多菜单**，
  与 task/doc 页同构；接入 #139/#143 工具区组件（新增 `repos` 工具区模块表），
  「更多 → 自定义工具栏…」可拖上工具栏 / 调顺序 / 收纳。
- **仓库表行内动作编排化（#148）**：行内「编辑 / 打开 / 删除 / 更多」接入同一套
  工具区组件（新增 `repos-row` 模块表，默认布局与旧版一致），持续 get / 对齐 remote
  默认在行更多菜单里；五个动作都可在「更多 → 自定义工具栏…」调顺序 / 上栏 / 收纳，
  持久化到 localStorage。

### Changed

- **DAG 编排面板布局与摆位记忆（#153）**：默认布局从「按 topic 一列到底的竖排」
  改为**分栏换行**——每块按画布可视高度算容量，装不下换到右边一列，横向铺满
  中右区（不再任务一多就竖向滚动）；节点摆位**拖过即存**（localStorage 按
  组/目录分 scope），重开面板还原、连线跟着节点走；连线方向自适应（目标在源
  左侧时改从左缘出）；新增「恢复默认布局」一键清记忆重排。

- **反馈轮次改版（#144）**：重开/反馈追加的「## 上一轮完成总结 / ## 验收反馈」段名改为
  **轮次 callout**——`> [!NOTE] 第 N 轮 · 完成总结` + `> [!WARNING] 第 N 轮 · 验收反馈`，
  轮次号按正文已有轮数 + 1（旧段名历史正文仍可读、定位轨仍认）；面板 md 渲染器支持
  `[!NOTE]/[!WARNING]/[!TIP]/[!IMPORTANT]/[!CAUTION]` callout 标记（醒目色块），
  连续引用行合成一个 blockquote（锚定引用不再拆散框）。CLI `localtask reopen` 对
  done 任务的反馈同样写轮次 callout，并顺带补本轮完成总结（与面板同一份拼装口径，
  `src/shared/feedback-text.js` 收口）。

### Added

- **反馈只在链尖**（#144）：任务页反馈面板与目录行的反馈入口，只在任务没有派生
  子任务（无后续轮次/评论派生）时显示；旧轮次显示「已进入后续轮次」并给
  「去最新一轮 #N」跳转——避免在过去的轮次上反馈造成链的分叉。
  任务视图新增 `childCount`（派生子任务数）。

## [0.34.0] - 2026-11-09 模板可见域 + 全屏编辑 / 工具区编排 / 进程搜索口径

### Added

- **模板可见域（#128）**：模板带 scope（全局 `*` / 目录 `topic:` / 项目 `repo:` / 组 `group:`）
  与创建来源 origin_topic；设置页 scope chips（全局开关 + 定向加删 + 创建于标记）；
  组页 hover 出模板下拉面板——列该 topic 可用的模板、面板右下角新增模板；
  `GET /api/templates?topic=` 按可见域过滤（use ≠ edit：全局/项目/组条目只给用不给改）。
  存储迁移 v2→v3（`templates` 加 `scope`（默认 `["*"]`）与 `origin_topic`，零破坏）。
  运行时 flag 新增 `raw` 类型（值本身是数组/对象的透传，修「清空可见域被静默吞掉」）。
- **模板全屏编辑与工具区编排**：模板改为 settings 卡片 + `#/templates` 路由编辑；
  group/dir/task/doc 工具栏按 nx-ft 支持顺序/显隐编排（隐藏收入「更多」）。
- **进程面板搜索口径（#129）**：纯数字查询命中编号等值（#12）、编号前缀（12 → #120–#129）
  与标题逐位通配（12 ≡ 1*2，位序在即可）；带 `*` 按段顺序匹配；普通文本标题子串不变。

### Changed

- **进程卡右侧显示任务编号 #id（#127）**：原按重开轮次渲染「N楼」的口径纠正为编号本身。

### Fixed

- **仓库表操作列不再挤成两行（#152）**：行内动作改成编排工具区后按钮变宽，操作列
  换行——动作栏改为**不换行**（一行放不下时横向滚动），列宽重排：仓库 17% /
  文档 24% / 参考仓库 15% / 分组 12%，操作列 250px（其余列各让出宽度）。

- **正文空行的「输入…」提示语删除（#151）**：实时预览里空块视图态常驻
  「输入… Enter 新块 · 行首 / 命令」（CSS 生成内容）太吵——去掉；空块保留
  1.6em 最小高度、仍可点击进编辑态（编辑态 textarea placeholder 不变）。

- **设置页「任务工具」空分区删除（#150）**：该 tab 的正文早已不在渲染表里，
  点开只剩空白标题页——分区条目删除（timegoal / waitgoal 用法口径见 docs 与
  编辑页「时间目标」栏）。顺带清理设置页头部注释的重复行。

- **frontmatter 从实时预览整体隐藏（#149）**：组草稿首块的 `---\nboard:…\n---` YAML
  此前在实时预览里仍可点进编辑态（#113 只做了视图态留空）。现整块不渲染——
  不可见不可点，归属语义由页头「归属项目」下拉编辑、源码模式仍可见可改；
  块数组保留 FM（整表回写不丢组语义），data-i 坐标不变（ack 定位轨/块选区共用）。

- CI lint：group/settings 页两处 eslint 错误（未用解构 / 未定义 openPanel）；
  check-tdz 补齐「跳过多行解构参数」——解构模式的属性键（`catalog: catalogProp`）不是引用。
- 小修：repos 页 chip 选中态黑块改绿（#126）；总览收组任务（#125）；
  md 实时预览跨块选区统一删除/复制（#124）。

## [0.33.1] - 2026-11-09 skill 文档按 0.33.0 实况校准（仅文档）

### Changed

- **客户端 skill（assets/）**：kv-get 重写为「领取 → 读正文 → 取附件 → 完成」流程，
  补齐 wait 四种出口、任务级 timegoal、`close-many --ids`、reopen 派生新任务；kv-submit
  修正 `--global` 位置与 `--project/--board`，`delivered/queued` 为布尔；kv-repo / nx-kv
  校正 `board list` 字段、`repo ref` 命令与 `--matchTopic`。删除与 waitloop / timegoal
  重复且过期的 wait-workflow、timegoal-workflow。
- **开发 skill（.claude/skills/dev-nxkv）**：SOP 压缩为一条规则一句；领域模型改为 v2
  表结构（`attachments` / `task_attach` / `ref_attach`，`refs` 仅收 `.md`）；迁移规则改为
  `vN.sql` + `index.js` 边映射；提示词补共享 ctx 与区块模板列表；settings 页与底部
  状态栏只点结构变化。
- 命令与返回字段全部按 `help --json` / 临时库实跑校准：`instruction` 非任务正文、
  附件 `area` 取 `inline|area`、`close-many` 的 `--ids` 必填、`todo list` 返回对象等。
- 无业务代码、schema 或存储变更；并入 origin/main 尚未发版的改动（#111–#114：
  md 草稿与 @ 面板、撤掉 frontmatter 属性卡、总览扁平清单、仓库页按钮规范）。

## [0.33.0] - 2026-11-08 底部信息面板 / check 日志 / 用户侧收口 / 状态配色

### Added

- **任务页底部信息面板（VSCode 风，#81）**：附件 / check / 反馈收进底部面板，
  正文下方不再堆内容块，编辑区恢复完整高度。上沿 6px 拖拽线可调高（双击最大化/还原），
  面板头左上切 tab、右上两个控制钮（最大化↔还原 / 关闭）；关闭后底部常驻状态栏保留
  「附件 / check N / 反馈」入口与任务状态，点条目重开对应 tab；展开状态、当前 tab、
  高度按视图持久化到 localStorage。窄屏按容器宽度先省略状态标签、再省略条目文字。
- **时间目标每轮 check 日志**：新增 `localtask timegoal-log`
  （`GET /api/localtasks/timegoal-log`），返回时长、开始/截止、轮次数与每轮
  时间、已用/剩余、是否到点、当轮总结与进度；面板 check tab 逐轮展示，0 轮给明确空态。
- **用户侧直接完成/取消待领取任务（close-many）**：新增 `localtask close-many`
  （`POST /api/localtasks/items/close`），不要求先领取；只动 pending，done 写完成总结、
  cancelled 只改状态，已领取/已交付跳过。任务页「更多」与目录页多选均可操作。

### Changed

- **任务状态徽标配色**：侧栏任务子行与目录列表按状态配色——等=蓝、跑=青绿、完=灰、档=淡灰。
- **验收条去掉「通行」**：done 本身即终态；反馈仍是新开一条任务（原任务留档）。
- **并入 main 既有的 md 编辑器改动（#99–#109，原未发版）**：@ 附件选择面板、
  引用区并排原文、评论/反馈改为新开 md 编辑页、设置页重排等。

## [0.32.0] - 2026-11-08 附件模型 v2（存储版本 1→2，破坏性）

### Breaking

- **存储版本 1 → 2**：新增 `attachments`（资源统一表）、`task_attach`、`ref_attach`；
  删除空的 `task_refs` / `ref_relations`。升级为单向、不可逆。
- **升级前自动备份**：启动时先 `VACUUM INTO` 备份到 `~/.nx-kv/backups/`
  （`nxkv-v1-<时间戳>.db`），迁移失败不改库；备份保留最近 5 份。
- **旧台账不再是真相**：`manifest.json` 在迁移阶段入库，成功后改名为归档
  （不删除，留取证）；运行时只读 SQLite，不再读写 manifest。
- **附件清单以关系表为准**：正文 `![名](fileId)` / `nxkv://task|ref` 写法不变，
  但「挂在哪条任务/文档」由 `task_attach` / `ref_attach` 决定；正文只是
  `role=inline` 那部分的呈现。
- **refs 收窄为文档库**：只装 md（自有树相对路径或外部 md 绝对路径）；
  非 md 的外部文件在迁移时转为 file 资源，字节仍留在库外。

### Added

- **任务/文档附件区（v2）**：`attachments` + 关系表，支持 `file` / `url` / `task` / `ref`
  四类资源；正文入库即建边，不再等领取才解析。
- **CLI/HTTP 附件动作**：`localtask attach --path/--fileId/--url/--task/--ref`，
  `--no-embed` 只挂附件区不改正文；`localtask detach --purge` 在无人引用时删资源行与本机字节；
  `docs attachments` / `docs attach` 同口径。
- **面板附件区**：任务页与文档页共用 `AttachArea`，新增选择弹窗（拖拽、粘贴、
  URL、任务、文档），附件区与正文内嵌分开列出。
- **`attachment` 区块按类型渲染**：默认模板固定三段（总数 / 清单 / 取用方式），
  每条带类型子对象（`file` / `url` / `task` / `ref`），命令由变量给出；
  同步汇总单列 `attach.syncSummary`（旧 `attach.sync.*` 已移除）。

### Changed

- **task 型附件只存地址**：以 `target_key`（topic_key）+ `target_seq` 为地址，
  `taskId` 仅作本地 join；标题/状态实时读取，不存正文。任务改正文后领取方看到最新内容；
  purge 后地址仍可读并标注「已清理」。
- **附件 `name` 统一为短标签**：任务型为 `#seq 标题`（正文首个非空行去前缀、截 80 字），
  不再把整段正文写进 `name`；存量数据已按规则重算。
- **schema 治理**：迁移文件改为 `src/core/db/migrations/vN.sql` 不可变快照 +
  `index.js` 直接边/组合边规划；删除 `schema/001.sql`；新增决策文档与
  `scripts/check-schema-decisions.mjs`（已接入 `lint`）。

### Docs / Pending

- `.claude/skills/dev-nxkv` 同步迁移目录、附件 v2 与提示词变量口径；
  README、`docs/project&projectsCli.md` 同步附件模型说明。
- **导出二进制资源：维持现状（待定）**。`repo export --zip` 仍只打包
  `layout.json` + `docs/**`（md 文本），不打包附件二进制；是否增加二进制导出开关
  尚未决定，本轮不新增功能。口径记录见
  `docs/decisions/2026-11-08-attachment-model-v2.md`。

## [0.31.0] - 2026-11-07 仓库 key 必填 / ext 队列余量 / 持续 get 时长 / Fork 任务

### Added

- **`ext` 待领取队列区块**：交付文本新增「同主题还有 x 条待领取任务」及标题清单，
  由结构化 `ext.count/list` 用 `{{#if}}` / `{{#each}}` 渲染；队列空时整段省略，
  查询失败不阻断领取，只记入 `renderWarnings`。
- **`localtask fork`（#67）**：正文逐字复制为新任务，同时写入 `task_links`
  （`type=comment`）挂到源任务下，保留评论/反馈链；源任务不动，不继承时间目标与依赖。
  面板「更多 → Fork 任务」、`POST /api/localtasks/fork` 同口径。

### Changed

- **仓库 key 变为必填（行为变更，Breaking）**：删除 `local/<名字>` 兜底，key 只能
  显式给出或由远程地址归一化（`ssh` / `https` / 带 `.git` / 带 user 统一成
  `host/owner/repo`）。无 key 且无 remote 的登记和导入直接报错，不再静默生成。
- **仓库编辑/新建面板显示 key（#原需求）**：远程地址自动填充 key 且可手改；
  key 重复时点名冲突仓库与 path，不加后缀、不覆盖；导入布局在差异检查阶段校验
  key 必填与包内重复。改已有 key 需二次确认（外键级联，文档目录需手动迁移）。
- **持续 get 指令带阻塞时长（#66）**：`waitForTask` 把项目级 `getLoopWaitMinutes`
  透传进 `getloop` 模板，`{{getloop.waitMinutes}}` 可用；默认文案明确
  「有活立即返回，没活每轮最多阻塞 N 分钟，直到 timeout」。
- 版本号升至 0.31.0（0.x 下 minor 视作行为变更；存量仓库与已有 key 不受影响）。

### Docs

- README/docs 补充 key 必填与 remote 归一化、`ext` 区块、`{{getloop.waitMinutes}}`。
- `.claude/skills/dev-nxkv` 同步 repo key 规则、fork、ext 六区块与验证口径。

## [0.30.1] - 2026-11-07 目录多选批量操作 / 组上下文作用域收敛 / 参数清单

### Added

- **目录任务表支持多选批量操作（#62）**：每行勾选、表头全选、选中行高亮与批量操作条；
  可批量软删除任务，也可批量取消**待领取**任务（已领取 / 已交付 / 已取消自动跳过，
  取消为终态、原文留档）。新增 `POST /api/localtasks/items/cancel` 与
  `localtask cancel-many`。
- **设置页提示词模板恢复只读「可使用参数」清单（#63）**：每个区块编辑区下方按区块
  列出该区块实际可用的参数（参数名 + 一句含义），只做速查，不含引擎名、语法教程、
  示例模板与成段说明。

### Fixed

- **组上下文作用域收敛（#64）**：交付时的项目组材料只挂正文 frontmatter 带 `board`
  的**组任务**，且只挂它归属的那一个组；单 repo 主题里提交的纯项目任务只带项目介绍，
  不再把仓库所属组的材料串进来，避免同仓库多组时错挂。

### Changed

- 版本号升至 0.30.1。

## [0.30.0] - 2026-11-07 提示词模板体系改造（Handlebars + 每区块列表）

### Changed

- **提示词模板改用 Handlebars 4.x 渲染（替换自研解析器）**：原生支持
  `{{#if x}}…{{else}}…{{/if}}` 与 `{{#each list}}…{{/each}}`，关闭 HTML 转义，
  单遍渲染（插入正文里的 `{{…}}` 逐字保留）。列表类变量改为**结构化数组**
  （`repo.docs` / `group.peers` / `group.docs` / `attach.list` / `groups`），
  由模板循环组织，服务端不再预拼多行文本放进变量。
- **旧写法不再兼容（Breaking）**：删除 `{{#repo}}…{{/repo}}` 这类旧闸门的兼容
  （含 `blockHelperMissing` 覆盖）、旧列表占位符自动改写、`{{attach.sync}}` /
  `{{attach.syncText}}` 别名与 `{{block.content}}` 旧包装。不再维护新旧两套语法：
  保存时直接拒绝并提示改用 `{{#if}}` / `{{#each}}`；运行期遇到按坏模板回落该区块
  内置模板，并在返回载荷的 `renderWarnings` 说明原因。**旧模板不保证可用**，
  迁移时只保留语法有效的旧模板（旧语法模板跳过）。
- **每个区块各自一份模板列表（设置面板重构）**：context / attachment / timecheck /
  ack / getloop 各自有独立的模板列表页，可在列表内新建、编辑、复制、删除，
  并指定该区块当前生效的那一个，保存即生效；不再有「全局模板集合 + 整体切换」，
  `activePromptTemplate` 概念已删除。每个区块始终保留一个**系统内置模板**
  （不可删除、不可编辑，可恢复内置）；用户模板删光后按内置模板渲染，不会出现空区块。
  各区块仍共用同一份 ctx；全局设置（`appendMode`）整体生效。
- **设置页不再展示引擎与语法说明**：去掉变量字典、示例片段、引擎名称与语法讲解，
  页面只保留模板编辑、启用与列表操作；语法 / 变量说明只写在 skill 与 `docs/`。
- 内置的上下文 / 附件 / timecheck / ack / getloop 模板全部用新语法重写。

- **设置拆成两个独立模块**：左侧分区改为「任务模板」（任务正文骨架，纯字符串槽位）与
  「提示词模板」（每区块模板列表 / 启用项）两块，不再混在同一个「模板管理」里；
  分区与子页签仍是**点击才切换**，不随鼠标悬浮跳页。
- **领取任务的系统上下文默认按 XML 区块追加**：附件识别、时间目标状态 / check 指令、
  组 / 项目上下文、ack 汇报指令各包独立标签（`<nx-kv.attachment>` 等，整体再包 `<nx-kv>`），
  agent 能一眼分清系统内容与 `task.text` 原文。可在「设置 → 提示词模板」切换
  `xml` / `plain`（`plain` = 按空行直拼的逐字行为）。
- **提示词渲染模型收敛为「一份共享入参列表 + 每区块模板列表」**：所有区块模板共用同一个
  ctx（`repo.*`、`group.*`、`task.*`、`attach.*`、`goal.*`、`getloop.*`、`source/summary/
  cwd/name/params`）；每个区块由自己的列表 + `active` 指定生效模板，标签与输出顺序由系统编排。
  撤掉 v2 的区块对象（`items` / `wrapper` / 每块独立变量表 / 预设）与 `{{block.content}}`。
- **ack 是完成指令的唯一出口**：缺省注入「完成之后必须调用 `nx-kv localtask done --id {{task.id}}`」，
  在 ack 区块列表里直接看到、复制修改或恢复内置。**旧 `rule`（回调提示词）区块已删除**，
  `--suffix` / `--no-suffix` / `--reset-suffix` / `--suffix-add` / `--suffix-remove` /
  `--suffix-list` 与 `taskSuffix*` 视图字段一并移除；旧数据里的 rule 模板（含 `lt.taskSuffix`
  与残留的 `blockTemplates.rule`）在首次读取时**并入 ack**（与 ack 当前生效模板按空行拼接），
  不静默丢内容；写盘后 `lt.blockTemplates` 不再出现 `rule` 键。
- **领取交付的上下文只留业务信息**：压缩工具 / 机制说明，只保留项目与组业务上下文
  （组定位、本项目在组内位置、成员与参考文件）、时间目标状态与必要执行信息。
- **提示词模板改为「每区块独立列表」的配置页**：每个区块各自新建 / 复制 / 删除 / 启用 /
  编辑，保存即生效；内置模板常驻且不可删，删光用户模板后仍按内置渲染。
  旧 `appendMode/xmlBlocks`、`deliveryTemplate`、`attachTemplate`、`taskSuffix`、`ackPrompt`
  （以及旧的整组 `promptTemplates` / `activePromptTemplate`）只作为**首次迁移来源**，
  迁入各区块列表后不再读写。
- **内置任务模板扩充**：除默认模板外新增「缺陷修复 / 功能开发 / 调研任务 / 文档修订」
  四套带槽位默认文字的骨架，模板列表可直接选，不再只有单一空壳。

### Added

- `nx-kv localtask config --append-mode xml|plain`：CLI 侧配置全局追加模式。
- `nx-kv localtask config --block-templates '<JSON>'`：CLI 侧整体/按区块更新
  「每区块模板列表 + 生效项」（与设置面板同源）。

## [0.29.0] - 2026-11-07 存储层全量迁移 SQLite（nxkv.db）

### Breaking（升级前必读）

- **存储层整体迁移 SQLite**：所有业务数据（队列 / 任务 / 仓库登记 / 看板 / 组成员 /
  队列绑定 / 时间目标 / 模板 / 设置偏好）从 `~/.nx-kv/*.json` 迁入 `~/.nx-kv/nxkv.db`
  （单文件库，WAL 模式）。首次启动自动一次性导入；导入成功后 legacy JSON
  改名 `*.migrated-<时间戳>.json` 保留（不删），迁移失败整体回滚、JSON 一字节不动。
  **迁移是单向的**：装回 0.28.0 读不到新库，回退需手动把 `*.migrated-*` 改回原名。
- **engines 抬升 Node >= 22.13.0**：存储使用 Node 内置 `node:sqlite`，
  22.13 起不再需要 --experimental-sqlite 标志。低于此版本直接拒绝启动并给出指引。
- **任务状态词表统一**：`pending / claimed / done / cancelled` 四个词全链路唯一
  （库 / API / CLI / 前端 / 测试断言）。旧词映射：`consumed`（有交付结论）→ `done`、
  `consumed`（无结论）→ `claimed`、`archived`（有结论）→ `done`、
  `archived`（无结论）→ `cancelled`；待领取的正判定只认 `pending`。
- **队列身份改为 (cwd, group) 的派生值**：旧 key（目录名 sha1）一律失效、不做别名
  解析——所有引用旧 topic key 的地方（脚本 / 面板书签）需要重新寻址（按 cwd）。
  **同一目录可以按不同组各开一条队列**（(cwd, group) 唯一）。
- **重开 / 搬队列改为派生模型**：reopen 与搬队列不再就地改任务，而是软删原任务 +
  派生新任务（task_links 连线，旧任务交付事实定格）——**任务编号会换**，历史引用
  （脚本里写死的 task:<key>:<id>）按 task_links 找新号。
- **目录级 timegoal 与任务级 goal 分家**：任务级目标进 goals/goal_checks 表
  （删任务级联删）；目录级目标随库走。legacy timegoals.json 里纯队列级目标
  （键无 task: 前缀）按裁决**丢弃并报告**。
- **config.json 只剩凭据 5 项**（baseUrl / token / email / userId / groupId）；
  偏好 4 项（autoSyncAttachments / attachmentsDir / gitRepoRoot / gitDevRoot）进
  settings 表。手改 config.json 的偏好不再生效，用 `nx-kv setting set`。
- **内置模板可编辑**：builtin 模板的骨架不再锁死（仍不可删）；用户改动重启保留，
  出厂文本不再自动覆盖回来。
- **新增 `nx-kv repo bind-topics`**：把迁移时挂在哨兵仓库（__unbound__）上的队列
  按路径前缀绑回真实仓库（默认预览，--apply 落盘；最长路径前缀优先）。
- **删除旧存储 env**：NX_KV_TEMPLATES_STORE / NX_KV_TIMEGOAL_STORE /
  NX_KV_SESSIONTASK_STORE 下线；NX_KV_LOCALTASK_STORE / NX_KV_REPOS_STORE 保留
  （测试隔离机制，映射到所在目录的 nxkv.db）。

### 建议版本号

本次发布建议以 **0.29.0** 起跳（存储不兼容属于 minor 内 breaking；若按 1.x 语义
应为 1.0.0——团队按 0.x 惯例持续发布，minor 位即 breaking 位）。

## [0.28.0] - 2026-11-06 组任务详情路由 + 组锚定页全链路（任务 #86）

### Added

- **组任务详情有了自己的路由 `#/group/<boardId>?task=N`（任务 #86 反馈）**：
  点组任务不再跳进成员项目的 `#/dir/...`——详情页挂在组页之下，面包屑
  `[ 组名 / #N ]`、左上 ← 回组页。任务物理上仍落在成员队列（打开寻址按
  boardMark 优先、撞号退首个命中，与组页「本组任务」同一套原语），只是
  **视图身份锚在组上**：刷新 / 冷深链 / 复制地址都能原样复现这一屏。
- **组页「新增任务」走组路由**：新草稿种在组作用域、从 `#/group/<id>?task=draft-N`
  打开（带 board/project frontmatter）；页内「更多 → 新任务」「导入 .md」同口径；
  草稿提交转正后**留在组路由**（`?task=N`，地址与页签一起换），不再弹回目录路径。

### Fixed

- **进程面板「跟着变化」改成有意的跟随（任务 #86 反馈的另一半）**：主区切到
  组任务页时，已打开的进程面板跟着切**组模式**（按组聚合，config.groupKey）；
  切回目录任务页再翻回目录模式——双向对称，与 #33「进程跟着主区走」同语义。
  此前的翻面是事故：openPanel 给进程面板同步 config 时组锚定页的 dirKey 是
  undefined，`{dirKey:''}` 直接把它打回全局任务池。
- **主区单面板位复活**：clearMainPanels 的浮窗守卫写的是 `if (getWindowId())`——
  新版 flexlayout 里主窗页签的 getWindowId() 也返回真值（主 layout 自己的 GUID），
  守卫把主区页签全判成浮窗、清场变空转，主区页签越堆越多（组任务页与详情页
  来回点就叠一对）。现在只认 `'float'`（popoutTab 开的浮窗窗口 id 恒为它）；
  同时把「先清场后落签」改成「**先落后清**」——先清会把唯一 tabset 清空，
  FlexLayout 自动删空 tabset，新页签没地方落、静默丢失（主区一片空白，探针实测）；
  设置浮窗借道主区时不清场（`_float` 标记），popout 后主区还留着自己的内容。
- **面板去重按序无关签名**：openPage 拼的 config 键序和路由反推的不一定一致
  （`{task,groupId}` vs `{groupId,task}`），JSON.stringify 对键序敏感——同一页签
  裂成两块。findOpenPanel 与地址回写改用排序后的 configSig 比较；undefined 字段
  跳过，保持「`task:undefined` ≡ 缺省」的旧等价。
- **组成员寻址桥接到仓库 key**：`/api/boards` 的成员 key 是**仓库 key**
  （`probe86/nx-kv`），队列行的 key 是 owner 哈希——两个键空间，直接拿成员 key
  比行 key 会把整队滤掉（表现为「找不到任务 #N」）。findGroupTask 改按
  `r.repo.key`（全 app 与组页/任务页同款桥）匹配，行无 repo 时退行 key 兜底。
- **存坏的布局读盘自愈（maincontent 白板的直接病因）**：主区最后一个页签被关/清
  的瞬间，FlexLayout 把空 tabset 从活模型里自动删除——坏窗口期 saveModel 把
  「没有主区 tabset」的布局存进了 localStorage，此后每次加载主区永远白板：
  openPanel 的主区分支找不到落点，点什么都开不出来。loadModel 补一枚
  healMainTabset：布局里没有任何装着内容页签的 tabset 时（空 tabset 和纯目录
  tabset 都不算），补回带「开始」页的 `ts_main`（插在 ts_right 之前），落位后
  由路由页自然替换。老布局里目录+内容混装的 tabset 仍视作主区、不动。

## [0.27.1] - 2026-11-06 项目组任务不再混进项目侧（两种走向分流）

### Fixed

- **项目组的任务不再混进项目侧的列表与计数——两种走向分流（任务 #85）**：
  本产品有两种仓库归属（项目 / 项目组）。组任务（正文 frontmatter 带 board）物理上
  落在成员项目队列里——agent 按目录领取、CLI `localtask list` 照旧全量可见，**物理
  队列没动**；但面板此前把它当普通项目任务：仓库页任务表、侧栏仓库行徽标与子任务、
  总览的计数与批量清单、进程面板目录模式、编排画布目录模式全都显示并计数。现在
  服务端在任务行上标注 `boardMark`（normalizeTask 解析 frontmatter.board，API / CLI
  一并透出），前端项目走向的各面统一剔除组任务；侧栏组行徽标同步改为「成员队列里
  指向本组的组任务待领取数」（与组页「本组任务」同口径——以前按成员队列整队求和，
  成员项目的纯项目任务也被算成组内待领取，同一仓库属于两组时还会重复计数）。

## [0.27.0] - 2026-11-06 提示词模板体系收口（变量字典 + 附件模板）+ 交付提示词修复

### Added

- **设置页「变量字典」：全部提示词模板的占位符聚到一页（任务 #82）**：提示词 / 模板栏
  新增首页（打开默认落在它）——先列模板清单（七份模板各管什么、在哪配，含项目级
  getLoop 与暂不可配的任务级 check 指令），再分四张变量表：通用（task / source /
  summary / cwd / name / params）、项目 / 组（repo.* / group.* / groups 与各自段落闸门）、
  时间目标、附件段。占位符语法（Mustache 同形子集、`{{#sec}}…{{/sec}}` 段落闸门、列表
  预拼接、空壳组整段不渲染）一并写进页头——先认识变量，再动手改模板。
- **附件段提示词可配（任务 #82）**：交付里的〔附件〕段（附件清单 + 本地路径 / 图床 id +
  拉取命令 + 云端同步详情）从硬编码升级为模板——设置页「附件提示词」子页签编辑，
  留空 = 内置默认（历史输出逐字节不变）；附件段带本地路径，不能关。可用变量
  `{{attach.count}}` / `{{attach.list}}` / `{{attach.sync}}` + `{{#attachSync}}` 闸门（本次
  没跑云端同步整段消失）+ 通用 `{{task.*}}` / `{{source}}` / `{{summary}}` / `{{cwd}}` /
  `{{name}}`；渲染失败自动回退内置默认，附件交付永不因模板写坏而丢。
- **时间目标暴露可运算字段（任务 #82）**：回调 / ack / getLoop 模板里的 `{{goal.*}}` 新增
  `{{goal.remainingSec}}` / `{{goal.remainingMin}}`（向上取整）/ `{{goal.overtimeSec}}` /
  `{{goal.reached}}`——此前只有人话的 remainingHuman，模板层没法写「剩余不足 N 分钟
  就先收尾」这类条件。目录级目标本来就有这些字段，任务级（`--duration`）从截止戳补
  算；已有字段不覆盖，解析不了就不动。

### Fixed

- **仓库页面包屑不再挂组前缀——与侧栏的「独立模块」语义对齐（任务 #84）**：
  侧栏 2026-11-03 起仓库就是平铺的独立行（项目组只是指向它的指针），但左上角
  面包屑还按旧容器语义拼组名——侧栏里的「单独仓库」一进面板又变回
  `[ nx/nx-kv/#81 ]`，两个视图自相矛盾。根因在面包屑上下文：仓库路由也从
  `repo.boards[0]` 回落取组名，只要登记过组就带上前缀。现在仓库页 / 任务页
  面包屑只到仓库（`[ nx-kv ]` / `[ nx-kv/#81 ]`），目录页「←」兜底回总览
  （不再回组页）；组名只在组实体自己的页面出现（App 的面板命名同步收口）。
- **自定义交付模板从未生效过（#62 遗留，#82 排查附件模板时两进程实测抓到）**：
  store-io 的 settings 白名单重建漏了 `deliveryTemplate`——面板保存成功、写盘成功，
  但**每次读盘**重建 settings 时这个键被直接剥掉（业务 store 不缓存，读回即丢），
  交付永远渲染内置默认，且全程无任何报错。`deliveryTemplate` / 新增的 `attachTemplate`
  一并钉进白名单，回归单测锁死「落盘后重读不丢」。
- **设置页提示词栏的「关闭」不再伪装成退出（任务 #80）**：它排在「保存 / 撤销改动」
  一排里，看着像关掉设置面板，一点却把全部已配置条目清空并停用（保存后不可恢复）——
  反直觉且易丢配置。改名**「停用」**（红色危险样式，悬停说明后果），已有条目时先弹
  确认框（列出将删除的条数，取消即不动作）；空列表无需确认直接停用。
- **空壳项目组不再向交付提示词喷空标签（任务 #81）**：组只要登记了定位 / 组介绍 /
  组内位置 / 参考文件 / 有描述的成员之一，照常渲染组上下文；仅有成员名单（全员无
  「组内描述」）的空壳组——如只有两名成员却什么材料都没配的组——其「项目组上下文」
  整段不再出现，不再印出「组定位：」「组介绍（）：」这类零信息空标签，也让不在任何
  组的仓库与「被归了组但组里没料」的仓库交付观感一致。多组归属时跳过空壳组、选第一
  个有料的当主组。排查确认：组成员判定一直是显式名单（前缀自动归组废除后无隐式归属），
  单独仓库的交付本身不含组信息；本次修的是模板化（#62）时丢掉的空值逐行判空。

## [0.26.1] - 2026-11-05 任务页头部收敛 + `skill install --all`

### Added

- **`skill install --all`：一次装齐包内全部 skill，且直接覆盖**。以前要给本机装全
  只能逐个点名或按 `--group` 一组一组来（组表是别名，漏登记的 skill 就装不上）。
  `--all` 的范围由 `assets/` **目录扫描**决定——事实源是 `assets/<x>/SKILL.md`，
  新增 skill 忘了写进 `groups.json` 也照样装得到。覆盖是隐式的：不用再补 `--force`，
  目标目录会被删掉重建，与包内版本对齐（要保留本地改动就别用 `--all`）。
  `--all` 与 `<name>` / `--group` 互斥，同时给会直接报错。

### Changed

- **评论 / 反馈不再丢数据（任务 #79）**：回写后的正文**第一个区块永远是完整的之前的任务**，
  接着才是引用字符（`> 锚定：`）和评论。此前面板拿会话编辑器里的正文当 base 整篇拼回去
  重写——会话 doc 过期（别的会话改过 / 上一轮重开追加过 / 首轮未加载完）时，盘上新内容
  被旧正文覆盖，「评论一次丢一次」。
  - `localtask reopen`：反馈不带 `text` 时由**服务端**把反馈段原子追加到盘上当前正文
    （新增 `--feedback-heading` / `--feedback-bold` 覆盖段名与加粗口径；缺省
    comment=反馈修改/不加粗，reopen=验收反馈/加粗）；显式 `--text` 整篇替换口径不变。
  - 面板划选评论：干净态（无未保存编辑、无附件片段）不再传 text，走服务端拼装；
    带未保存编辑 / 附件片段时先取服务端最新正文再整篇回写；拿不到正文直接中止并提示，
    绝不发空壳回写。
  - 验收反馈（新开任务）与列表页重做：base 同样先取服务端当前正文（原取 rows 快照 /
    会话 doc）。
  - 段名 / 锚定 / 加粗口径收口 `src/shared/feedback-text.js`（服务端与面板共用一份）。
- **任务页头部收敛（任务 #78）**：头部只留「模式 · 时间目标勋章 | 新任务 · 提交 · 更多」——
  任务链 / 预览提示词 / 插入图片 / 添加附件 / 导入 / 克隆 / 评论 / 存草稿 / 删除 / 总览 /
  进程 / 原文 / 快捷键全部收进「更多」菜单；MD 格式条撤出头部（划选浮条 + 行首 `/` 命令 +
  Ctrl/⌘B 等快捷键已覆盖）；时间目标不再占一整行——设置进「更多」菜单顶部编辑，
  设了目标外部以勋章（⏱ 时长）回显、点勋章同样展开菜单，没设目标零噪音。

## [0.26.0] - 2026-11-05 ack 与评论统一回写原任务 + 任务链可视化

### Changed

- **修正 ack 与评论机制（任务 #74）——推翻 v0.24.9 的「重开即新建」方向**：验收反馈与
  划选评论**就地回写原任务**（同一编号、同一 md），不再新建队列行 + 归档旧任务。
  「新建任务」会把同一件活拆成多条待领，验收 / 评论闭环断在新号上；现在闭环回到同号。
  - `reopenTask`：旧态压进 `history[]` 链（起点 → 反馈 / 评论 → 当前），正文 = 原正文 +
    上一轮完成总结 + 本轮反馈；清领取 / 完成标记回 pending，等再领（同号继续）。
  - `archived` 状态仍保留给旧口径（#59 fork 取代）的残留行，但不再由 reopen 写入。
  - **评论与反馈都支持附件 / 图片**（划选评论入口同样可带图，走附件链路）。
  - 评论入口新增 `quote`（划选原文）与 `kind`（reopen / comment）参数，
    `localtask reopen --kind comment --quote "…" --feedback "…"`。
### Added

- **任务链可视化（弹窗）**：编辑页可打开本任务的链——`history` 节点（起点 / 反馈 / 评论 /
  当前）按时间排列，点任一节点**旁路只读查看那一轮的正文**（页签带 historyId 只读形态）；
  旧 `forkOf` 派生链（祖先 + 子任务）继续兼容显示。`localtask chain --id <n>` 人读输出同步
  改为以 history 节点为主。

> 与 v0.24.9 的关系：那版把「重开」改成了「新建任务 + 归档」，实践下来验收 / 评论闭环断在
> 新号上（#74 要求统一回写原任务、历史用链可视化），本版改回就地重开，历史不丢（history 链）。
## [0.25.0] - 2026-11-05 新建任务不再丢上下文 + 交付预览 + 存储层收口

### Added

- **编辑页「更多 → 预览提示词」**（任务 #65）：发布前可看「agent 执行 get 会收到的完整提示词」——原文（可复制）+ 段落来源 + 开关状态。整条链路复用真实领取的 `buildTaskDelivery`（预览 = 真实交付，逐字一致），零副作用（不领取、不写盘、不启动 timegoal 计时）。CLI 同步开放 `localtask preview` 动词，草稿可 `--text` 直接预览。
- **`core/json-store.js` 统一存储原语**（任务 #66）：把复制了 6 份的「串行写队列 + tmp+rename 原子写 + Windows EPERM/EACCES 退避 + 损坏隔离」收口为一个原语（`createJsonStore` / `atomicWriteText` / `atomicWriteTextSync`），localtask / repos / timegoal / templates 四个 store 已接入（语义逐一对齐）；为后续迁 SQLite 做代码隔离——届时只换这一层 driver，业务调用点一行不改。
- **任务链**（任务 #69）：评论生成 / 验收反馈重开派生的新任务统一带 `forkOf`（'队列key:编号'）+ `forkKind`（reopen / comment）落在队列行上（此前面板划选评论只有正文 frontmatter 弱链，CLI 查不到）。新增 `localtask chain --id <n>`：一条任务的祖先链 + 全部子任务一次查清（跨主题）；`localtask add --fork-of` 支持显式派生（父任务必须存在，虚链发布时报错）。
- **任务克隆**（任务 #70）：编辑页「更多 → 克隆任务」与 `localtask clone --id <n>` ——以现任务为模板快速复制正文成一条新任务（同主题；全局任务仍进全局池）。**不带派生链**、不继承时间目标与依赖（开新活，与评论/反馈的链式派生划清界限），源任务不动。
- **附件预览**（任务 #71）：编辑器里的图片可**点击放大**（灯箱，Esc / 点遮罩关闭）；PDF 附件**点击内置预览**（浏览器原生查看器 + 下载按钮）；其它类型（docx/zip/…）维持点击下载。文档级委托实现，编辑预览 / 旁路原文 / 弹层等所有渲染面通用。
- **项目组进程面板显示整个项目组**（任务 #72）：组页「进程」的聚合口径从「组发布的任务（frontmatter.board）」扩为**成员项目队列的全部任务**（项目归属按队列对应的成员）；非成员队列里组发布的旧任务仍兜底收录，按项目筛选、跨队列批量删除不变。
- **组页任务点击改为就地开页签**（任务 #72）：点组里待领取 / 已领取的任务不再走路由跳转到项目页面，改用与目录页 / 编排面板同一套 `openPage`——在工作区开任务页签，组页保持原位。

### Fixed

- **在任务页「更多 → 新任务」新建的任务不再丢工作组 / 归属项目上下文**（任务 #64）：
  原来只是开一个新页签（草稿号），草稿正文是空模板、**没有 frontmatter**——于是组内
  任务里新建的任务落进本目录队列，而不是组里那个项目（组页「新增任务」一直是带
  frontmatter 的，两条路径口径不一致）。
  - 现在与组页同一套口径：正文 = 模板默认正文 + frontmatter（board / project 跟着当前
    任务走），落点仍由服务端按归属推导。
  - 编辑体验一致：两条新建入口的正文骨架、归属展示、提交路径完全一致。
- **预览接口 404 给出可操作引导**（任务 #65 验收反馈）：正在跑的旧 serve 进程没有新路由
  （HTTP 路由在启动时加载、页面资产现读磁盘），面板点「预览提示词」会报「接口不存在」——
  现在检测到该错误会提示重启面板 serve 进程（刷新页面无效）。
- **panels.json 登记改原子写**（任务 #66）：半途被杀不再留下半个 JSON 把面板注册表清空。

### Changed

- **内置 skill 资产精简**（任务 #67）：assets/ 里的 skill 只保留 agent 用 CLI 的方法，
  删去开发知识（后端实现、工具演进史、弹窗实现细节）与 Web UI 操作路径（面板按钮位置、
  「Web 端操作」整节等），保留行为事实与 CLI 入口；修正陈旧引用与旧 skill 名。

## [0.24.9] - 2026-11-05 侧栏显示编排真的生效了

### Fixed

- **「侧栏显示」配了不显示却仍然全部显示**（任务 #61 验收反馈实测，两个根因）：
  - 隐藏清单以前**只过滤仓库行**，项目组行根本不受它管——勾掉项目组在侧栏看着完全没反应；
    现在看板行也走同一份隐藏清单（components/sidebar/model.js）。
  - 设置面板那一栏以前**直接写 localStorage**，而侧栏拿的是 App 里的 React state，
    不会重读——改成走 app.patchPrefs（写 state + 落盘），勾完立刻生效。
## [0.24.8] - 2026-11-05 仓库 key 迁到远程派生

### Changed

- **仓库 key 统一到「远程派生」**（任务 #63）：key 的标准是 `github.com/<owner>/<repo>`
  这类**远程派生**形态，`local/<目录名>` 只是没有 remote 时的兜底。
  - 新增 `scripts/migrate-remote-keys.mjs`（幂等、可重跑、**先备份**）：读每个仓库
    本机 checkout 的 `git remote get-url origin`，用**仓库模块同一套派生**算出新 key，
    并迁移全部引用——看板成员表 / 组内描述 / 组绑定描述、文档树路径、任务正文 frontmatter
    的 `project` 与 `projectIntro`、文档正文里的旧路径引用。
  - 用法：`node scripts/migrate-remote-keys.mjs --board nx`（预演）、`--all --apply`（真改，
    写盘前备份到 `~/.nx-kv/backup/rekeys-<时间戳>/`）。
  - 已在本机跑过：23 个仓库迁到远程 key（文档树搬家 6 个文件、任务正文改写 91 条）；
    剩下 4 个（br_tb / fr / sl / wb）本机没有 git origin，保持本地 key。

> 注意：云端清单（todo）里的任务正文若也带 `project: local/…`，需要单独同步——本轮只迁
> 本机仓库登记 / 文档树 / 本机任务队列。
## [0.24.7] - 2026-11-05 侧栏：仓库是模块，组是指针

### Changed

- **侧栏按「仓库是独立模块、项目组只是指向仓库的指针」重做**（任务 #61 验收反馈）：
  - **组行不再铺成员**：项目组行下面是空的（叶子），不列它指向的仓库。
  - **仓库行平铺**：每个仓库都单独一行、**不缩进**在组下面；而且**永远不因为被某个
    组链接就从侧栏消失**（上一版正是这个毛病：链接过的仓库不见了）。
  - 仓库行不再带「所属组」小标签——回到上一版的观感：组与仓库在侧栏里是两类并列的
    条目，关系由组那一侧表达。
  - **设置面板新增「侧栏显示」一栏**：勾掉哪个项目组 / 项目，侧栏就不显示哪个
    （登记与数据都留着，随时勾回来）——菜单式的显示编排。

> 上一次改动（v0.24.5）把仓库缩进排在组下面并加了组标签 —— 那是把「组」当成了容器，
> 与「组只是指针」的模块化口径相反，本次按反馈纠正。
## [0.24.6] - 2026-11-05 交付提示词模板化 + 外部参数平面扩展

### Changed

- **交付给 agent 的提示词改成「模板 + 占位符」，并在面板上可见可改**（任务 #62）：
  领到组内仓库的任务时，交付文本 = **原始提示词（正文逐字）** + **组 / 项目的关键路径**
  （组 / 项目的描述本身就是本地 markdown，给的是磁盘真实路径，agent 拿到就能读盘）。
  - 新增 `tasktool/delivery-template.js`：默认模板逐字复现改造前的输出口径；ctx 只给
    **数据**，措辞归模板（`{{repo.*}}` / `{{group.*}}` / `{{task.text}}` / `{{goal.*}}`…）。
  - 模板存设置里（`settings.deliveryTemplate`）：CLI `localtask config
    --delivery-template "…"`（`--reset-delivery-template` 恢复默认）；面板设置 →
    「提示词 / 模板」→「交付上下文」一栏，多行编辑 + **占位符清单**。
  - **领取引擎支持平面扩展**：`localtask get` / `wait` 新增 `--param k=v`（可重复 /
    逗号分隔），参数进 ctx 顶层（`{{k}}`）同时归拢在 `{{params.k}}`；内建同名键不被覆盖。
  - 渲染器（`core/instruction-template.js`）段落名推广到**任意名字**（`{{#repo}}`、
    `{{#group}}`…）：`goal` / `task` 缺失即丢弃的旧语义不变，其他名字在 ctx 里显式给了
    键才按值取舍。

> 评估文档：`plan/cli-get-template-eval.md`（现状评估 + 设计 + 遗留建议）。
## [0.24.5] - 2026-11-05 侧栏支持单项目

### Changed

- **左边支持「单项目」，分组是逻辑组**（任务 #61）：侧栏不再只给组行——
  **每个项目都单独成行**，可以直接点进去单干；组（看板）只是给项目贴的**逻辑标签**，
  不再是容器。
  - 项目行带上所属组的小标签（一个项目可属于多个组，标签显示全部）。
  - 组行仍然是聚合入口（组内待领取总数 + 成员数），点进去进组视图。
  - 行序按组归拢：组行在前，它归属的项目紧随其后（缩进），未归组的项目排在最后。

  （此前 2026-11-03 的改版把成员收进组行当叶子——组里的项目在左边点不到，
  没法「按单项目」干活，这次恢复单项目入口。）
## [0.24.4] - 2026-11-05 进程面板做减法

### Changed

- **右边的进程面板砍掉「假进度」与重复统计**（任务 #60）：
  - 卡片下方那 **5 个阶段状态**（接收 / 解析 / 执行 / 验证 / 回填）删掉——那是按
    任务状态**推断**出来的固定流水线，百分比也是按阶段序号算的**假进度**，不是
    真实进度。每张卡改成一个状态点 + 状态文案（待领取 / 执行中·待回填 / 已完成）
    + 计时，一眼看得懂。
  - 顶部统计从「并发 / 跑 / 等 / 完」+ 大百分比 + 进度条，收成**三个真实状态**
    （进行中 / 等待 / 已完成）+ 一条**真实**进度条（已完成 / 总数）。
  - 卡片上多余的 `md` 类型标签去掉，底部说明收成一行。
  - 状态模型（`modules/md/md-parse.js`）同步去掉 `pct` / `stageIdx` 与
    `STAGE_LABELS`——真实状态只有三种：待领取 / 执行中 / 已完成。
## [0.24.3] - 2026-11-05 任务状态单向 + 重开即新建

### Changed

- **重做 / 加评论不再「把同一条任务打回重新开始」，而是新建一条任务**（任务 #59）：
  用户提修改意见时，旧任务**归档留档**（原文、上一轮完成总结、完成标记一个字不动），
  队列里**新建一条待领取任务**（正文 = 原正文 + 上一轮完成总结 + 本轮反馈），
  `forkOf` 指回上一条、`supersededBy` 记在旧任务上。
  - **状态单向**：`待领取 → 已领取 → 已归档`，**没有回退边**——完成等待验收之后
    不会再回到「重新开始」。
  - 归档是终态：不再算待领取（不会被再派发）、不能再重开；作为上游依赖时视为
    「已了结」，不再挡住后来者。
  - 新任务继承同一件活的约束：时间目标（新一轮从再次领取重新计时）、闸门、上游依赖。
  - 面板：重做 / 评论后开**新任务的新文档**，旧文档留档；任务列表新增「已归档」
    状态（徽标「档」），归档任务不再算进行中。
## [0.24.2] - 2026-11-05 描述改成 md 列表

### Changed

- **仓库 / 项目组的「描述」不再是孤零零一篇 md，而是一个 md 列表**（任务 #58）：
  介绍文档集 = **主篇**（介绍目录的 `index.md` → 没有目录则旧单文件 `repo/<key>.md`
  → 再没有则绑定的外部文件）+ **其余各篇**（介绍目录里的其他 md，含 `reference/` 补充说明）。
  - 交付层（agent 领任务时拿到的组上下文）：项目介绍 / 组介绍都按「主篇正文 + 其余各篇
    的可读路径」呈现，并标出「N 篇」；项目自己登记的补充文档也给出可读路径。
  - `repo knowledge --md`：介绍按列表输出（主篇正文 + 其余各篇路径）。
  - `repo doc list`：主篇 + 目录补充篇 + 登记的补充篇，一起列出。
  - 面板简介区：主篇指向介绍目录的 `index.md`（存在时），目录补充篇并入同一行列表。
  - 兼容：旧数据（旧单文件 + 登记的 `docLinks`）照旧可读；目录里没有 `index.md` 时，
    目录内的 md 仍算描述的一部分（不再因为少一篇主篇就把其余藏起来）。

## [0.24.1] - 2026-11-05 面板跨域不再拦写请求

### Fixed

- **面板写请求不再因 Origin 跨站被拒（任务 #57）**：原先按 `Origin` 的主机名是不是
  `127.0.0.1` 判「跨站」并回 403。但浏览器对 POST/PUT/DELETE **一律带 `Origin`**——
  走内网穿透（frp / cloudflared / ngrok）从手机或外网访问面板时，`Origin` 是隧道域名，
  **自己面板的同源写请求**也被判成跨站 → 从外网提交任务直接失败。现在：
  - 不再按 `Origin` 拒绝写请求；跨域交给标准 CORS 处理（`OPTIONS` 预检 +
    `access-control-allow-origin`），浏览器跨源提交能真正走通。
  - 同源请求（含隧道同源）**根本不预检**，直接放行——内网穿透 / 移动端访问恢复。
  - 非浏览器客户端（curl / 原生 App）本来不带 `Origin`，不受影响。
- **新增 `nx-kv serve --allow-origin <origin>`**：需要收紧时只放行指定来源
  （逗号分隔，支持 `https://*.example.com` 通配）；缺省仍放行全部。

> 边界提示：面板只绑 `127.0.0.1`，是本机工具。**经内网穿透暴露到公网后，真正的边界是
> 隧道自身的访问控制**（访问密码 / basic auth / IP 白名单）——任何非浏览器客户端都能
> 直接调 API，从头到尾不经过 `Origin` 校验。

## [0.24.0] - 2026-11-05 进程面板支持项目组

### Added

- **进程面板支持按项目组聚合（任务 #56）**：组发布的任务散在成员项目各自的队列里，
  原来的进程面板锁定单个目录，看不见组的全景。现在：
  - **组页**新增「进程」入口，打开即按组聚合——扫全部队列、收正文
    `frontmatter.board` 指向本组的任务（与组页任务面板同一口径），卡片标题旁标出
    归属项目；非组任务不混入。
  - **任务页**的工具栏「进程」按任务自身语义分流：任务带工作组语义（`board`）
    就按组打开，不带就仍按目录打开（现状不变）。
  - **按项目筛选**：面板顶部一组 chips（「全部」+ 各成员项目，带计数），点击过滤
    进程卡，顶部统计（并发/跑/等/完/平均进度）随筛选范围联动。筛选是会话内状态，
    切组后自动回落「全部」。
  - 跨队列批量删除按任务**所在队列**分桶逐桶提交（删除 API 按目录寻址），
    勾选键用 `topicKey:id` 复合键——不同队列的同号任务不会互相顶掉。

## [0.23.0] - 2026-11-05 定位轨可拖动

### Added

- **任务页 ack 定位轨支持拖动（任务 #55）**：按住汉堡钮把整条轨拖到正文区内任意位置，
  双击回默认钉位；落点存 localStorage，重开面板还在。单击（位移 <4px）仍是展开/收起，
  拖动不会误触；拖到容器边缘自动钳回界内。
  - 实现注意一：钉位态的轨盒子被 `top/bottom` 双锚拉满（`bottom:44px` → 高 760），
    钳制必须用**临时解除底锚量出的自然高**（同帧同步量取再恢复，子元素本来就堆在
    顶部，无视觉跳动）——直接用拉伸盒高会把第一次拖动错钳到容器顶部。
  - 实现注意二：落点存盘用**拖动会话里的最终落点**（`pointerup` 时 React 状态可能
    还未提交，读 state 会存回拖动前的旧位置，等于白拖）。
  - 落点纯逻辑（钳制 + 存取）独立成 `modules/board/ack-rail-pos.js`，node 单测
    `tests/unit/ack-rail-pos.test.mjs` 6 条；端到端 Playwright 探针（隔离 store +
    临时端口 7879 + 本机 Chrome）11 条断言全过：跟手、越界钳制、拖完即持久化、
    拖后 click 不误触、展开态拖动、重开还原、双击回默认位、零 console error。

## [0.22.0] - 2026-11-05 任务页 ack 定位轨

### Added

- **任务页 ack 定位轨（任务 #48）**：反复 ack 反馈的任务（正文一轮一轮变长，#34 有 5 轮、
  正文 13903 字符）在右侧多一条定位轨——**一轮一个节点**，点一下直接跳到那一轮的
  「上一轮完成总结」。复用简介页那套定位轨的视觉（`.doc-rail`），但定位方式不同：
  按**块序号**跳，不按标题锚点跳。
  - 为什么不用标题锚点：实时预览态逐块渲染，每块各有一套标题 id 生成器，于是同名标题在
    DOM 里拿到的是**重复的同一个 id**（两个「## 上一轮完成总结」都是同一个 id）——
    按 id 跳永远落在第一轮。块序号（`data-i`）才唯一。
  - 阅读态（整篇一次性渲染）没有块元素，改按「第 N 个 ack 标题」定位——该态标题 id 互不相同。
  - 轮次从**正文**抽（每轮一个「## 上一轮完成总结」段）：正文即历史，改完正文轨立刻跟着变。
  - 只有一个节点时不显示（没有可跳的多轮，挂了也是噪音）。

## [0.21.0] - 2026-11-05 队列与编排的职责单一化 + store 损坏防护

### Fixed

- **store 损坏不再静默清空队列**：localtasks.json 读不出/解析失败时，先把坏文件**改名保留**为
  `<store>.corrupt-<时间戳>`（同目录最多留 3 份，超出删最旧；改名失败则保留原文件等下次），
  再落到空 store。此前坏文件留在原地，下一次任何写操作会把它原地覆盖——一次磁盘抖动
  等于全部主题无声清零。

### Changed

- **localtask service 拆分**（原 2458 行单文件 → 16 个单一职责文件 + 47 行门面）：
  对外 API 路径与行为**零变化**（CLI/HTTP/面板与所有调用方无感），模块内部分工见各文件头注释。
- **就绪判定双实现合一**：任务行入口与快照入口此前是两套算法（闸门语义被编码两次），
  现在共用同一张图与同一个内核判定；跨队列依赖（`"topicKey:id"`）的 fail-open 口径不变。
  新增跨模型一致性测试，逐条钉住两个入口对同一份数据的结论必须相等。
- **闸门谓词统一**（`isGateNode`）：此前散落 5 处且判定字段漂移（有的只认插件名、
  有的连 scope 一起认），现收成一处并集口径。
- **环检测实现下沉 `src/shared/graph.js`**：mutator 与两个前端组件（画布编排面板、目录编排
  编辑器）共用一份 DFS——此前三份拷贝，其中一处曾因方向写反漏判 2 节点环。
- **wait 编排拆分**：面板随行（拉起主面板/深链/窗口重开防风暴）搬进
  `tasktool/panel-escort.js`，`waitForTask` 回归纯队列出口语义；三个 500ms 节拍的轮询
  合并为一个 ticker。返回契约与 `--no-open` 行为逐字不变。

## [0.20.0] - 2026-11-04 任务编排（DAG）进面板 + 面包屑/设置面板收拾 + 改归属项目即搬家

### Added

- **任务编排（DAG）进面板（任务 #40）**：目录落地页任务表与项目组「本组任务」列表支持编排——
  - **拖动排序**：目录任务表待领取行可拖动换位（落点=上半行前/下半行后，青绿线指示），
    走既有 `localtask reorder`（已领取行是固定历史，不可拖）；
  - **编排编辑器**（行尾「⋮」→「编排依赖…」）：闸门开关、上游依赖（我等谁）、
    下游任务（谁等我，逐条改对方 blockBy）三段勾选，保存前客户端查环——
    会成环的组合直接禁用；闸门开启时上游段禁用并清空、下游自动覆盖（引擎约束对齐：
    闸门的隐含边与上游边成环，`applySnapshotToTopic` 亦把闸门显式后继按冗余剪除）；
  - **组页按队列表达**：组任务横跨多个成员队列，编排以**该任务所属队列**为作用域
    （候选/闸门下游都取本队列），闸门×N 与锁定徽章上屏；
  - 闸门徽章升级：显示被挡后续数（`闸门×N`，悬停列出 #id）。
- 组任务行尾新增「⋮」行菜单（编排依赖 / 闸门开关），待领取行悬停可见。

- `localtask config --suffix-list "一条,二条"` / `--ack-list "一条,二条"`：**整体替换**多条
  提示词列表（逗号分隔；HTTP body 传数组）。此前 action 只暴露单条 `--suffix`/`--ack`，
  面板的多条保存无处可传（#41 实测发现并修）。

### Changed

- **设置面板观感重做（任务 #41 重开反馈「ui 太丑了」→ 二轮「更丑了」）**：交互语义不变，只收拾
  密度与层级——「提示词 / 模板」栏的竖排 tab 侧栏改成顶部一排药丸、内容限宽；提示词条目行去描边、
  编号不用圆圈、**收起标题洗掉原始模板标记**（不再直接甩 `{{#goal}}〔…〕` 给人看）；操作条分隔线分组；
  项目级设置从大卡片改成紧凑行（项目多时一屏 8 个而不是 2 个），「持续 get」关着时只留一枚行内小开关；
  「提示词 / 模板」栏不再套卡（盒中盒显脏）。

- **面包屑移到 maincontent 面板内顶部（任务 #44）**：路径条不再占窗口顶部通栏
  （那是侧栏的地盘），改成挂在**当前主面板**顶部的一枚小药丸——目录任务表 /
  任务详情页 / 项目组 / 全部目录总览 / 云端总览 / 仓库管理 / 任务模板 各面板
  根部都有一条；MD 工作台里则直接放进顶部工具栏（`mdw-top`）内、标题左侧；
  「← 返回」随路径条一起搬进面板（按来处返回的行为不变）。

- **可视化编排面板（任务 #40 验收反馈重开）**：目录与项目组**共用**一块编排面板，
  从任务面板**头部右侧的绿色超链**进入（开在右侧主内容区）：
  - **节点 = 小圆角卡片**，画布带网格底；节点纵向位置 = 队列顺序；
  - **拖拽排序**：拖节点即改队列顺序（已领取节点是固定历史，不可拖）；
  - **连线建立有向依赖**：从节点左侧把手拉到另一个节点 = 后者等前者（写入 blockBy）；
    依赖边以曲线 + 箭头画在画布左侧，节点上显示「等 #N」芯片（可一键解除）；
  - **节点工具**：设为闸门（挡住后续）/ 加时间目标（timegoal）/ 打开任务；
  - 组视图进来可在**成员队列之间切换**（DAG 的排序/依赖/闸门都是队列内的）；
  - 编排只改被碰过的那几项，没编排过的节点保持原队列序。
- **设置面板交互收敛（任务 #41）**：
  - **左边 tab 悬停即切换**（设置外层分区导航 + 「提示词 / 模板」栏内的三个分类），
    点击保留为兜底；少一次点击。
  - **提示词条目默认收起成标题行**（首行截断 + 字数），**点击才展开编辑**（单开手风琴）；
    「添加一条…」新增后直接展开待填。
  - **说明文字全部删除**：设置面板右侧的静态说明段（工作区/任务工具/项目级等）与
    提示词栏的提示段一并清掉，只留状态与操作。
  - **项目级「持续 get」一句话配置**：选模板（内置默认 + 全局回调提示词条目）→ 改一句话
    （`%s` = 任务编号，存取时与 `{{task.id}}` 互转）→ 添加；不再手写整段模板。

### Fixed

- **改归属项目即搬家（任务 #43「提交任务后发现归属项目填错了，重新修改提交无效」）**：
  此前「归属决定落点」只在提交那一刻生效——提交后发现归属填错，改正文里的 project 再保存，
  正文改了队列没动：任务还挂在旧项目队列里，旧项目的 agent 照旧领走，新项目的 agent 永远
  看不见，组面板/目录页也都显示旧归属。现在 `localtask update --text` / `localtask reopen --text`
  / 面板「保存并同步 / 重做」走与派任务同一套落点判定：effective frontmatter.project 解析到
  哪个登记项目，任务就迁到哪个队列；介绍引用（projectIntro/projectDesc）随归属刷新。
  约束如实说明：已领取的任务不能改归属（要改先 reopen）；带队列内依赖/闸门的任务搬运会
  跨队列断链，先解除再改（明确报错，不静默）；搬家后任务拿到**新队列的 id**（面板页签自动
  跟到新号，CLI 输出标注迁移）；指向它的跨队列引用（`topicKey:id`）改写到新地址。
  另自愈历史脏数据：归属字段与所在队列对不上（上一轮只改字段没搬队列的残留）时，
  保存即搬到归属队列；已领取/带队列内依赖的脏数据不搬也不拦普通编辑。

- **顶部面包屑真正可见 + 补返回键（任务 #42）**：面包屑此前**渲染了却看不见**——
  FlexLayout 的根是绝对定位（inset:0），铺满工作区把 26px 的路径条盖在下面
  （侧栏面板压在上面，路径条点不到也看不见）。现在工作区有面包屑时布局整体下移一条；
  侧栏也不再出页签条（#33「无页签化」的残留，页签条同样压在路径条上）。
  面包屑条左侧新增「← 返回」：按**来处**返回（会话内路由历史栈）——
  从项目组点任务（任务住在 dir 队列里，详情页落在 dir 作用域）时，返回会回到**组**
  而不是掉进目录；没有上一级时不画返回键。

- **首次打开设置面板爆栈**（任务 #41 实测发现，#33 遗留）：`openPanel` 按区域分发时
  FLOAT → `openFloatingPanel` → `openPanel`（未带 area）→ 又判成 FLOAT → 无限递归
  （"Maximum call stack size exceeded"）。老布局因已存着设置浮窗、走 existing 早退而侥幸
  没踩到，全新档案首次打开必崩。内层调用显式指定 `AREA.MAIN` 后收敛。
- **回调 / ack 提示词在面板上保存不了**（任务 #41 实测发现，#32 遗留）：面板打的是
  `taskSuffix`/`ackPrompt` 字段，action 未声明 → 请求 400 且**静默无效**（面板回显旧列表，
  看起来像保存成功）。改为 `suffixList`/`ackList`（对应上面新增的列表 flag）后真正落库。
- 侧栏搜索框降高响应式（任务 #38）：`label.sbox` 28px→24px 显式定高；「＋」按钮
  `flex:none` 永不被挤掉；侧栏按实际像素宽分档降级（≤256 收间距 / ≤195 藏撤销重做 /
  ≤150 藏标题+放大镜 / ≤125 藏品牌字+匹配数），高频件（搜索框、＋、收起/关闭、齿轮）
  永远在场；`nx-title` 窄宽折两行一并修复。
- 面板 maximize 键全线下线（任务 #39）：`tabSetEnableMaximize=false` 一关全断
  （页签条 Maximize/Restore 按钮、右键菜单最大化项、双击标题栏最大化都走
  `canMaximize()` 门控）；连带清理死翻译与死 CSS 变量。
- 目录/组任务行的「⋮」菜单点击不再冒泡打开任务详情（stopPropagation）。

## [0.19.0] - 2026-11-04 提示词/模板收敛到设置面板 + 面板无页签化（面包屑 + 区域策略）+ DAG 引擎与 goal 插件族

### Added

- **提示词 / 模板统一收敛到设置面板一栏（任务 #32）**：此前提示词与模板散在
  「模板与任务工具」区、模板页、项目级设置三处，各抄一份编辑器、风格也不一。
  现在设置面板新增「**提示词 / 模板**」一栏，三样收在一起：
  - **任务模板**：正文里的 `{{槽位}}` 是槽位，**骨架固定**（内置模板不可改结构）
    只填槽位内容——设置面板与模板页都能填（`template update --values`）；
    新建任务时正文按槽位值渲染。
  - **回调提示词**（全局，多条）：与收尾指令同一份存储与语义。
  - **ack 完成总结提示词**（全局，多条，**新增**）：agent 写完成总结（ack）时的
    格式要求，随领取交付的 `instruction` 一起给到 agent；占位符语法与收尾指令
    同款（`{{task.id}}` / `{{goal.*}}` / 段落 `{{#goal}}…{{/goal}}`）。
    **默认不配置 = 交付里不追加任何东西**（默认交付逐字不变）。
    CLI 同口径：`localtask config --ack "<提示词>"`。
- **共享的提示词编辑器**（`modules/prompts/`）：文本框 + 「占位符」插入菜单 +
  已用占位符标记，回调提示词 / ack 提示词 / 持续 get 模板 / 模板槽位共用一份实现
  ——此前三套长得不一样的编辑器，现在只有一套。
- **面板模型收敛（任务 #33）**：工作区统一为四个区域——sidebar / maincontent /
  rightSidebar / float；面板落点由一张**策略表**声明（单例与否一并声明），
  打开新面板即替换主内容区（主区是**单面板位**）。页签与页签条彻底删除：
  面板头部不再有 float / popup 标识，「清空本组全部页签」垃圾桶按钮一并移除；
  顶部新增**面包屑**显示当前位置（如 `[ nx / nx-kv / #28 ]`）。老布局读盘
  自动愈合（关页签条、补右侧栏）。
- **DAG 依赖与闸门（任务 #34）**：`localtask add --block-by 12,13`（依赖：这些
  任务全部完成后本条才可领取）、`--gate`（闸门：自身未完成前挡住队列里排在
  后面的 pending）；`localtask update` 可改依赖 / 设清闸门。领取按 D-first 取
  第一条**可领**的 pending，目录任务列表带「闸门 / 锁定」徽标。
- **workflow 契约与引擎骨架（任务 #34 阶段 0）**：`core/workflow/` 冻结类型契约
  （workflowId → 主题 key；对外稳定门面只有 submit / get；goal 是插件族：
  block=调度侧、wait/time=消费侧）；`localtask` 拆出 store / bus / mutator /
  scheduler 分层（唯一写快照入口 Mutator，原子覆盖）；`tasktool/plugins/`
  目录扫描自注册（base / blockgoal / container / taskgoal / timegoal /
  waitgoal），`tasktool/facade/` 收敛 submit / get / wait 门面。
- **评论任务旁路原文**：工具栏「原文」或 Ctrl/⌘⇧O 在主区右侧并排打开锚定
  原文（`frontmatter.parent`，旧数据从「锚定自…」回推），可单独关掉、不改路由。
- **验收条 ack 按 md 渲染**：完成总结走正文同一套渲染；过长默认夹紧、
  可展开全文（任务 #20）。

### Changed

- **面板贴图嵌入修复（任务 #15 再开）**：实时预览的块内光标坐标与源码全文偏移
  分开（`insertAttachmentSnippet` 双坐标），落点禁止进 frontmatter；已落库任务
  贴图后立刻 PATCH 同步服务端，不再等「保存并同步」——修掉「贴图上传成功但
  正文未嵌入、agent 领取 attachments count: 0」。
- **frontmatter 键自愈**：贴图误插撕出的残留键（`board:` 被撕成 `oard:` / `d:`）
  解析时升回规范键、保存时写回（#15 / #23 案例），组面板不再丢任务。
- **模板槽位不露 {{标记}}**：新建任务正文一律按槽位值渲染（缺省用内置默认值
  兜底），`{{背景}}` 之类标记不再出现在任务正文里；设置面板「提示词 / 模板」
  栏改左 tab 布局，槽位显示名字不给标记。
- **右栏可关 + 进程面板跟随**：进程面板可关闭（右栏随之收起）；主区切到别的
  任务时已开的进程面板同步跟随（#33 验收反馈）；侧栏收起入口挪到品牌行。
- **面包屑带组名**：目录页面包屑显示 `[ 组 / 目录 / 任务 ]`（层级抽成纯函数
  `crumbs.js`，面板与单测共用）。

### Fixed

- **float 面板（设置）自调用栈溢出**：`openPanel` 的 float 分支原先递归调
  `openFloatingPanel`，表现是「设置按钮点了没反应」；改为直接走
  「加进主区 → floatTab 浮出」，`openFloatingPanel` 只做委托。

## [0.18.0] - 2026-11-04 描述绑定文档 + 描述弹窗

### Changed

- **描述全部改成绑定的文档，不再是字符串**。三层描述（仓库 / 看板 / 组内成员）以前
  各存一份字符串字段（`repo.desc`、`board.desc`、`board.repoNotes[key]`），现在正文
  一律在自有文档树里，字符串降级为「派生摘要」：

  | 描述 | 文档位置 |
  |---|---|
  | 仓库（项目） | `repo/<key>/index.md`（主篇）+ `docLinks` 补充篇 |
  | 看板（领域） | `board/<组>.md` |
  | 组内成员 | `group/<组>/<key>.md` |

- **写入入口全改为文档**：`repo add --desc` 变成「初始正文 → 写进主篇」；
  `repo update --desc` / `board update --desc` 直接报错并指向 `docs set` / `docs bind`；
  `board note --note` 写 `group/<组>/<key>.md` 再回写摘要。`desc` 字段只在保存文档时
  由 `docs` 单向回写，不再是第三个真相源。
- **仓库列表的描述列显示文档**：读主篇正文的首段（两行截断），点一下直接开文档页签；
  没写过时显示「未写」，点了就地新建。补充篇的数量以 `+N` 挂在后面。
- **编辑仓库弹窗**去掉「一句话描述」输入框，改成「项目描述（文档）」一行（显示主篇、
  点击即开）。看板弹窗同理：编辑时只显示文档入口，新建时给的那段仍作为初始正文。
- **「描述」按钮改为弹窗：左清单 + 右 md 编辑器**。以前点它直接跳文档页签——为了
  改两个字把整页换掉，看板筛选与滚动位置一起丢。现在弹窗左栏列这个仓库的全部描述
  文档（组内描述 / 项目主篇 / 补充篇，各带一行摘要与「未写」标记），右栏是 md 编辑器
  （实时预览 / 源码 / 阅读三态，Ctrl+S 或按钮保存）。切换条目与关窗都先把未保存的
  改动落盘；右上「↗ 页签」保留（读全文、点双链跳转）。
- 存量数据用 `docs seed --apply` 一次性迁移（字符串 → 约定路径的 md，幂等；
  实测本机 58 份：40 项目 + 17 组内 + 1 组介绍）。
- **仓库页头部只留可操作的东西**：删掉标题下那段「开发仓库是你在写的 / 参考仓库是
  clone 下来读的 / 看板只是分组」的说明段落，以及紧随其后的三条图例
  （`开发仓库 · 本机路径，不碰 git` 一类）。这两块纯解释性文字占了首屏近 100px，
  把它们去掉后表格从第 130px 开始、首屏多出两行仓库。参考仓库与看板弹窗头部的
  说明文字同样删掉，弹窗第一行直接是操作按钮（克隆 / 同步 / 检查 / 导入导出 /
  存储根），按钮从行首排起而不是被挤到右侧。想解释的留在按钮 `title` 里。

### Added

- `GET /api/repos` 每条记录多一个 `descDocs`：主篇（docId / 标题 / 摘要 / rel / 是否
  已写）+ 补充篇列表，列表页不用再自己拼路径。

### Fixed

- **文档阅读态标题重复**：正文自带 `# 标题` 时不再额外渲染外层题头。此前同一行字
  在阅读态会出现两次（标题 + 正文 h1），看着像渲染坏了。

## [0.17.0] - 2026-11-04 参考仓库/看板改独立弹窗 + 弹窗组件收敛 + 本地任务附件落本机仓

### Added

- **本地任务附件改走本机附件仓（任务 #15 验收反馈）**：面板编辑器贴图/选文件、
  `localtask attach --path` 一律落 `~/.nx-kv/attachments/local/`（不发网，与云端
  图床零关联）——修掉「云端不可达时界面看着有图、agent 领取却 `count: 0`」的
  断链。领取标注本机仓优先（命中即给绝对路径，全命中零网络），云端清单（todo）
  的附件链路保持不变。`file upload --local` 是本机仓的直入口；`/api/file/content`
  本机仓优先、未命中再透传云端（面板预览离线可用）。
- **简介「补充文档」支持分类标签 tag**（任务 #27）：同一份简介下的多篇补充文档
  可以按标签分组，列表里按标签成段，不再靠标题前缀辨认。

### Changed

- **参考仓库、看板管理从页面内联区块搬进独立弹窗**（筛选器右侧的两个入口，
  虚线框 + ↗ 与筛选 chip 区分）。它们都是「隔一阵来维护一次」的元信息，平铺在
  页面上会把开发仓库主表顶到两屏之外；主表因此重新回到首屏。
- 参考仓库弹窗用宽版（1180px）：多列表格在 880px 里会将「绑定」列挤成一团；
  表格自己当滚动容器，表头 sticky；名字列允许任意位置折断（带点的长标识原本
  会冲出去盖住远程地址列）。
- **弹窗栈**：弹窗里再开弹窗（参考仓库 → 绑定 / 克隆）时，Esc 只关最上层；
  导入导出全屏面板（z-30）在捕获阶段接管 Esc 并阻断，不会连带关掉下面的弹窗。
- 参考表格与看板行的字号提一档（td 13px、行高与留白同步），与新主表一致。
- **弹窗组件收敛（重构，界面行为不变）**：全站模态卡、确认/输入框、浮层菜单
  收编到 `components/popup/`（Modal / useDialog / PopMenu / RowMenu / useDismiss），
  轻提示收编到 `components/toast/`；此前散在各处的 `.dlg` / 两套互斥的 `.modal`
  定义 / `.mdw-sheet` / `.gmenu` 全部合并为 `.pp-*` 一套。Esc、点外关闭、busy 禁关
  从此只有一个实现，浏览器原生 `alert/confirm/prompt` 清零。

### Fixed

- **md 编辑器**：点中块时不再跳行高；占位符获得焦点即隐；标题上下留白统一
  （任务 #31）。

## [0.16.0] - 2026-11-04 占位成员可救可清 + 仓库页可读性 + 前后端分层解耦

### Added

- **`board rekey <from> --to <仓库>`**：把组里的**占位 key** 重绑到本机仓库——
  改的是**关系**（`repoKeys`），仓库登记与 key 不动；组内描述（`repoNotes`）与
  组内文档绑定（`repoDocs`）跟着 key 搬。不给 `--board` = 全组一起重绑
  （假 key 是身份问题，只修一个组会留下另一半残局）。目标已在组里则合并。
- **`board prune [--board] [--all] [--apply]`**：清理占位成员。默认只清**无来源**的
  （没有远程地址 → 克隆不回来 → 永远转不了正），带 remote 的加 `--all` 才清；
  默认预览，`--apply` 落盘。
- **占位成员带线索**：导入布局时把对方的 `name / remote / desc / type` 记进
  `board.repoHints`，占位从此能显示名字、能「克隆到本地」；`board export` 也不再
  丢掉占位（以前导出的看板比屏幕上少人）。

### Changed

- **修掉「用本机仓库接管」的方向错误**：它原先把**本机仓库的 key** 改成占位 key
  （`local/xxx`），真实身份被降级并随导出传播。现在改为重绑组里的 key，登记不动。
- **仓库页可读性**：正文字号整体提一档（表格 13.5px、描述两行、路径 12px 等宽），
  待初始化区改成「一条占位一张卡」：名字 / 来源组 / key 分层，三个出口
  （绑定到候选仓库 / 克隆 / 移除）+ 批量清理。

### Changed（架构：前后端彻底解耦）

- **模块声明里不再有 `view`**。`src/modules/<x>/index.js` 曾经写着
  `view: () => import('../../web/frontend/page/x/index.jsx')`——后端声明里出现前端文件
  路径，前端换个目录就要改后端代码；而 `localtask` 那条 `import('./view.jsx')` 指向的
  文件**早就不存在**（没人读它，所以坏了也没报错）。视图现在只在前端
  `web/frontend/registry.js` 登记，后端对自己的面板一无所知。
- **新增同构层 `src/shared/`**：`attach.js`（附件语法）、`wikilink.js`（双链）、
  `frontmatter.js`（任务头）以前长在后端模块里，却被前端直接 import（12 处）——
  等于浏览器包依赖后端的目录结构。现在只有这一层能同时被两端加载，且**零依赖**
  （不许 `node:`、不许第三方包）。
- **两个纯前端文件归位**：`localtask/board.js`（显示序 / 队列拆分，7 处前端引用）、
  `localtask/reopen-text.js`（重开正文拼装）没有任何后端消费方，移到
  `web/frontend/modules/board/`；顺手删掉同目录里没人引用的 `use-cloud-dir.js`。
- **`routes` 改成平台命令**：它描述的是 `ALL_COMMANDS` 本身，只有 runtime 拿得到。
  以前 system 模块为它 `await import('../../runtime/cli.js')`（分层倒置），现在逻辑
  留在 `modules/system/routes.js`（纯函数，表由调用方传入），命令挂在 `cli.js` 的
  BUILTINS 上；`bootstrap` 下发的命令表改读 `core/command-table.js` 的快照。
- **边界写成机器检查**：`eslint.config.js` 新增 modules→web / modules→runtime /
  shared 零依赖 / 模块内禁 react 四类规则；新增 `tests/unit/layering.test.mjs`，
  解析真实 import 路径比对层次（`web` 只能看到 `web + shared`），并断言后端目录里
  没有 `.jsx`、模块不再声明 `view`。

## [0.15.0] - 2026-11-04 工作组两级口径（任务带归属）+ 划线评论与完成验收闭环 + 任务附件 + 队列显示序与分页

### Added

- **任务带工作组归属（--board / --project）**：`localtask add --project <项目>` 让任务
  挂到某个项目上（落点目录由归属项目的登记路径推导，任务正文自动写 frontmatter：
  `board` / `project` + 双方介绍**引用式**字段）；`--board <项目组>` 要求归属项目必须是
  该组成员。改文案（`update --text` / `reopen`）不丢 frontmatter；正文自带 frontmatter
  时同样认归属（fail-open：补介绍引用，落点跟到项目队列；显式给了 `--cwd` 就不挪窝）。
  - 领到组内任务时，交付 `instruction` 封装**项目组上下文**：组定位、组介绍、本项目
    位置、兄弟成员角色、组绑定参考文件的可读路径（`task.text` 保持原文）。
  - CLI、HTTP、面板提交、远程清单导入同走一条 `submitTask`（tasktool/add.js）——
    落点判定只此一份实现。

- **任务附件**：`localtask attach` 给任务追加附件（--path 上传本机文件，或 --fileId
  追加已上传附件，以 markdown 嵌入正文末尾，与云端 todo 同构）；`localtask attachments`
  列出某条任务引用的附件与本地是否已有。`get` / `wait` / `show` 的交付自带附件清单与
  本地绝对路径（自动下载跟随本机设置；标注/同步 fail-open，零附件时载荷不变）。
  面板编辑器贴图即嵌附件（图床优先，图床不可达时退回本地旧路）。

- **划线评论 → 直接提交成任务**：MD 工作台划选正文 → 「评论」→ 提问**直接提交**成
  新任务（不再先开编辑页），并**整块继承原任务的 frontmatter**——原任务属于某工作组，
  评论出的新任务也归该组，组面板「本组任务」里能看见。

- **完成任务的验收闭环**：任务完成后给出 agent 的完成总结（ack）+ 验收条——
  **通行**（验收通过）/ **重做**（评论模式下带反馈重开，反馈加粗进正文）/
  **提详细问题**（划线评论生成新任务）。重开时正文自动追加**上一轮完成总结**与
  **验收反馈**两段（`modules/localtask/reopen-text.js` 唯一实现：任务页评论框与
  列表页行内重做共用；同一份总结不追加两遍）。

- **队列显示序与分页**：显示序改「**未完成（待领取）优先**」——队列数组是追加序，
  新任务会被历史埋底；显示序与队列序分开（`sortTasksForDisplay`，桶内待领取仍按
  队列原序）。侧栏任务子行不再硬截断 12 条（静默丢弃第 13 条起），改**分页**
  （12 条/页）；目录任务表同样分页（20 条/页）+「N 待领取 · M 个任务」计数。

- **项目组「添加成员」就地选择器**：组面板里就地弹窗——搜索框 + 「项目组」「项目」
  两段列表；项目行加入/移出本组（行尾标出它还在哪些组），项目组行「并入 N」把该组
  成员一并纳入（归属是复制不是移动）；不再跳仓库管理页，去掉说明性段落。
  仓库页「成员管理 / 导入仓库」复用同一组件。

- **dev-nxkv 项目级 skill**（`.claude/skills/dev-nxkv/`）：改本仓库代码的施工单——
  分层边界、模块骨架、action 字段全表、CRUD 契约、注册三步、常见坑与验收命令。

### Changed

- **进程界面时间起点改为领取时刻**（原为任务创建时刻）。
- 面板组任务提交走与 CLI 同一条严格口径（组 → 严格 board+project，成员校验一致）。
- MD 工作台修正：能打出空格（块↔正文往返不再吃掉尾随空白）；标题不再与正文融合进
  同一块；frontmatter 渲染成属性卡；划选不误触编辑。
- cloud 清单页移除「CLI 等价」提示块。

### Fixed

- 项目组「添加成员」的 UI/UX（见上：就地选择器 + 搜索 + 归属继承）。

## [0.14.0] - 2026-11-03 wait 收尾指令模板化 + 回调提示词/持续 get 可配多条 + timegoal 面板入口 + 前缀归组改一次性命令 + 删全局默认时长

### Changed

- **回调提示词可配多条**：`localtask config` 的收尾指令从单条升级为**列表**
  （`settings.taskSuffix` 存 `string[]`，上限 10 条、单条 ≤2000 字）。设置面板
  「模板与任务工具」改为按条编辑（每条一个文本框 + 删除，「添加一条…」追加，
  一次保存整体生效）；CLI 新增 `--suffix-add "<指令>"` 追加一条、
  `--suffix-remove <序号>` 按序号删一条（与 `--suffix` / `--no-suffix` / `--reset-suffix`
  互斥）。交付语义不变：多条按空行拼接后统一分流——任一条含 `{{` 整体渲染进
  `instruction` 字段，纯文本仍追加正文末尾；删光 = 关闭。
  - 兼容：旧单条 store（string）读入时整体迁为一列、不拆段；`--suffix "<文本>"`
    仍是「整体替换为这一条」；设置视图同时暴露 `taskSuffix`（多条拼接串，旧消费者
    无感）与 `taskSuffixList`（canonical 列表，UI/CLI 按条编辑用）。
  - **项目级「持续 get」模板同步支持多条**（`getLoop.template` 存 `string[]`，同上限
    规则）：设置面板「项目级设置」的持续 get 区块同款按条编辑；交付时多条按空行
    拼接后统一渲染，全部留空 = 用默认模板；`getLoopForCwd` 暴露 `template`（拼接串）
    与 `templateList`（列表）。CLI `--get-loop-template` 仍是「整体替换为这一条」。

- **timegoal 时长删除全局默认，只在发布任务时设置**：任务时间目标的时长只在
  `localtask add --duration` 显式给出（发布时校验写法），不再有「发布没给时长就按
  全局默认计时」的兜底。设置面板「模板与任务工具」的「任务时间目标默认时长」输入框
  与 CLI `localtask config --default-duration / --clear-default-duration` 一并移除。
  - ⚠️ 升级注意：存量 store 里的 `settings.defaultDuration` 残留值被忽略（下次落盘
    丢弃）；此前靠默认时长隐式带时间目标的任务，现在发布时需显式 `--duration`。

- **timegoal 面板入口补齐（发布 + 编辑都可设）**：此前带时长的任务只能 CLI 发布——
  面板任务编辑页没有时间目标入口。现在编辑页标题栏下新增「⏱ 时间目标」行（时长 +
  可选附加要求）：草稿提交即带声明（POST `/api/localtasks` 的 `duration`/`goalPrompt`
  字段本来就已支持）；**未领取**的任务在编辑页可改/清声明（`localtask update` 新增
  `--duration` / `--goal-prompt` / `--clear-goal`，`--text` 在只改时间目标时可省）；
  已领取计时中的任务声明冻结（要调先 reopen 重开）。目录任务表任务标题旁显示
  `⏱ <时长>` 徽标（悬停看附加要求）。
  - 语义约束：`--clear-goal` 与 `--duration` 互斥；只带附加要求不带时长在发布端报错；
    改时长不带 `--goal-prompt` 则保留原附加要求。

- **按前缀归组改为一次性命令，废除常驻规则**：原「仓库名以某前缀开头 → 自动算成员」
  的前缀分组规则（`board prefix list/add/remove`、仓库页「按前缀分组」区块）整块移除，
  改为一条一次性命令 `nx-kv board prefix <prefix> [--board <看板>]`——跑一次就把名字
  以 `<prefix>` 开头（大小写不敏感）的已登记仓库**固化成目标看板的显式成员**（与手工
  挂的完全同权）；`--board` 省略 = 按前缀名自动建同名看板。成员关系从此只有显式成员
  一个来源；之后新登记的仓库要再跑一次命令。组详情页随之去掉「归属（手动/按前缀）」列。
  - ⚠️ 升级注意：存量 `prefixGroups` 规则不再生效、下次落盘时被丢弃；原来由规则
    动态归组的仓库会回到未分组——需要的话对每个前缀各跑一次 `board prefix` 补回。

- **wait 收尾指令模板化（task / waittask / timegoal 融合）**：`localtask config --suffix`
  从「固定追加语」升级为**占位符模板**。含 `{{` 的值在 wait 返回时由服务端渲染成融合
  指令，放进返回载荷的新字段 `instruction`；默认模板 = 该目录 timegoal 状态
  （`〔时间目标「目录名」剩余 X〕`，到点显示「已到点（已超时 X）」）+ 原收尾要求。
  **模板模式下 `task.text` 保持库存原文、不再追加指令**（正文与指令分区打印）。
  - 兼容：纯文本（无 `{{`）维持 v0.x 的 task.text 追加行为（旧 skill 副本不失效）；
    `''` 仍 = 关闭；显式存过旧默认文本的 store 需 `localtask config --reset-suffix`
    才拿到新默认模板。
  - 占位符：`{{goal.name}} {{goal.remainingHuman}} {{goal.deadline}} {{goal.prompt}}
    {{task.id}} {{task.text}} {{source}} {{summary}} {{cwd}} {{name}}`；段落
    `{{#goal}}…{{/goal}}`、`{{#task}}…{{/task}}` 上下文缺失时整段消失。渲染是服务端
    **单遍确定性替换**——goal.prompt / task.text 里的 `{{...}}` 逐字保留、绝不二次
    展开（防漂移契约延伸到字符串层）。
  - 新核心模块 `src/core/instruction-template.js`（纯函数、零依赖）；模板长度上限
    500 → 2000（渲染产物不设限）。渲染走 `showTimegoal` 只读路径，不写盘、不影响
    `timegoal check` 契约与到点自动收尾（goal_expired）行为。
  - ⚠️ 降级注意：旧版 nx-kv 打开存了新默认模板的 store 会把原始 `{{...}}` 当纯文本
    追加进 task.text（自定义模板超过旧版 500 上限的还会被截断）——请整版升级，
    不要混跑新旧二进制。

## [0.13.0] - 2026-10-31 任务模板可配置 + 完成任务可删除 + 无队列仓库可从侧边栏新建任务 + 仓库前缀分组

### Added

- **点项目组/项目目录 = 看表格**：
  - 新增**项目组详情**（`#/group/<看板 id>`）：组里的**子目录**以表格呈现 ——
    目录 / 路径 / 说明 / 待领取 / 归属（手动 vs 按前缀）。点组行进这里，点表行进该目录。
  - 目录工作台的落地页改成**子任务表**（表格）：编号 / 任务 / 状态 / 创建 / 领取 /
    删除。列表把「什么时候建、什么时候被领走」压成一行就丢了，表格才看得到。
  - 侧栏点击语义分开：**点行 = 去看内容**（组 → 组表，目录 → 子任务表），
    **点 chevron = 在树里展开/收起**。以前两者抢同一个点击，展开就没法兼得。
- **仓库按前缀分组**：「仓库名以 nx 开头 → 归成一类」这类规则现在有了。
  - 规则只改**成员关系**，看板仍是唯一分组载体 —— 侧边栏分组、仓库页看板筛选、
    成员管理全都自动跟着生效，不用各改一遍。
  - 规则存服务端（仓库 store 的 `prefixGroups`），换浏览器/换机一致；
    规则同时记看板 id 与 key（改名不失效、导入换机有兜底）。
  - CLI：`board prefix list` / `board prefix add <前缀> [--board <看板>]` /
    `board prefix remove <前缀>`；HTTP 同构：
    `GET/POST /api/boards/prefix-groups`、`DELETE /api/boards/prefix-groups/:prefix`。
    目标看板留空 = 按前缀名**自动建同名看板**（如 `board prefix add nx`）。
  - 面板：仓库管理页「看板」区新增「按前缀分组」区块（规则 chip + 前缀/看板输入 + 添加）。
  - 删规则时，**规则建的空看板**一并清掉；看板里有手动成员则只删规则、不动看板。
- **侧边栏分组读成组**：看板的成员行原本混在全局名称序里（组标题与成员不相邻，
  「nx 一类」看着只是一堆缩进行）。现在成员紧跟在自己的看板行下面，未归组的仓库
  排在所有组之后。
- **任务模板（`template` 命令族 + 面板管理）**：MD 工作台「新建页」的起始正文不再写死。
  - 存 `~/.nx-kv/templates.json`（`NX_KV_TEMPLATES_STORE` 可覆盖）；内置一条默认模板
    （不可删），删掉自定义默认后默认回落到内置。
  - 面板：管理入口在**侧边栏设置**（齿轮 → 「任务模板…」弹窗：新增 / 编辑 / 删除 /
    设为默认）。弹窗头部写明新建页默认用哪个模板；每行给正文前几行的等宽预览；
    正文用 **MD 编辑器**（源码 + 实时预览 + 格式工具条 B/I/代码/链接/列表/待办/引用/
    H2/H3，Ctrl/⌘+B/I/E/K，视图可切并排/源码/预览）——模板本身就是 Markdown，
    配置它不该是一个裸 textarea；编辑是行内表单（Ctrl/⌘+Enter 保存）；删除带确认。
    落地页「模板 ▾」菜单按模板直接开新页（✓ 标默认）。「新建页」「新任务」一律取
    默认模板正文，API 不可达时退回内置骨架（与旧版行为一致）。设置与工作台共享
    同一份模板数据，改完即时生效。
  - CLI：`template list` / `template add <name> [--body <md> | --body-file <文件> | --body -]`
    `[--setDefault]` / `template update <id> [--name] [--body|--body-file]` /
    `template remove <id>` / `template default <id>`；HTTP 同构：
    `GET/POST /api/templates`、`PATCH /api/templates/:id`、
    `DELETE /api/templates/:id`、`PATCH /api/templates/default`。
    多行 Markdown 正文在 cmd.exe 里塞不进参数，所以给了 `--body-file`（读文件）与
    `--body -`（读标准输入）——这两条**只在 CLI 生效**，HTTP 不暴露读本机文件。
- **设置齿轮图标画错**：原来的 `gear` 是「圆心 + 八向光线」的日芒/亮度形状，不像设置。
  重画为标准齿轮（中心圆 + 齿圈）。
- **旧版 serve 进程配新版面板资产时，模板弹窗只说「加载失败」**：路由在进程启动时加载、
  静态资产从磁盘现读——跑着旧进程时新 UI 会拿到 `/api/templates` 404。现在识别出
  「接口不存在」这种版本偏差，弹窗明说「本机面板服务较旧，重启面板后重试」并隐藏
  必然失败的表单，只留「重试」；普通瞬时失败同样给「重试」。

### Fixed

- **绑定的仓库没有任务队列时，侧边栏展不开也建不了任务**：仓库行的展开键在无队列时
  是空串，渲染判断永远为 false——「＋ 新建页」子行根本不出现；直接跳工作台又会因
  找不到队列主题落「目录不存在」。现在点无队列仓库能正常展开，点「新建页」/行菜单
  「打开详情」/收起态 rail 图标会先自动登记该目录为任务队列（幂等、防 prune），再进
  工作台。
- **本地任务完成后没有任何删除入口**：完成（consumed）的任务此前只能留存在列表里。
  现在两处都可删：落地页列表行悬停出「✕」；打开的页面在工具栏「更多」里有「删除」。
  删除是**软删除**（`deletedAt` 标记，CLI `localtask task restore` 可恢复），已打开的
  页签会随手关闭。

## [0.12.1] - 2026-10-30 key 归一化修复 + remote 对齐反馈

### Fixed

- **keyFromRemote 在 Linux 上多一个前导斜杠**：同一地址在「派生」（keyFromRemote）与
  「归一」（normalizeKey）两条路上算出的 key 必须一致。Linux 的 `file:///tmp/x` 剥协议后
  带前导斜杠，于是「派生」得 `/tmp/x`、「归一」得 `tmp/x` —— 同一份数据算出两个 key，
  导入时参考关系直接连不上（「参考仓库不存在」）。Windows 上是盘符所以走不到这个分支，
  只有 CI 红。keyFromRemote 的结果现在就规范化（它是「key 的来源」，不该产出非规范形态）。
- **remote 对齐弹窗的「检查」点了像没反应**：git ls-remote 要几秒，期间界面毫无变化；
  出错又被 toast 吞掉（一闪而过）。改成点击即显示「检查中…」，错误原因直接写进弹窗
  （错误信息不该只活 3 秒）。

### Changed

- 并入三个工作树的成果：md-desc（关系改 key + 导入占位 + remote 对齐）、
  sidebar-repo-boards（侧边栏改用仓库登记 + 看板）、fix-checkbox-width
  （勾选框被 width:100% 撑满 → 选项列表看着一片空白）。

## [0.12.0] - 2026-10-30 仓库身份改用全局唯一 key + 导入导出重做

### Changed

- **侧边栏不再自建一套「目录 + 分组」，改为直接用仓库登记与看板**。
  以前侧边栏的「目录」是本地任务队列按 cwd 自动生成的主题，「分组」存在浏览器
  localStorage 里（`prefs.groups` / `prefs.dirGroups`）——后者与仓库页的看板是
  **两套互不相干的数据**：换浏览器分组就没了，改看板侧边栏也不知道。
  现在：
  - 目录行 = **仓库登记**里的开发仓库（带全局唯一 key、描述、路径）；
  - 分组行 = **看板**（展开看成员），归属关系就是看板的成员表；
  - 侧边栏只保留纯 UI 偏好：排序、隐藏、展开态、收起态（`prefs` 里的
    `groups` / `dirGroups` 已废弃并在读取时从 localStorage 抹掉）；
  - 行菜单改操作真实数据：「归入/移出看板」走 `board assign`，
    「＋」菜单变成「登记仓库 / 新建看板」（原来建的是任务队列主题，不是仓库登记）；
  - 拖拽只改顺序（显示态），归属一律走行菜单——拖拽不再写本地分组。
- 仓库模块：看板成员从随机 id（`repoIds`）迁到 **key**（`repoKeys`），读时自动
  迁移并落盘；绑定目标同样记 key；`keyFromRemote` 剥 `file://` URL 的盘符冒号
  （否则 `normalizeKey` 会把 `:` 压成 `-`，导致「登记的是 A、成员表里是 B」）。

- **内部关系全面改用 key（不再是随机 id）+ 导入分组的「本地未拥有」占位**：
  - **关系一律用 key**：看板成员存 `repoKeys`（不是 `repoIds`）、组内描述按 key、
    绑定关系（linked，ref 侧与 dev 侧双向记录）也按 key。`repo.id` / `board.id`
    保留为本机行主键，但**不再参与任何关系引用**——id 换机即失效，key 才能精确映射。
    一次性迁移：`nx-kv repo key migrate [--apply]`（幂等，死链自动清理）。
  - **导入时保留占位**：对方分组里有、本地没有的仓库，**位置照抄进组里**
    （组布局完整复制），组内描述按 key 一并保留；投影里 `present:false` 标出来。
  - **clone 补齐**：`nx-kv repo clone <remote> --key <占位key>` 按 remote 克隆并用
    **占位的 key** 登记 → 占位自动转正、位置不动。面板上「本地未拥有」的行有
    「克隆到本地」按钮；仓库页的「成员管理」弹窗也能看到占位成员并补齐。
  - **对齐 remote**（remote 才是协作的标准单位，key 只是本地身份）：
    `repo remote list`（列 `git remote -v` 的全部候选、标出当前采纳的）、
    `repo remote pick --url`（人工换一条，key 随之重算，自定义 key 不动）、
    `repo remote check`（`git ls-remote` 检查远端是否存在，**存在 / 不存在 /
    不可达**三种结论分清）。面板上每行有「remote」按钮，弹窗里下拉切换 + 存在性徽标。

- **MD 工作台编辑器专业对齐（10 轮 UI/UX 循环，纪要见 `plan/LOOP-MD-EDITOR.md`）**：
  - **标题不再截断**：live 与源码两态的标题改为自动增高 textarea，长标题按宽度软换行；
    Enter 不产生换行、直接把焦点交给正文（live 进首块 / 源码回正文 0 位）
  - **工具栏分层**：模式 | 格式 | 插入三簇 hairline 分组，格式组去灰底容器（hover 才显底），
    次级动作去描边转文本态，视觉重量留给主按钮
  - **自适应改容器查询**：`.mdw-main` 声明 container，工具栏/纸面按「编辑列」实际宽度三级折叠
    （1280 收转变组 / 960 收进溢出菜单 / 640 纸面紧凑）——修掉右侧进程 rail 一开就静默裁按钮的缺陷
  - **溢出菜单 portal 到 body**：修 `···`/`更多` 菜单被工具栏 `overflow:hidden` 整条裁掉的缺陷
  - **阅读态补题头**：三态标题呈现统一，题头与正文同轴同宽
  - **空文档幽灵引导**：空文档渲染 Notion 式引导条，点击直接聚焦首块
  - **撤销/重做**：新增文档级历史栈——受控 textarea 的程序化改写会冲掉浏览器原生 undo 栈，
    原先「Ctrl+B 加粗 → Ctrl+Z」毫无反应；现在格式操作、输入段均可撤销/重做，
    且撤销后光标回到改动处（源码精确，live 跨块自动跳转并接管焦点）
  - **Ctrl/⌘S 保存 + 页签未保存圆点**：改动即在页签挂一颗点，保存/提交后摘除
  - **快捷键速查面板**：Ctrl/⌘ / 或工具栏问号唤起，15 条键位分三组
  - **实时预览块级查找**：Ctrl/⌘F 在预览态可用，n/m 计数 + 命中块高亮 + 滚动定位
  - **无障碍**：编辑区 aria-label 补齐、状态栏小字对比度提到 WCAG AA

- **仓库获得全局唯一 key，导入导出改以 key 为身份（v3）+ 全屏导入导出面板**：
  - **key**：归一化远程地址派生（`git@c:o/r.git`、`https://c/o/r`、
    `ssh://git@ssh.github.com:443/o/r.git`、带端口、带 `.git` 都是同一个
    `c/o/r`），无 remote 用 `local/<名称>` 兜底，也可 `repo key set` 自定义
    （自定义不跟随 remote）。**跨 dev/ref 全局唯一**，`id / key / 路径` 都能定位。
    顺带修掉 `ssh://host:port` 归一化错误（旧实现会得出 `git@ssh.github.com:443/...`）。
  - **刷新**：`repo key refresh [id] | --all [--apply]` 扫 `git remote -v`
    （**SSH 优先**，其次 https），提示可更新的 key/远程地址；`--apply` 才落盘。
    存量 28 个仓库已迁移（10 个开发仓库从 `local/*` 纠正为真实 GitHub key）。
  - **导入导出 v3**：导出物以 key 引用仓库与看板（`board/<名称>`），
    **绝不含本地路径**；`repo export --zip` 打包 `layout.json` + `README.txt`
    （自带最小 ZIP 写入器，无新依赖）；`--repos/--boards` 可选范围。
  - **差异检查**：`repo import --diff <file>` 零副作用，逐条给出
    新增 / 有差异（字段级）/ 一致 / 本地未拥有。
  - **冲突方案**：`--strategy ours`（保留本地，默认）/ `overwrite`（覆盖字段，key 不变）/
    `duplicate`（另存 `key-import-1/2/3`，两条并存）；`--select` 逐条挑、`--clone` 选克隆范围。
  - **全屏面板**：仓库页「参考仓库」→「导入导出」→ 左右两栏覆盖层：
    导出侧可选仓库/看板（全选/反选）+ JSON 预览与下载；导入侧粘贴/选文件 → 差异表
    （状态徽标、字段级 diff、按状态筛选、全选/反选、逐条勾选）+ 冲突方案 + 克隆选项。
  - 兼容 v2 导出文件（无 key 时用 remote/name 派生）。

- **面板 v2：侧边栏目录工作台 + 本地 ⇄ 云端任务并列迁移**（设计稿与验收脚本见 `plan/`）：
  - **侧边栏取代顶栏 + 平铺 tab**：目录（topic）提升为一级导航；分组可拖拽编排（上/下缘 = 排序，中段 = 移入分组，
    目录行中段不作落点）；搜索按名称/路径/现状摘要过滤且命中自动展开；收起为 52px 图标 rail（悬停气泡 + 徽标仍在）；
    底部入口：全部目录总览 / 云端总览 / 仓库管理 / 经典看板(v1) / 登录设置；
  - **目录详情页默认全屏**（`#/dir/<key>`，进入即收起侧边栏）：顶栏含目录名、路径、现状摘要（点击即改）、任务源切换
    （并列 / 仅本机 / 仅云端）；本机四列 = 待领取（正序 = 领取优先级，**列内可拖拽调序**）/ 进行中（等待回填 + 实时倒计时 +
    回填闭环）/ 已领取（倒序，带回执）/ 归档（软删可恢复、可彻底删）；
  - **本地 ⇄ 云端并列**：同一目录的两个任务来源并列成双栏（本机队列 ⇄ 云端清单，按 `topic` 过滤、按 groupId 共享）；
    迁移有三条入口（拖卡片跨栏 / 卡片 ⋯ 菜单 / 列头批量），迁移前弹确认框写清「源 → 目标」映射并在目标端已有同内容时消歧
    （可选择合并）；迁出留 tombstone 记录（可跳到目标、可移除），回执带撤销；
  - **迁移原子性**：新增 `POST /api/task/move` 与同构 CLI `nx-kv task move --to cloud|local` / `--undo`
    ——一次请求内「先写目标端、成功才改源端」，目标端不可达则源端原样不动、不产生迁出记录；撤销按 `targetId` 精确回退
    （不按文本匹配，同内容 ×N 时不会误伤）；
  - **全局任务池**（`__GLOBAL__`）成为独立全屏视图，可「投放到目录…」固定归属；「全部目录总览」承接 v1「本地任务」tab 的跨目录视角；
  - 无障碍：焦点环可见、浮层焦点进出与归还、纯图标按钮带 `aria-label`、正文对比度达 WCAG AA。

### Added
- **参考仓库绑定模型升级：多对多 + 绑定描述 + 命名空间分层**（承接参考仓库功能的首轮反馈）：
  - 面板双名单分离：主表只放开发仓库（行内新增「绑定的参考仓库」列 + 选项式「绑定」按钮）；
    参考仓库有自己的**大面板表格**（状态徽标 / 远程地址 / 绑定 chips / 操作），不再与开发仓库混排；
  - 绑定全部改**选项式勾选**（克隆弹窗、参考侧「绑定…」、dev 侧「绑定」三处都是 checkbox），不再手填 id 字符串；
  - **绑定描述**（`repo ref note`）：「这个参考在该仓库/看板里参考什么」挂在绑定关系上，
    同一条绑定在不同组里的意义可以不同；摘绑即清；导出导入随关系走；
  - **分层查询**（`repo ref of [id|路径]`，缺省当前目录）：第一层 = 直接绑定的参考，
    第二层 = 所在看板（命名空间）上的参考按组列出——agent 问「做这个仓库有什么参考」一条命令；
  - 筛选到看板时显示该组（项目组）的**命名空间参考区**：组级绑定（可写命名空间描述）+ 成员仓库级参考（标明经由谁）。

### Changed

- 仓库页主表语义收窄为「开发仓库清单」（参考仓库移入自己的面板）；「全部」chip 改名「开发仓库」。
- **绑定关系改为双向记录**：ref 侧记 `{repo|board, id, note?}`，dev 侧记反向的 `{ref, id, note?}`。
  之前只有 ref 侧记，dev 仓库自己「不知道自己挂了哪些参考」——查上下文、列清单都得反向扫
  ref 全表。现在 dev 仓库直接带着自己的参考列表（描述两侧各存一份同一内容），
  删仓库/删看板双向清理，不留死链。存量数据已迁移（18 条反向引用）。

- **仓库模块吸纳 mmx-research-gitclone：参考仓库（type=ref）成为登记的一等公民**。
  远程 clone 下来学习/参考的仓库与开发仓库同住中心清单，`type` 区分双态
  （dev = 本机开发，缺省；ref = 远程参考）；所有存储以**远程 git 地址为 key**
  （`normalizeRemoteKey` 归一——SSH/HTTPS 写法不同也算同源，天然查重）：
  - 新命令族 `repo ref`：`repo ref clone <url>`（clone + 登记 + 绑定一条龙，SSH 优先
    失败自动回退 HTTPS；落到 `gitRepoRoot`——**未设置则显式拒绝**，
    `nx-kv setting set --gitRepoRoot <非C盘目录>`）、`repo ref add`（登记已有 checkout）、
    `repo ref sync [--all]`（`git pull --ff-only`，冲突不自动 merge）、
    `repo ref check`（目录/.git/origin 一致性 + 绑定死链，零副作用）；
  - **绑定关系**：`repo bind <ref> --repo <开发仓库> --board <看板id>`——参考仓库的
    `linked` 记录「这个参考是给谁看的」，一个 ref 可绑多个目标、一个目标可被多个 ref 绑；
    删开发仓库/删看板同步摘绑定。在开发仓库目录里跑 `repo ref clone` 默认自动绑定当前仓库；
  - **布局导入导出 v2**：`repo export` / `repo import`——导出**远程地址 + 分组 +
    参考关系**（不含任何本地路径，dev 无 remote 如实进 warnings）；导入两段式，
    `--plan` 零副作用先出计划（登记什么/克隆什么/建什么组/连什么关系），确认后按
    `--clone all|dev|ref|none` 与 `--only <remote…>` 选择性执行；
  - `repo remote <id|path> [--url]`：登记远程地址存档（无 --url 从目录 origin 读）——
    开发仓库也建议记，导出时导它；
  - 新设置：`gitRepoRoot`（参考仓库存储根）、`gitDevRoot`（导入时开发仓库克隆根），
    CLI `setting set` 与面板「仓库 → 参考仓库 → 存储根」同源读写；
  - 面板「仓库」页新增**参考仓库子面板**：克隆/同步/检查/布局导入导出/存储根设置，
    参考仓库行带检查状态徽标；筛选到看板时挂载「绑定在该看板或其成员上的参考仓库」小节；
    中心清单 ref 行带「参考」标，筛选器加「参考」快捷档；
  - 新 skill `kv-repo-mmx-gitrepo`（`nx-kv skill install kv-repo-mmx-gitrepo`）：
    mmx 深搜 → `repo ref clone` 落地，替代裸 git clone + `.claude/www/git.remote`
    文本清单的散装流程（旧 skill 不受影响，存量 `.claude/repo/` 可用 `repo ref add` 收编）。

### Fixed

- **`localtask wait` 不再重复创建浏览器标签页**。旧活性判据有两处盲区：
  - 只数「本地任务」页的活动 SSE 连接——用户一切到别的页（SSE 单视图挂载，切页即断）
    就被误判「没人在看」，于是 wait 重开标签；
  - 只探默认端口 7877——`serve --port` 或端口被占自动顺延出来的面板完全看不见，
    wait 会另起第二个 serve 实例、再开一个标签。
  - 现在活性 = 活动 SSE 标签 **或** 面板最近 30s 内有请求（App 壳每 15s 打 `/api/ping`），
    面板发现扫描 `panels.json` 全部登记端口并复用；App 壳在「本地任务」tab 上
    增加等待中主题角标，用户停在任意页也能收到提醒。
- bootstrap 补回 `projectRoot` 字段（serve 进程 cwd）——仓库页扫描弹窗的
  「留空＝当前项目目录」之前读的是不存在的字段，缺省根恒为空。
- 仓库页白屏（`Cannot access 'Z' before initialization`）——`shown` 的 useMemo 引用了
  声明在它之后的 `devRepos`（生产构建压成单字母变量，报错信息因此看不出是哪个变量）。
  已修，并新增 `scripts/check-tdz.mjs` 静态自查（接进 `npm run lint`）：
  组件体内的「先引用后声明」和 useMemo 依赖晚于自身，都会在构建期被拦下。

## [0.11.4] - 2026-10-25

### Fixed

- 本地任务页的仓库上下文只显示仓库名与用途，不再展示看板归属（列表 chip 与投递提示同步收敛）。

## [0.11.3] - 2026-10-23 工作空间模块并入清单（子弹窗），不再单独占一个 tab

### Changed

- **工作空间（group）不再是独立模块，也不再单独占一个面板 tab**。它本质就是
  **清单的设置**——它决定清单按哪一组隔离读写，单独把它抬成一个功能域反而割裂了。
  - 独立的 `group` 模块目录删除；8 条命令的 **action id / CLI 命令 / HTTP 路由 /
    参数一字未改**（`nx-kv group list|get|add|update|remove|current|use|members`、
    `/api/groups*`、`/api/group`），只是住进了清单模块（`src/modules/todo/group.js`）。
  - 面板顶栏少了一个「工作空间」tab（本地任务 / 清单 / 仓库 / 登录）。
    清单页工具栏里那颗原本只读的工作空间药丸**变成可点的入口**，点开是**子弹窗**：
    当前空间、切换、成员、改名、解散、新建，都在那一层里；「成员」再弹一层。
  - 清单模块同时管理 `todo` 与 `group` 两个资源（`resources: ['todo','group']`），
    registry 的 CRUD 完备性断言两边都仍然覆盖。

## [0.11.2] - 2026-10-23 仓库页改成中心清单（扁平，不分组）+ 看板只当标签

### Changed

- **仓库页的主视图改成一张扁平的中心清单**。以前是「按看板分组的卡片墙 + 拖拽」：
  同一个仓库会在多个分组里重复出现、看不到全貌，而**拖拽读起来就是"移动"**。
  现在是「一张中心清单（行 = 一个仓库）+ 看板只是筛选器与行内标签」：
  - 清单里**所有仓库各占一行**，按名称排序，不分组；
  - 上方一排筛选器：`全部 15` + 各看板（带计数），点一个就只看那批，**且去重**
    （一个仓库在多个看板里也只出现一次——它在中心清单里本来就只有一条）；
  - 每行的「所属看板」是一枚枚**标签**，标签上的 × 只摘掉那一份；行尾的「+ 看板」
    下拉是**加入**（复制一份归属）。加与减都不动仓库本体。
  - 看板管理（新建/重命名/删除/导入/导出）收进次要的「看板管理」折叠区。
    删一个看板，仓库**全都还在清单里**，只是少了一份归属。
- `repo list --json` 现在返回**扁平的中心清单**（按名排序），每条多一个 `boards`
  字段（它所在的看板）——新增字段，向后兼容。
- 修：仓库页在 nx-kv 里**页头与表单是裸的**（`.page-head` / `.form-grid` 这几个类名
  随 nx-rh 迁过来时 CSS 没跟上，标题、说明与按钮各占一行）。按 nx-kv 的变量补齐。

## [0.11.1] - 2026-10-23 单个项目目录也能从远程导入 + 面板导入 ref/refs 键修复

### Added

- **每个项目目录单独也能从远程导入**。目录看板的每一行操作列现在都有「导入」按钮
  （全局池行同样有），点开就是同一个子弹窗：按主题筛选 + 单条勾选，导入落点是
  **这一行的目录队列**——不用先点开它的队列再导。

### Fixed

- **【面板上点「导入」什么也没发生】**。action 只读 `ctx.ref`（CLI 的 `--ref` flag 名），
  而面板 body 发的是 `refs`；HTTP body 里未声明的键会原样透传，于是 `ctx.ref` 是
  undefined → 后端报「要导入的远程任务不能为空」，面板**静默导了 0 条**。
  现在 `ref` 与 `refs` 两个键都收（合并逻辑抽成纯函数 `mergeImportRefs()`，可单测）。

## [0.11.0] - 2026-10-23 远程任务导入 + 仓库上下文迁入 + 面板视觉收敛

### Added

- **【本地任务支持从远程清单导入】**。远程 KV 清单上还没人领的任务，现在可以**勾几条
  搬进本机的任务队列**，让本机 agent 领得到：
  - 面板的**全局任务池行**与**队列面板**各一个「从远程导入」入口 → **子弹窗**：
    顶部按**主题**筛选（默认全部未完成），每条一个**勾选框**（默认不勾，用户自己安排），
    底部「导入 N 条」。
  - CLI：`nx-kv localtask import-remote --ref "<远程任务内容整串>" [--topic] [--pick] [--cwd | --global]`。
    按**内容**定位远程那条（不按 id —— 远程 id 会被复用）。
  - **导入完成即回填远程**：那条远程任务被标记为已完成，note 写明
    「已导入到本地队列「<队列名>」（本地 #<id>）」，本地给出提示
    「本地的某一个队列领取了这个任务」。
  - 顺序刻意是**先落本地、再标远程完成**：反过来一旦本地写失败，任务两头都没了。
  - 依赖边界：远程通道在 todo 模块（另一个 store + 登录态），这里用动态 import +
    fail-soft —— 没登录/远程不可达会明说原因，但**不牵连本地任务的其它功能**。
- **【仓库上下文模块】**（从 nx-rh 整体迁来，远程清单 topic=goal 的 #72）：
  仓库登记（name/path/tags/desc/notes）与看板聚合（仓库 ↔ 看板，有序）搬进 nx-kv，
  存在 `~/.nx-kv/repos.json`（`NX_KV_REPOS_STORE` 可覆盖），命令是
  `nx-kv repo ...` / `nx-kv board ...`，面板多一个「仓库」页。
  - **它的用途是给本地任务当上下文**：目录路径对得上已登记仓库时，
    主题视图与 `localtask wait` 的返回里都带上仓库信息（名字/标签/描述/**所属看板**），
    面板上目录行显示一枚「所属看板」chip，投递条上方显示该目录的仓库上下文。
  - nx-rh 侧的仓库模块（命令、面板页、store 字段、registry 注册、system 总览）**已删除**，
    数据先迁走（`~/.nx-rh/store.json.bak-before-kv-migration` 留了备份）。
  - 仓库路径是**本机事实**，所以落本地 store，不上远程 KV（跨机器会看到不存在的路径）。
- **timegoal 的时长按人话说**：`--duration` 现在接受 `5h` / `90m` / `2d` / `5小时` /
  `1.5h` 这类带单位的写法（纯秒数 `10800` 照旧可用），CLI 与 HTTP 两端一致。
  上限从 **24 小时放宽到 365 天**——"跑一晚上""连续优化几天"是真实需求，
  24 小时的老上限逼着用户改代码而不是改配置。
- **`timegoal log`**：回看本目录每一轮 check 的记录（现状 / 完成度 / 剩余时间）。
- **`evalTimegoal` / `check` 新增 `overtimeSec`**：到点后报出「已经超时多久」，
  面板上显示「已到点 · 超时 2:13:45」，不再是一句静止的"已到点"。

### Changed

- **timegoal 到点即失效**：目标过了截止时刻就**自动失效**——从活动列表/看板/面板里消失，
  不再越堆越多（以前要手动点一次「回收已到点」）。保留期内 `show` / `check` 仍查得到，
  agent 最后一轮照样拿到 `reached:true` + 提示词原文，能写完最终总结再停手；
  超过保留期（默认 7 天）**整条自动删掉**，不需要任何人手动清理。
  失效的目标**不可复活**（`update` 不再能救回来，要继续请用 `set` 开新一局）。
  `timegoal prune` 仍是「彻底清除到点/已归档的目标」的手动出口。
  （早期版本是"保留期后只丢日志、提示词永久保留"——那条已被推翻，见下面「超时了就自动失效」。）
- **每个 timegoal 的检查日志只保留最近 200 条**：长跑任务每轮都记，不封顶的话
  store 会无限膨胀。`totalChecks` 记总轮次、`logTruncated` 标记历史被截断——
  **截断是可见的**，不会静默丢历史。
- **面板时间目标编辑器改成「数值 + 单位」**（分钟/小时/天），快捷预设补上「5 小时」，
  去掉 24 小时的输入上限。

### 视觉

「本地任务」页做了一整轮重做（方向：**工业仪表盘**——暖中性纸面、1px 发丝线、
机器数据一律等宽、单一墨色主操作 + 三个语义色，状态只靠色点和数字）。
一批问题都是**实测出来**的，不是凭感觉：

- **看板三列等宽**：CSS 里写的 40% / 18% / 19% **根本没生效**——`table-layout: fixed`
  只认 `thead th`，而这几个规则写在 `td` 上，于是 972px 被三列平分。
  现状被压成省略号，操作列白占 196px。类名挂到 `th` 上后列宽立刻生效。
- **看板行高 93px**（GitLab 的 1.5 倍、Trello 的 2 倍），一屏只看得到 5 个目录。
  目录格从 4 段（名/路径/现状/提交说明）压成 2 行：路径并进名称行且只留末两段、
  祖先目录变暗，提交说明并进现状行。行高降到 **56px**。
- **逾期的时间目标渲染成灰色「未设置」**：`.board-goal-label.reached` 实测渲染数为 0
  （读时自动归档已经把到期目标移出活动列表了）。现在行内是琥珀色的
  「已到点 · 超时 2:46:07」，逾期是信息，不是背景噪音。
- **同一列里两种时钟格式**：`剩余 5:47` 和 `剩余 1:05:47` 并排，"5:47" 是 5 分还是
  5 小时？统一成 `h:mm:ss`。
- **队列表的「删除」按钮被卡片边切掉**：操作列给了 156px，四个按钮实际要 190px，
  最后一个永远点不着。列宽改到 196px，并给外层加横向滚动兜底。
- **同一页两张表是两种表格语言**：看板表头有浅灰底 + 发丝线，队列表头透明无线，
  像两个产品。队列表头对齐看板。
- **「投递到」那一行同一句话说了三遍**（下拉旁的说明 + 长占位符 + 按钮文案），
  而且长占位符会被误读成"禁用态"。合成一条输入组：
  `[目标 ▾ | 任务标题，Enter 提交 | 发布到全局池]`。
- **归档区那张大白卡把版面拦腰截断**（占 130px），折成一行
  「▸ 已到点自动归档 (2)　彻底清除」。
- 每行加一条 **2px 状态导轨**（等待中=绿、等待已结束=琥珀、选中=墨色），
  一列对齐的色条比一排填充色块省力得多。
- 徽标从 999px 药丸改成 4px 描边 chip；卡片阴影从 `0 10px 28px` 大模糊改成 1px 发丝环；
  行内按钮常态透明度从 0.5 抬到 0.7（0.5 看着像 disabled）。
- **顶栏**：原来写死了两个「nx-kv」（纯重复），第二个改成版本号；右侧那格读的是
  `boot.storePath` —— 而 bootstrap 响应里**根本没有这个字段**，所以它永远是空的，
  改成显示真实的本地配置路径。
- 目标编辑器的控件原来写的是**内联 style**，把统一表单样式盖掉了，全部改成 class。

### Changed

- **【时间目标到点自动取消】**。以前 wait 只认两种结束：拿到任务，或自己的超时
  （最长 10 分钟）。但如果这个目录挂着**时间目标**，预算到点这一局就该结束了 ——
  agent 等的是"下一条任务"，预算用完了就不该在预算外继续空等。现在 wait 会在
  **等待期间**越过目标截止时刻时立刻收尾，走与超时同一条出口
  （`status:"timeout"` + `cancelled:true` + `reason:"goal_expired"`），
  agent 侧不必认识新状态。CLI 会明说「时间目标已到点，本局预算用完」。
  - 探针来自 timegoal 模块（独立 store），**动态 import**、**fail-open**：
    读不到 / 没有目标 / 加载失败一律当作"没有截止时刻"，wait 照原样走超时，
    探针坏了绝不能把 wait 卡死。
  - **只认"等待开始时还在跑"的目标**：早就过期的目标不参与自动取消 ——
    否则一个用完预算的目录会永远等不了（每次 wait 都秒回），那不是"到点取消"，
    是把目录焊死了。这种情况该由 agent 自己的 `timegoal check`（`reached:true`）处理。
- **【不再显示超时多少】**。到点的目标以前在看板和归档区显示「已到点 · 超时 2:46:07」
  这样**还在走的超时计时器**——一个已经结束的倒计时摆在眼前只会让人盯着它。
  顺带把「已到点」也一起去掉了（见下条）：**到点即失效，面板上不再显示**。
- **【超时了就自动失效】**。到点的目标现在**到点即失效**：
  - 面板上**彻底消失**——看板行的时间目标格留空（不是「已到点」，也不是谎称「未设置」，
    失效与"从没设过"是两件事），「已到点自动归档」区整个删掉，悬停有说明。
    一个已经结束的目标不该继续占着界面。
  - **不可复活**：`timegoal update` 不再能把已到点的目标救回来（到期就是失效），
    要继续这个目录的工作请用 `timegoal set` 开新一局（起点从现在重算）。
  - **到期自动清**：超过保留期（默认 7 天，`NX_KV_TIMEGOAL_RETENTION_SEC` 可调）
    后**整条删掉**（连提示词原文一起），**不需要任何人再去点「彻底清除」**。
    实际落盘点是下一轮 `timegoal check`（或 set/update/clear）——读路径刻意不写盘，
    避免面板每 1.5s 轮询覆写整个文件、冲掉并发的 CLI 写入。
  - ⚠️ **契约变更**：早期版本在保留期后**只丢日志、提示词永久保留**（防的是
    "机器关机一周回来，agent 最后一轮 check 读不到根指令"）。现在改成整条删掉，
    也就是**到期即自动失效**。保留期内（默认 7 天）提示词仍读得到，agent 最后一轮
    收尾不受影响；想留更久就把 `NX_KV_TIMEGOAL_RETENTION_SEC` 调大。
- **队列里记录「发布 → 被领取」的时间差**。任务本来就有 `createdAt` / `consumedAt`，
  现在服务端把它算成派生字段 `pickupSec`（还没被领的是 `null`——那是"还在等"），
  面板上：
  - 待领取表显示「已等 27 小时 02 分」（发布至今，面板每 1.5s 刷一次）；
  - 已领取历史显示「等 1 分 43 秒 被领」（实际差值），和原有的领取审计
    （来自哪个池 / 被谁领走）放在一起——这条任务在队列里躺了多久，一眼可见。
  - 格式带单位（"4分31秒" / "1小时02分"），**不用** `m:ss` —— 之前踩过：
    紧凑时钟用在时长上会被读成"5:47 是 5 分还是 5 小时"。

### Fixed

- **【面板上「这个任务我删不掉」】**。软删除的任务**仍然留在「待领取」表里**：
  视图只按 `status` 过滤、没排除 `deletedAt`，于是点了删除行纹丝不动（`deletedAt`
  又被设成同一个值），再点也没反应。服务端派发本来就按 `!deletedAt` 过滤
  （不会把删掉的任务发给 agent），**只有面板这一层是错的** —— 现在两边口径一致：
  删掉的任务从「待领取」「已领取」两处消失，只在「已删除」区里可恢复/彻底清除。
  拆分口径抽到 `board.js` 的 `splitQueueTasks()`，单测钉住。
- **队列计数把软删除的行算成了「已领」**：面板用 `total - pending` 算已领，
  而 `total` 含软删除的行（全局池 35-4=31，实际已领 30、已删 1）。改用
  `active.consumed`，并把「已删 N」单列出来。
- **【本地任务页在浏览器里整页报错——`<CliHints is not defined>`】**。`localtask/view.jsx`
  用了 `<CliHints>` 却从来没 import 它，整个「本地任务」页一直倒在错误边界上，
  点开就是"这个面板出错了"。一行 import 修好。
- **全局任务池：空池子也能加任务、历史也看得见**。以前全局主题只有真的往池子里
  投过任务才会出现在看板上——池子空着的时候用户**找不到往全局池加第一条任务的
  入口**；而且全局行没有「任务」按钮，全局池的队列根本打不开，已领取的历史也看不到。
  现在目录看板**恒有一行「全局任务」**（视图层合成占位，不写 store），全局行的队列
  可以直接打开，待领取与已领取的历史都列在表里。
- **提交逻辑不再有"静默投错池子"的中间态**。以前「选中目录」+「勾了全局」两个状态
  各管一半，切目录时勾选还留着，任务会静默投进全局池。现在只有**一个投递目标**
  ——工具栏的「投递到」下拉（全局任务池 / 各目录），改哪儿任务就投哪儿，
  提交区还会明写这一条投给谁、谁能领。
- **队列历史不再淹没"还有几条没人领"**。以前所有任务平铺一张表，历史一多就淹没了
  待领取的那几条。现在队列表拆成两段：**待领取**默认展开，**已领取历史**折叠在下面
  （可展开复盘，含上一轮完成总结），表头也分开显示「待领取 N · 已领取 M · 共 K 条」。
- **面板的待领取队列改成按"领取顺序"排**（与 CLI 的 `#1 -> #2 -> #3` 一致）。以前面板
  做了倒序，于是**最上面那一行其实最后才被领**，点「提前」把某行提到前面、屏幕上它
  反而下移——看着像坏了，其实顺序反了。
- **任务删除变成可恢复的软删除**。删除前是最容易让人后悔的一步，而"恢复"只要一条命令：
  `nx-kv localtask task restore --id <编号>`（HTTP `POST /api/localtasks/tasks/restore`）。
  被删的任务仍留在队列里（带 `deletedAt`），面板上有「已删除（N 条，可恢复）」折叠区。
  软删除的任务**不会被 wait 领走**，编号也不会被复用。
- **删目录队列时，若还有未领取的任务会默认拒绝**（报错里带上条数，`--force` 仍可强删）。
  参考 Kanboard 的泳道保护：队列里还堆着没人领的活，不能一声不吭地清空。
  批量删除新增跳过原因 `has_pending`。
- **领取审计**：任务记下 `claimedFrom`（local/global 池）与 `claimedBy`/`claimedByName`
  （谁领的）。全局池里的任务被别的目录的 agent 领走时，事后能看出"这条是谁干的"。
- **看板每行分开显示「待领取 / 已领取 / 已删除」计数**。
- **`localtask reorder` 连字符写法也认**：`--before-id` / `--after-id` 之前 help 里写着、
  实际一敲就报「未知参数」——文档与实现对不上，用户第一次用就踩。现在两种拼法都可用。
- **wait 打开的深链能落到正确的页面并选中队列**。`#/localtask?key=…&cwd=…` 之前因为
  前端拿整条 hash（含 query）去比对视图 id，必然对不上 → 弹窗停在不相干的页面、
  也选不中任何主题。现在剥掉 query 再比对，并按 key/cwd 选中并展开对应队列。
- **CLI `localtask events` 不再必崩**：以前那条命令只做 SSE，直接摸 `ctx.__raw.req`——
  而 `__raw` 只在 HTTP 传输下注入，CLI 进程里是 undefined，跑一次就崩。现在按传输
  分流：HTTP 走 SSE，**CLI 走逐行 NDJSON**（一行一个事件，Ctrl+C 结束）。
- **CLI `localtask presence` 现在真能报数**：SSE 连接只存在于 `serve` 进程里，
  CLI 查自己的进程内计数**恒为 0**（这条命令形同虚设）。现在 CLI 去问常驻主面板，
  返回值带 `source` 标明数据来自哪儿（`panel` / `self`）。
- **`--cwd` 与 `--key` 指向不同主题时直接报错**。以前静默以 key 为准——改错一个 key
  就动到了别的目录的队列，没人会发现。两者指向同一主题时（脚本常见写法）照常工作。
- **「现状」拆成两个字段**：agent 的当前现状（`summary`）与提交方留下的补充说明
  （`submitSummary`）不再抢同一个字段。以前谁后写谁覆盖，面板上的现状会乱跳。
- **面板首屏还没拿到数据时把话说清楚**（"正在连接本机服务…"），别让用户以为面板坏了。
- **切回浏览器标签时立刻刷新看板**（`visibilitychange` → 重新拉数据）。浏览器会把后台标签的
  定时器节流（实测节流到 ~60s，更久还会冻结页面），1.5s 的轮询可能停摆很久——
  用户切回来看到的应该是**当下**的队列，而不是几分钟前的快照。
- **正在用的面板不会再被自动释放**。`serve --auto-exit` 的空闲看门狗要靠"最后一次面板
  活动"判断，但活动钩子一直是空函数 → 空闲时长其实从**进程启动**算起，用户正用着面板
  也会在 10 分钟后被杀掉。现在每个面板请求都会上报活动。
- **`localtask events` 可以划边界了**：新增 `--timeout <秒>`（最长监听多久）与
  `--limit <条>`（最多输出几条），agent 不必再靠 Ctrl+C 掐断长连（对标
  `gh run watch --exit-status`）。两个 flag 都是新增，不给就是原来的无限流。
- **面板的超时下拉不再空白**：CLI 接受 1-600 任意秒数（`--timeout 90`），但下拉只有
  6 档，值不在档位里时浏览器会显示**空白下拉**，看着像没设置。现在当前值会补成一项。
- **看板的目录计数不再把全局池算成目录**（"N 个目录 + 全局池"），与 CLI `list` 的口径对齐。
- **presence 现在看得见所有面板**。以前只问默认端口（7877）上的那一个：`serve --port`
  或端口被占自动顺延出来的面板完全看不见 → wait 以为"没人开着面板"而多开一个窗口。
  现在 `serve` 起来时把自己登记进 `~/.nx-kv/panels.json`（**不是 store，不碰 schema**），
  presence 逐个探测所有端口再求和，探不到的登记顺手清掉。
- **presence 还多报一个 `panelActive`**：SSE 只挂在「本地任务」页，用户切到别的页 SSE 就断了，
  面板明明开着却报 0。现在用「最近有没有面板请求」（App 壳每 15s 打一次 `/api/ping`）兜底。
- **`localtask add --global --cwd <目录>` 不再静默忽略目录**：照旧按 `--global` 优先，
  但返回值带 `ignoredCwd`，CLI 会明说"你给的 --cwd 未生效，任务进了全局池"
  （gh/kubectl 遇到矛盾参数会直接报错；这里为不打断既有脚本选择"照做 + 明说"）。
- **四条删除路径现在共用同一套判定**（`deleteGuard`）：全局共享池 / 等待中 / 有未领取
  任务 → 都要 `--force`。以前「删主题」「批量删除」「prune」各写各的保护规则，
  同一个动作在 CLI 与面板上表现不一致，看着像乱。CLI 命令与路由**一个没动**，
  只是规则收敛到一处（prune 保留它原有的"只清旧脏数据"语义）。
- **SSE 帧加固**：带 `retry: 3000` 与单调 `id:`，浏览器断线重连能据此续传
  （对齐 opencode 的 SSE 加固做法）；另加 `X-Accel-Buffering: no`，避免代理缓冲。
- **软删除的任务可以彻底清掉**：`localtask remove --id <编号> --purge`（面板「已删除」区
  也有「彻底清除」按钮）。默认仍是可恢复的软删除，`--purge` 才是终态。

### Fixed

- **【视觉】面板整体重做：从"通用后台模板"改成"仪表盘"**。原来是一套无差别的
  黑白灰 + system-ui + 软阴影，标题、路径、计数、状态全是同一个字号层级，看起来像
  模板而不像工具。现在：
  - **机器数据一律等宽字体**（路径 / 编号 / 计数 / 倒计时），人读文字用无衬线，
    标签用 Windows 自带的 Bahnschrift（DIN 风格窄体）——面板必须离线，所以不引任何
    网络字体。
  - **状态用色点 + 文字**，不再是一排填充色块（那是最"廉价后台"的做法）；
    有 agent 在等 = 绿点、等待中 = 琥珀点、全局池 = 墨点。
  - **列标题变成仪表刻度**：小字号、加字距、全大写（拉丁文；**汉字不加字距**——
    汉字加 letter-spacing 会把每个字撑开，像排版事故）。
  - **数字用等宽字形**（tabular-nums），刷新时计数不抖；待领/已领/已删三个数分别加重。
  - **行内操作默认半透明**，hover / 选中 / 聚焦时全亮——把"操作"从视觉噪音里挪出去。
  - **队列表列宽写死**（以前没列宽，操作列把正文压到十几像素，正文竖着排成一根）。
  - **空状态是设计过的**（虚线圆点 + 主副文案），不是"表没了"。
  - 顶栏 tab 从分段胶囊改成下划线式（工具感），全局池徽章从实心黑改成描边徽章。
  - 选中行用左侧一条实心标记 + 极浅底色（比整行高亮克制）。
  - 活着的指示灯会呼吸（尊重 prefers-reduced-motion）。
- **【视觉】清单页（默认首屏）在窄面板里不再把每条备注压成一根竖线**：
  三个桶（待办/已完成/冻结）在放不下时改为**竖排**（≤900px），备注最多两行。
  以前在侧边栏宽度下，一条「后端 GET /api/v1/user/default-group…」的备注会
  竖着排十几行——整屏没法扫。
- **草稿串目标**：为 A 目标写的文字，切到 B 目标后还留在输入框里，用户一点提交就把
  **旧草稿投进了新队列**（"这条本来要投给全局池"结果进了 nx-kv）。现在换投递目标时
  清空草稿 —— 宁可少一次编辑，也不要投错。
- **新装的面板没有输入框**：工具栏已经写着投递目标，却找不到 composer（选择器的当前值
  就是目标 → 不触发 change → 面板不开）。现在队列面板**默认打开**，一进来就能写。
- **到点的时间目标在看板行里显示「未设置」**：归档区明明写着"已到点"，行里却说像从没
  设过。现在行里显示「已到点（见归档区）」。
- **看板行按最近更新排序**：任意一次领取都让整张表重排，行在光标底下跳走。改为按
  目录名排序（全局池仍置顶）。
- **「投递到」下拉与它控制的输入框隔着一整张表**（归档卡还可能楔在中间）：下拉移到
  输入框旁边。
- **文案里漏出 markdown 星号**（面板上直接显示 `按**目录名**认队列`）→ 去掉。
- **「超时 1:26」被读成 1 小时 26 分**（紧凑时钟用在了超时时长上）→ 改成人话时长。
- **「空闲」这个标签没有解释**（它说的是"没有 agent 在等"，却挨着待领数）→ 加 tooltip。
- **归档区承诺「仍可查提示词与日志」却没有日志入口** → 补「日志」按钮（走 timegoal log）。
- **队列的路径显示会被同名目录覆盖**（队列按目录名识别，路径却"最后写入者赢"）：
  现在**第一个路径为准**（稳定），所有用过的路径记进 `cwds`，面板可如实展示。
- **`wait` 结果把轮询捡走的任务说成「实时回填」**：现在按 `delivered` 判，不再按
  `queued` 反推（跨进程轮询捡走的那条其实来自队列）。
- **测试偶发失败**（等待中相关的用例用固定 sleep 60ms，机器一忙就漏）：改成轮询到
  状态真的出现为止，连跑两遍稳定 168/168。
- **前端终于有"未定义即报错"的护栏**：全局 `no-undef` 是关掉的（浏览器/Node 全局混用），
  于是「用了没 import 的组件 / hook / 变量」只能靠运行时暴露——真实踩过三次，
  每次都是**整页崩**（`CliHints is not defined`、`useMemo is not defined`、
  `dialog is not defined`），而 lint 与单测全都放行。现在**前端单独开 `no-undef`**
  （显式列出浏览器 + ES 全局表），并补了一条 `tests/unit/frontend-refs.test.mjs`：
  扫描所有 .jsx，断言用到的组件与 React hook 都有来源。
- **timegoal 的 `getTimegoalLog` 之前只有测试没有实现**（`timegoal log` 命令一并补上）。
- **timegoal 列表不再吐每个目标的完整提示词**：归档区 N 个目标就是 N×20KB，
  而面板每 1.5s 拉一次 list。列表只给一小段预览，完整原文用 `timegoal show --cwd`
  按目录取（面板的「查看提示词 / 编辑目标」改为按需单取）。
- **timegoal 的读路径不再写盘**：`list` / `show` 原本会触发整文件覆写，而写盘只在
  单进程内串行——面板每 1.5s 拉一次 list，和并发的 CLI `check` 存在互相覆盖的风险。
  归档状态可从 deadline 推导，不需要读时落盘；只有真正写的路径才写。

## [0.10.1] - 2026-10-20

### Changed

- **端口被占用时不再报错退出：自动复用或顺延，并把浏览器指过去**。`serve` 绑定端口
  遇到 `EADDRINUSE` 时，先探测该端口上的 `/api/bootstrap`：占用者**就是本项目的面板**
  （`app.name` 相同）就直接复用它——不再起第二个进程——并打开浏览器指向它；占用者是
  别的服务（或探测不出来）则顺延到**下一个空闲端口**起自己的面板，并打开浏览器指向新
  面板，不会把浏览器指向别人的服务。
- **跨项目统一的关闭开关 `NX_SERVE_NO_OPEN`**：设成 `1` / `true` / `yes` / `on` 时
  `serve` 完全不开浏览器（所有 nx-xx 项目共用这一个变量名）；`--no-open` 仍然只关
  当前这一次。

## [0.10.0] - 2026-10-20

### Added

- **新增 `timegoal` 模块：把"持续运行 N 小时"任务固化到 nx-kv。** 完全独立的命令族
  / 独立 store / 独立循环链路——**与 localtask wait 没有任何关系**（不调用、不被调用、
  store 也不共享），可以同时跑也可以分开跑。UI 上嵌在「本地任务」主题卡里只是为了查
  看便利（数据/逻辑完全独立——拔掉 localtask 本模块照样跑）。

  - 命令族 `nx-kv timegoal <...>`：
    - **`set`** 新建/替换本目录 timegoal（`--duration 60-86400`、`--prompt "<...>"`），
      重置起点；
    - **`update`** 改提示词，可选**同时改时长**（`--duration`）——**保留起点**
      （`deadline = startedAt + 新时长`，已用时间仍算数）；agent 自我迭代提示词、
      用户 Web 端编辑都用这条，避免一次小改动把整套 3 小时清零；
    - **`show`** 仅查询；**`check`** 时间运算 + **原文回显 prompt**
      （让 agent 永远以 store 为准，避免长对话里漂移），到点返回 `reached:true`；
    - **`clear`** 清空（无则 `no_goal`，面板按钮可无脑调用）；
    - **`list`** 总览所有有 timegoal 的目录。
  - **典型流程**：开头 `set` 一次 → 每轮 `check` 拿 `prompt` 当本轮根指令干活 →
    调研发现 prompt 漏条件就 `update` 替换 → 到 `reached:true` 那轮立刻停手。
  - 独立 store `~/.nx-kv/timegoals.json`（`NX_KV_TIMEGOAL_STORE` 可覆盖），
    与 localtask 的 `localtasks.json` 完全分离——两套循环并行不冲突。
  - **UI 完整编辑入口**（`localtask/view.jsx`，任务看板）：
    - 页面顶部新增「时间目标」汇总卡：列出**所有目录**的 timegoal（含还没在
      看板里出现过的目录——CLI 先设、agent 后 wait），支持**新建**（填目录 +
      时长 + 提示词）、**编辑**（改时长/提示词；默认保留起点，勾「重置起点」
      才从头计）、**清空**；状态列显示 `剩 mm:ss` / `已到点`，每 1.5s 刷新。
    - 主题卡里 timegoal 行**恒显示**：已设置 → 倒计时 + 查看/编辑/清空；
      未设置 → 「未设置时间目标 + 设置」（直接为该目录新建）。
    - 时长输入带快捷按钮（30 分钟 / 1 / 2 / 3 / 8 小时），不用手打秒数。
    - 编辑一律走 `PATCH /api/timegoals`（保留起点）；只有勾「重置起点」才走
      `POST`（= `set`，计时清零）。
  - 模块边界：timegoal service 不读 localtask service；`topicKeyFor / stampNow
    / parseStampMs` 是 4-6 行的纯工具，本地复制避免跨模块耦合；纯函数
    `evalTimegoal(goal, nowMs)` 不读时钟、便于单测钉边界。
  - 单测 `tests/unit/timegoal.test.mjs`：duration / prompt 边界、`evalTimegoal`
    四时段、set → show → check 链路、update 保留起点、不同 cwd 隔离、模拟到点、
    store 损坏容忍、环境变量覆盖、prompt 含换行/Unicode 原样回显。
  - 配套 skill `kv-timegoal`：`nx-kv skill install kv-timegoal`。`SKILL.md` 与
    `references/workflow.md` 强调 timegoal 与 localtask wait 等其它命令族完全独立
    ——skill 文字里不出现"`localtask wait` + `timegoal check`"的搭配示例。

### Fixed

- **短时限等待被秒级截断「吃掉」：`waitingUntil` 只存到秒。** `stampNow` 是**截断**
  不是四舍五入——真实 deadline `S+1.97s` 存成 `"S+1"` 后解析回来是 `S+1.000`，比真实
  时刻早了近 1 秒。等待时长只有 1~2 秒时这点误差能吃掉**整个窗口**：wait 若恰好在
  某秒最后 ~40ms 启动，事件流 100ms 后轮询时判定「不在等待」→ `waiting` 事件永远推
  不出来（`tests/unit/localtask-sse.test.mjs` 由此带 ~4% 的 flake，实测 flake 率与
  40ms/1000ms 的理论值吻合）。
  - **修法**：`setWaiting` 额外写毫秒精度的 `waitingUntilMs`（epoch ms）；判定一律走
    `deadlineMsOf()`（优先毫秒值，老数据回退解析字符串）——`isLiveWaiting` /
    `watchEvents` / 面板倒计时全部改用它。`watchEvents` 判「新一轮等待」也从比较
    秒级字符串改成比较毫秒 deadline（同一秒内开始的两次等待字符串相同，靠它判会漏）。
  - 真实影响：默认 180s 超时下截断误差无感（相对误差太小），但**判据正确性**不应
    依赖时长够长；面板倒计时也不再提前 1 秒归零。
  - 回归测试 4 例：字符串已过期但毫秒值未到 → 仍算等待中；毫秒值也过期 → 不算；
    老数据无 `waitingUntilMs` 回退字符串；真实 wait 写入毫秒值且与字符串同秒。

- **「等待中」永远不结束：僵尸 `waiting` 标志残留。** 面板上某个主题永远显示
  「等待中 已等 760:35 · 剩 0:00」，点「关闭」也没反应。
  - **根因**：`waiting` 标志由 wait 进程写入、结束时在 `finally` 里复位；但 wait
    被**强杀**（SIGKILL / 任务管理器杀 / 终端关掉 / 机器崩了）时 `finally` 不会执行，
    标志就永久留在 store 里。曾实测：gs-ac 的 wait 在 22:29 开始、应在 22:32 超时
    收尾，但进程没了 —— 于是标志卡住，用户 23:14 点「关闭」也**没有活进程**来消费
    `cancelRequested`。
  - **修复**：判定「是否真的在等」统一走新函数 `isLiveWaiting(t)` ——
    `waiting` 为真**且**截止时刻还没过。截止已过 = 那个 wait 本来也该收尾了 =
    没人真在等。此前 `countWaitingTopics()` 与 `watchEvents()` 各有一份内联判断，
    `topicView()` 却只看裸标志，于是面板看到的是假状态。
  - 改动点：`topicView()` 对外把 `waiting` 抹成假值、另给 `staleWaiting` 标记；
    `pruneTopics()` / `removeTopic()` / `removeTopics()` / `cancelWait()` /
    `countWaitingTopics()` 全部改用 `isLiveWaiting`。
  - **连带修好的三处卡死**：僵尸等待的主题过去永远躲过 `prune`（空主题也清不掉）、
    被「等待中不能删」挡住、也阻塞面板空闲自释放。
  - 面板显示改为「**已结束（上次等待超时，进程已退出）**」，如实说明发生了什么，
    而不是让倒计时一直转。
  - 单测 `tests/unit/localtask-stale.test.mjs`（7 例）：`isLiveWaiting` 四个分支 +
    僵尸等待在 list / count / prune / remove / cancel 各路径的表现 + 正常等待不受影响。

- **`localtask wait` 会重复打开多个浏览器窗口**。根因是「有没有活标签」这条判据失效：
  服务端 `panelPresence()` 统计的是 `/api/localtasks/events` 上的活动 SSE 连接，
  但面板页改成 1.5s 轮询后**再也没有建立过 SSE**，presence 恒为 0 ——
  于是每次 wait 都以为没人在看、都开一个新窗口，等待期间还每 20s 再开一个。
  - **面板补上常驻 SSE**（`localtask/view.jsx`）：既是 presence 的信号，也顺手把
    waiting / reminder / resolved 变成即时刷新，轮询退化为兜底。
  - **wait 开窗加三道闸**：初次开页即计入冷却（页面加载到 SSE 连上之间有空窗，
    否则 5s 后第一次复查就会再开一个）；单次探测为 0 不算标签被关，要**连续两次**
    （≈10s）探不到才重开 —— 后台标签被冻结、SSE 自动重连、网络抖动都会短暂掉 0；
    一次 wait 最多开 3 个窗口，避免浏览器拦脚本时刷成窗口风暴。
  - 单测 `tests/unit/localtask-window.test.mjs`：`shouldReopenWindow` 四个分支 +
    `panelPresence` 的连接计数与断开归零。

## [0.9.0] - 2026-10-16

### Added

- **任务附件：正文里用标准 markdown 嵌图片与文档，并可同步到本地给 agent 直接读。**

  - **嵌入语法就是标准 markdown**，不发明新方言（解析实现只有一处：
    `src/modules/todo/attach.js`，Node 与浏览器共用）：
    `![说明](fileId)` 图片（面板内联预览）、`[文件名](fileId)` 其他文件（docx/pdf…）。
    `fileId` 是后端图床的不透明 id（32 位 hex，原文件名带后缀时结尾接 `.<ext>`）。
    **判定刻意收窄**：URL（含 `://`）、站点路径（`/…`）、相对路径（`./…`）一律按
    普通 markdown 原样保留 —— 否则任务里写条普通链接就会被当成附件，
    然后预览 404、同步白跑一趟网络。
  - **新模块 `file`**：`file upload / list / get / remove / content / sync`。
    上传走后端 multipart（`POST /api/v1/files`，字段名 `file`）；`file content` 在
    HTTP 侧把后端出图内容原样透传（面板 `<img src="/api/file/content/<id>">` 用），
    CLI 侧只打印地址与本地路径。
  - **`file sync`：把附件同步到本机** —— 存在的唯一理由是让 agent **读本地文件而不是读网**。
    默认落到 `~/.nx-kv/attachments/<groupId|default>/`（`NX_KV_ATTACHMENTS` 可改根目录），
    同目录 `manifest.json` 记「fileId → 本地文件名 + 大小」，所以二次同步跳过未变更的。
    本地文件名优先取正文里的说明文字（`![设计稿.png](id)` → `设计稿.png`），否则退回
    fileId 并按 Content-Type 补扩展名（没有扩展名，Windows 上双击打不开）。
    `--ids` 只同步指定附件；`--prune` 清理本地已不在后端的（**仅在全量同步时生效**——
    带 `--ids` 再 prune 会把没列出来的附件一起删掉）；`--dryRun` 只列不落盘。
  - **`todo attach` / `todo attachments`**：把附件**追加**到任务正文；列出某条任务
    引用了哪些附件、本地是否已有。`todo attach` 会拒绝不像 fileId 的值（比如 URL）。
    ⚠️ 追加会改写正文，而定位按正文内容（`--ref`）—— 连续操作要用**新的** text。
  - **新模块 `setting` + 面板开关：「读任务时自动下载附件」。**
    `nx-kv setting get` / `nx-kv setting set --autoSyncAttachments[=false]`
    （面板在「清单」页工具栏）。开启后 `todo list` / `todo get` 会同步正文引用的附件，
    给每个任务附加 `attachments[]`（`id / kind / name / localPath / synced`，
    **localPath 是本地绝对路径**），并用 `attachmentsSync` 汇报这一轮
    `downloaded / skipped / failures`。**下载失败不阻断读取** —— 附件拿不到与
    清单读不到是两件事，失败如实进 `failures`，本地已有旧版本时继续用它。
    默认**关**：开启意味着每次 list/get 都触网，对「只想看一眼清单」是纯负担。
  - **`attachments` 标注与开关无关**：关掉开关后不再同步，但「这条任务挂了附件」
    仍会出现在 `attachments[]` 里（`localPath` 反映本地已有则给路径）。
  - 前端：`todo` 的编辑从单行 dialog 换成完整编辑器弹窗（`editor.jsx`）——
    **粘贴（Ctrl+V）/ 拖入 / 选择文件** 三条路都能上传，自动插到光标处、实时预览；
    列表里图片以缩略图内联、其他文件显示为可点附件（`markdown.jsx`）。
    - **Ctrl+V 直接粘截图**是主路径：截图工具不给文件名，`upload.js` 会替它起
      `粘贴图片-<时间戳>.png`（这个名字会一路用下去：正文说明文字 + 落盘文件名，
      退化成 `image.png` 就再也认不出是哪张）。一次粘多张带序号，不重名。
    - 拖拽挂在 **window** 上而不是编辑区上：往弹窗里丢文件、落点差一点也该接住，
      而不是让浏览器把文件打开；只在拖**文件**时介入（拖选中的文字不弹提示）。
    - 批量上传**先收齐再一次性插入** —— 边传边插会跟光标位置打架
      （插入后 DOM 里光标还没更新，第二个附件会算错落点、变成倒序）。
    - 纯文本粘贴不拦截，交给浏览器默认行为插到光标处。
    - 快捷键 <kbd>Ctrl</kbd>+<kbd>Enter</kbd> 保存；字符计数与插入语法提示常驻。
  - 「快速新增」那一栏也能 Ctrl+V 贴图：贴张截图再回车，任务与附件一次成型。
  - 「附件自动下载」做成胶囊开关（面板「清单」页），悬停显示附件会落到哪个目录。
  - `core/fileapi.js`（后端文件客户端，与 kvapi 共用同一套信封判定）、
    `core/attachstore.js`（本地镜像与台账）、`core/config.resolveGroupId`
    （模块间共享的 group 回落规则 —— todo 读 KV 与 file 选分组/本地目录必须同一条，
    否则会出现「任务读 A 组、附件同步 B 组」这种不报错的错位）。
  - 本机服务的请求体上限 4MB → 24MB：面板上传走 base64 JSON（膨胀 ~33%），
    10MB 的图会变成 ~13MB 的请求体。

### Changed

- `core/kvapi.js` 的 `call` 改为导出，供 `core/fileapi.js` 复用（两处各写一遍
  信封判定迟早分叉）。
- `todo list` / `todo get` 的每个任务可能多出 `attachments[]`；开启自动下载时
  顶层多出 `attachmentsSync`。未开启时**没有** `attachmentsSync`，其余字段与旧版一致。

### Tests

- `tests/fake-backend.mjs` 增加文件端点，并**手写 multipart 解析** ——
  用 JSON 假装上传就测不出「boundary 丢了」「字段名写错」。
  假后端刻意**不返回 originalName**，与真实后端一致：本地文件名只能自己解决。
- `tests/smoke.mjs` 新增 25 项：上传（图片/docx）、list/get/remove、content 直出字节、
  嵌入追加、`file sync` 落盘与二次跳过、开关打开后读任务自动下载并回传全路径、
  关掉后不再同步但标注仍在、非法 fileId 被拒。
- `tests/unit/attach.test.mjs` 新增 9 项：嵌入解析的边界（普通链接不许被误判、
  去重保序、说明文字取首次出现、往返一致）。

## [0.8.5] - 2026-10-13

### Added

- **本地任务新增「全局任务池」（跨目录共享队列 + 工作窃取）**，参考 Go 调度器的
  local runq + global runq 两层模型：
  - `wait` 的领取顺序变为：本目录队列 → **全局任务池** → 阻塞。本地取不到时自动
    去全局领，全局也没有才阻塞；**显式传 `--cwd` 不会关闭全局兜底**（防止调用方
    习惯性传 cwd 导致池子无人领取）。返回新增 `source: "local" | "global"` 标明
    任务来源，旧字段全部保留。
  - 发布进池子：`localtask add --global "<任务文本>"`（CLI/HTTP 同名 flag；
    `--global` 时 `--cwd` 被忽略）。不限定接收方、谁闲谁领的任务走这里。
  - 多个 agent 同时阻塞时，全局任务按阻塞先后（FIFO）实时投递给最早等待的；
    跨进程由既有 0.5s 轮询兜底，同样本地优先、全局其次。
  - 全局主题在 `localtask list` 与面板「本地任务」页永远置顶（名称「全局任务」，
    key 固定 `__GLOBAL__`，卡片带「全局」徽章）；面板回填表单新增「全局」勾选，
    选中全局主题卡片时只能推全局。
  - 全局主题默认受保护：`topic remove --key __GLOBAL__` 需 `--force`、
    `topic remove-many` 将其计入 `skipped`（reason `protected`）、`prune` 永不清理；
    它不是等待源——`cancel` 返回 `global_not_waitable`、永不计入等待数。
  - 任务级 `get/update/remove/reorder` 新增 `--key` 寻址（与 `--cwd` 二选一），
    全局主题没有 cwd、只能按 key 管理。

### Fixed

- **落盘并发安全**：`saveStore` 进程内串行化（链式队列）——此前同进程两个写操作
  重叠时共用同一个 `.tmp` 中转文件，先完成的 rename 会把 tmp 消耗掉、后一个
  rename 直接 ENOENT 崩溃（全局唤醒与等待复位并发时必现）；rename 另加 Windows
  EPERM/EACCES 小退避重试（目标文件被并发读者/杀软短暂锁住的瞬态失败）。

## [0.8.4] - 2026-10-12

### Added

- **主题总览加「实时连接」探活指示灯**：1.5s 数据轮询 + EventSource 双心跳，
  主题总览标题旁显示「实时连接正常 / 连接断开，正在重连… / 正在连接…」三态
  （断线用红色语义提示）；轮询失败不再每 1.5s 弹错误 toast，统一由指示灯提示。
- **主题现状 / 上一轮完成总结 / 长任务文本支持点击弹窗阅读**：在原位完整展示基础上，
  叠加点击在居中模态框中专注阅读（长任务文本长度 >50 时才显示可点击指针）；
  支持点遮罩、按 Esc 或「关闭」按钮退出。纯前端交互、无新接口。
- **wait 生命周期事件流（后端 SSE）**：
  - HTTP 为 **SSE** `GET /api/localtasks/events`（可带 `cwd`/`key` 过滤，缺省订阅全部主题，
    首帧 `: connected`、每 15s 心跳、断线自动重连）；CLI 等价为
    `localtask events [--cwd|--key]`，逐行 NDJSON。
  - 事件三类：`waiting`（开始等待，连接时已在等待补发 `replay` 快照）、
    `reminder`（剩余 **30s / 10s** 各提醒一次）、`resolved`（`delivered` 被回填 /
    `timeout` 超时；对等待标志残留的僵死状态补发 `stale:true` 的 timeout）。
  - 后端生成器 `watchEvents` 与传输 `streamEventsSSE` 解耦，单测可独立驱动生成器。
  - `api.js` 增 `action.stream === true` 机制：透传 req/res 给 action.run，
    由 action 自己接管响应（SSE 等长连接用得到）。

## [0.8.3] - 2026-10-12

### Changed

- **wait 统一到常驻主面板（固定端口 7877），彻底移除随机端口临时弹窗**：
  - wait 阻塞时不再在 wait 进程内临时起 http 服务器/弹窗，而是复用 `nx-kv serve` 的
    「本地任务」页：已在运行则直接打开并深链到当前主题
    （`#/localtask?key=<主题>&cwd=<目录>`，前端按 key/cwd 自动选中）；
  - 主面板未运行时，wait 在后台 **detached 自动拉起** `nx-kv serve --no-open
    --auto-exit`（独立常驻进程，健康检查通过后再开浏览器；拉起失败只降级为纯阻塞、
    绝不报错中断）；
  - **主面板页面常驻、提交后不关闭、可连续排队**；wait 拿到任务或超时退出后 serve 依然存活，
    回填统一由约每 0.5 秒的跨进程文件轮询取走（独立进程写入返回 `delivered:false`）；
  - `--no-open` 语义保持：不开浏览器、也不自动拉起 serve，仅阻塞等待（冒烟/CI 依赖）。

### Removed

- 删除随 wait 生命周期起停的随机端口临时弹窗服务器及其内嵌页面
  （`src/modules/localtask/popup.js`），以及与之重复的弹窗专用 HTTP 路由；
  实时任务统一在固定端口常驻主面板完成。
  **行为变更**：不再有「wait 结束即关闭」的临时窗口，也不再输出随机端口地址——
  请改用常驻面板 `http://127.0.0.1:7877/`（wait 会自动打开/拉起）。

## [0.8.2] - 2026-10-12

### Added

- **实时任务 wait 返回任务时自动追加「收尾提醒」（可配置，默认开启）**，防止 agent 在长对话里
  漂移、偶尔忘记最后再 wait 一次：
  - wait 交付任务时在 `task.text` 末尾拼接一段固定提醒（默认大意：规划计划、完成本任务，
    计划的最后一个动作是再次调用 `nx-kv localtask wait` 收尾本轮，拿到下一条或超时前不要提前结束）。
  - 只作用于**返回给 agent 的载荷**，面板/库存里的任务原文保持干净、不被改写；原文已包含同样
    追加语时幂等不重复追加。
  - 可在「本地任务」页配置（编辑、保存、恢复默认、一键关闭），CLI/HTTP：
    `localtask config --suffix "<文案>"`、`--no-suffix` 关闭、`--reset-suffix` 恢复默认
    （HTTP `PATCH` 传 `"suffix": ""` 关闭）；
    `PATCH /api/localtasks/setting` 增 `suffix` 字段，设置视图增 `taskSuffix`/`defaultTaskSuffix`/`suffixEnabled`。

### Fixed

- `loadStore` 重建 settings 时只保留 `timeoutSec`、把 `taskSuffix` 字段丢掉，导致
  第一次 PATCH 关闭后第二次 PATCH 改超时，taskSuffix 会被默认值覆盖（仅 0.8.1 受影响）。

## [0.8.1] - 2026-10-12

### Added

- **常驻面板空闲自释放（serve --auto-exit）**：面板（web）全关且无等待中的主题时，
  serve 进程优雅退出，释放端口——避免后台留一个永远没人看的常驻进程。
  - `nx-kv serve` 新增 `--auto-exit`（配 `--idle <秒>` 调宽限期，默认 120s）。开启后，
    **面板页全部关闭、且没有任何等待中的主题**并持续超过宽限期时，进程优雅退出、释放端口；
    下一次 `localtask wait` 需要时会自动重新拉起（冷启动 <1s）。**用户手动 `nx-kv serve`
    默认不带该标志，面板不会自己跑掉**。
  - 判定「面板是否还开着」用的是任意面板请求的最近时间（SSE 连接数会随切页归 0，
    不能用），为此新增 `GET /api/ping`（纯本机快返回）并在面板壳层每 15s 打一次心跳，
    任意页面停留都算「面板开着」。
  - 两条硬性否决：**有等待中的主题**（agent 正阻塞等人，面板是唯一提醒源）与
    **有活动 SSE 标签**时不释放；`waiting` 标志若已过 `waitingUntil` 截止时刻（wait
    进程被强杀后的残留）不计入，避免残留标志让进程永不释放。
  - 从未有面板客户端连过（无 GUI / 开页失败）时用更长的兜底上限（默认 600s），
    避免与 wait 的「无标签就重开页」互相拉扯出 spawn 抖动。
  - 新增 `src/modules/localtask/panel-guard.js`（纯判定 `shouldAutoExit` + 可注入
    时钟/定时器的看门狗 `startPanelIdleGuard`）与 `countWaitingTopics()`。

- **主题卡「等待中」勋章显示等了多久，并可一键「关闭」这个等待**：
  - 勋章文案由「等待中 m:ss（剩余）」升级为 **`等待中 已等 m:ss · 剩 m:ss`**：
    新增 `waitingSince`（等待起点）落盘——只靠 `waitingUntil`（截止时刻）反推不出起点，
    因为超时上限本身可被改写；旧记录缺该字段时自动退化为只显示剩余。
  - 勋章内新增 **「关闭」按钮**：点确认后**只关等待**——阻塞中的 `wait` 立即收尾并返回
    `{status:"timeout", cancelled:true}`（走与超时同一条出口，agent 侧不必认识新状态，
    照常结束本轮），**不删主题、不删任务、不动队列**。
  - 新增 action `localtask cancel`（CLI `nx-kv localtask cancel --cwd/--key`，
    HTTP `POST /api/localtasks/cancel`）；对「不在等待中」的主题是无操作
    （`{cancelled:false, reason:"not_waiting"}`），不报错。
  - 关闭标记（`cancelRequested`）**只生效一次**：`setWaiting` 在每次等待开始时清掉残留，
    避免「用户点关闭」与「上一轮 wait 收尾」撞车后误杀下一轮等待；wait 端每 0.5s 轮询取走，
    另在等待登记完成后立即复查一次，不让用户白等半秒。

## [0.8.0] - 2026-10-11

### Added

- **新增内置 skill `kv-submit`（提交侧）**：把当前对话总结上下文、提炼出用户需求，
  打包成自包含任务文本，通过 `nx-kv localtask add --cwd "<目标目录>"` 委托给在
  别的目录工作的 agent；含任务文本模板、拆分/排序/跟踪与避坑清单
  （`references/submit-workflow.md`）。
- **新增内置 skill `kv-localget`（领取侧）**：agent 在自己目录里主动领取排给本目录
  的任务（`localtask list` 查看待领取、`wait` 队列非空时立即取走），附单条
  查看/编辑/删除/调序等队列管理。

### Changed

- **⚠️ 破坏性：功能域「实时任务输入」更名为「本地任务」（localtask），阻塞等待（wait）
  只是其中的一个子功能。**
  - CLI 子命令 `nx-kv sessiontask *` → `nx-kv localtask *`（add / list / get / update /
    remove / reorder / config / prune / wait / topic remove / topic remove-many）；
  - HTTP 路由 `/api/sessiontasks*` → `/api/localtasks*`；面板页「实时任务」→「本地任务」，
    弹窗标题与面板内命令示例同步更新；
  - 存储文件 `~/.nx-kv/sessiontasks.json` → `localtasks.json`：新文件缺失时自动读取
    旧文件、首次保存落到新文件（旧文件保留不删），队列数据零丢失；存储路径环境变量
    改名 `NX_KV_LOCALTASK_STORE`，旧名 `NX_KV_SESSIONTASK_STORE` 仍然兼容。
- **内置 skill `kv-sessiontask` 重命名为 `kv-waittask`（等待侧）**：安装名、group 名
  同步改为 `kv-waittask`（`nx-kv skill install kv-waittask`）；CLI 命令名随上一条改。
  已装旧版的用户重新 `skill install kv-waittask` 即可，旧
  `~/.claude/skills/kv-sessiontask/` 目录可手动删除。
- **内置 skill `kv-local` 定名前改名为 `kv-localget`（领取侧）**：随本版首次发布，
  无迁移成本。
- **kv-waittask 文档对齐 v4 队列模型**：现状总结只是状态展示（并记录为被取走任务的
  「本轮完成总结」），不再作为等待点 key；队列按工作目录划分、同目录多次 wait
  共用同一队列，任务按先后领取。工具调用超时建议从 120000ms 修正为 300000ms
  （CLI 默认阻塞 180 秒）。README 同步修正该节。

## [0.7.0] - 2026-10-09

### Added

- **支持删除整个主题与批量删除**：
  - 「实时任务」页主题卡片右下角新增「删除主题」，一次删除该主题及其全部任务；
  - 卡片左上角可勾选（总览标题处支持「全选」），顶部「批量删除 (N)」一键删除多个主题。
  - 新增 CLI/HTTP：
    - `nx-kv sessiontask topic remove --cwd "<目录>"`（或 `--key`）/ `DELETE /api/sessiontasks/topic`；
    - `nx-kv sessiontask topic remove-many --keys "<k,k>"`（也可 `--cwds` 或 `--all`）
      / `POST /api/sessiontasks/topics/remove`。
  - 安全保护：等待中的主题默认不删（避免阻塞的 agent 干等到超时），界面二次确认、
    命令加 `--force` 才连等待中一起删；批量返回 `{count,removed,skipped}`，skipped
    列出被跳过的「等待中 / 不存在」主题。
- 新增删除/批量删除单测与冒烟断言。

## [0.6.0] - 2026-10-08

### Added

- **待领取任务队列支持拖拽重排序优先级**：
  - 「实时任务」页队列的待领取行可按住拖拽（行首 ⠿ 手柄），拖动时半透明、目标行
    显示上/下落点指示线，松开即调整领取顺序；表格反转显示，落点已正确映射到数组真实顺序。
  - 同时提供「提前 / 置后」按钮作为拖拽之外的兜底（窄屏/触屏友好），边界自动禁用。
  - 新增 `nx-kv sessiontask reorder --id <编号> (--beforeId <编号> | --afterId <编号>) [--cwd]`
    与 HTTP `PATCH /api/sessiontasks/reorder`；只在待领取任务之间换位，已领取（历史）任务
    固定不可移动；非法输入（同时给/都不给/移到自己/移动已领取）一律显式报错。
- 新增 reorder 逻辑单测；全套 51 项全绿。

## [0.5.0] - 2026-10-08

### Added

- **skill 命令补齐为完整多 skill 形态（严格按脚手架 B04）**：
  - `nx-kv skill list`：列出包内可装 skill（nx-kv / kv-sessiontask）、默认安装项与可装 group；
  - `nx-kv skill groups`：列出 groups.json 的 group → 其包含的 skill；
  - `nx-kv skill install [name] [--to <dir>] [--force]`：显式装某个 skill；
  - `nx-kv skill install --group=<key> [--to <dir>] [--force]`：一键装整组（`<name>` 与
    `--group` 互斥，同时给报 INVALID_INPUT）；
  - `nx-kv skill get [name] [ref] [--to <dir>]` / `--group=<key>`：输出 skill 全文（prefix +
    sentinel + 正文 + install 状态），供外部 agent 一键拿全上下文。
  - 新增 `assets/groups.json`（默认 group key = nx-kv）；缺失/损坏时降级为目录扫描，
    schema 错显式报错，不静默。
  - HTTP 新增 `GET /api/bundled/groups`、`GET /api/bundled/content`。
- 新增单测 `bundled-multiskill.test.mjs`（20 项断言：三种 install、默认标记、降级、
  schema 错、幂等、部分冲突聚合、get 整组）；全套 50 项全绿。

## [0.4.1] - 2026-10-08

### Added

- **待领取任务可在队列里直接编辑**：「实时任务」页的任务队列中，状态为「待领取」
  的任务新增「编辑」按钮，行内内联修改（Ctrl+Enter 保存、Esc 取消），复用既有
  `PATCH /api/sessiontasks/item`（`sessiontask update`）；已领取的任务作为历史不提供
  编辑，仅可删除。

## [0.4.0] - 2026-10-08

### Added

- **清理旧脏数据 `sessiontask prune`**：清理「旧模型迁移来的无目录主题」与
  「空主题」；等待中的主题一律保留，`--all-finished` 可连同已全部领取、无待领
  的主题一起清，`--dry-run` 只报告不改动。CLI 与 HTTP（`POST /api/sessiontasks/prune`）
  同源，「实时任务」页主题总览右上角新增「清理旧数据」按钮。
- **任务队列记录 agent 每一轮的完成总结**：任务被领取（queued 取走或 delivered
  实时回填）时，把它所回应的「agent 上一轮完成总结」记入该任务（`roundSummary`），
  常驻面板与弹窗的队列在任务文本下以「上一轮完成：…」展示，跨轮现状不再被覆盖丢失。

## [0.3.2] - 2026-10-08

### Fixed

- **实时任务弹窗：agent 领取（回填 delivered）后不再显示倒计时**。此前弹窗在
  agent 已取走任务后，状态栏的倒计时仍继续走到 0；现 agent 一旦领取即隐藏整个
  倒计时状态条（倒计时只在「等待回填」时有意义），计时器同步停止。常驻面板主题
  卡本就仅在等待中显示倒计时、领取后显示「已结束」，行为一致。

## [0.3.1] - 2026-10-08

### Changed

- **实时任务（sessiontask）主题改按「工作目录名」识别**：主题 key 取 cwd 的
  目录名（basename，如 `br_ct`）——在该目录执行 CLI 即自动领取对应队列的一条
  任务；同名目录（即使完整路径不同）共用同一队列，不同目录互不串。
- **主题拥有可堆积的任务队列**：同一主题下的回填按队列堆积、逐条领取；现状
  （`--summary`）不再是 key，仅作状态展示。替代 0.3.0「现状总结即等待点 key」
  的 slots 模型，旧数据自动迁移为主题。

### Added

- **阻塞超时支持在 Web 页面配置**：「实时任务」页顶部新增超时选择，默认/推荐
  **180 秒（3 分钟）**、上限 **600 秒（10 分钟）**，超上限自动截断；`wait`
  未带 `--timeout` 时采用该配置。新增 `sessiontask config --timeout <秒>`。
- 放宽单条任务内容与现状长度上限（任务 20000 字、现状 2000 字）。

## [0.3.0] - 2026-10-06

### Added

- **新功能域「实时任务输入」（sessiontask）**：在一个对话里通过工具调用实时向
  agent 回填任务，替代在原始输入框打字。agent 完成当前任务、提交结果后，把
  `nx-kv sessiontask wait --summary "<当前现状总结>" --json` 作为本轮**最后一个
  动作**调用——命令阻塞，自动在本机临时起 http 服务器并打开浏览器弹窗；用户针对
  该现状回填后解除阻塞，把新任务作为工具结果返回给 agent 继续，循环往复。
  - **现状总结即等待点 key**：相同现状（逐字一致，忽略首尾/连续空白）复用同一
    等待点，不同现状分散为不同等待点；用户在面板「等待点总览」看清各现状、点选
    **分别回填（分散答复）**。
  - **阻塞超时默认 120 秒（2 分钟）**：未回填则返回 `{status:"timeout"}`、
    exit 0，agent 据此安静收尾结束本轮；超时是业务结果不是错误。
  - **排队语义**：任务可提前投递；等待点非空时 wait 立即取走、不开窗。
  - **纯本机协调**：数据存本地文件（`~/.nx-kv/sessiontasks.json`），
    不依赖 KV 后端、不需登录；路径可用环境变量 `NX_KV_SESSIONTASK_STORE` 覆盖。
  - CRUD 五操作 `sessiontask list / get / add / update / remove` 两端可达（均按
    `--summary` 定位），面板新增「实时任务」页（等待点总览、点选回填、任务表、删除）。
- **新内置 skill `kv-sessiontask`**：教 agent 四条硬规则——wait 必须在最后一步、
  工具调用超时设 120000ms、wait 必传现状总结作为 key（同现状同句、新现状新句）、
  timeout 即收尾。含完整时序、分散答复与避坑（`references/sessiontask-workflow.md`）。
  安装：`nx-kv skill install kv-sessiontask`；`skill list` 现列出两个 skill。

## [0.2.1] - 2026-09-27

### Added

- **Web 面板图标入库**：favicon（ico + 16/32/48 png）、logo、圆角 logo 现在随包分发，
  `nx-kv serve` 起的面板页签、桌面快捷方式、添加到主屏（apple-touch-icon）都有图标了，
  并新增 `theme-color`（移动端地址栏与图标同色）。
  图标源在 `src/web/frontend/public/`（Vite publicDir，构建时自动拷进产物），
  与 nx-as / nx-rp / nx-sk / nx-nx 同构；不放 `assets/` 是因为那是 skill 安装目录，
  会被 `skill install` 一起装到用户机器。
- **smoke 新增断言**：`/favicon.ico` 必须 200，防止图标再次从产物里丢失。

### Fixed

- `.gitignore` 误把 `src/web/frontend/public/` 当 dev 产物忽略（vite 从不在那里产生东西，
  它是静态源资产的标准位置），导致此前图标从未入库、clone 后构建出无图标面板。

## [0.2.0] - 2026-09-26

### Changed

- **⚠️ 破坏性：单条任务操作改为按「内容」定位，不再接受 id。**
  `todo get / update / remove / done / freeze / unfreeze` 一律改用 `--ref "<内容整串>"`。

  原因是 id 根本不足以定位一条任务：
  1. 分配只扫「待办 + 冻结」，任务完成后 **id 会被复用**（实测 done 有 68 条、其中 id=29 有 7 条）；
  2. 同一主题下内容重复本来就是常态（「修复登录页」这类任务会反复投递）。

  `id` 现在只是**给人看的元数据**：仍然分配、仍然出现在 `--json` 输出里
  （`todo.add` 的返回也保留 `id`，兼容既有调用方），但**不再是任何命令的入参**。

  ```bash
  # 之前
  nx-kv todo done 29 --result "已接入"
  # 现在（内容含空格要加引号）
  nx-kv todo done --ref "把 watchkv 的告警接进来" --result "已接入"
  ```

  消歧方式不变：`--pick <n>` 按编号选、`--topic <名字>` 按主题收窄；
  命中多条时仍然**拒绝猜**。`update` 的消歧旗标是 `--match-topic`。

- **HTTP 路由**：单条操作的路径从 `/api/todo/:id` 等改为固定的 `/api/todo/item`，
  定位内容走 `ref` 参数（中文文本塞进路径段在编码与可读性上都不划算）。
  受影响的端点：`GET/PATCH/DELETE /api/todo/item`、
  `POST /api/todo/done|freeze|unfreeze`。

- **面板**：任务的「同 id 有 N 条」提示改为「同内容×N」；所有按钮改传内容定位。
  对已走 `/api/todo/:id` 的旧客户端不兼容。

- **默认端口 7820 → 7877**。

### Added

- **`--ref` 为空时报 `INVALID_INPUT`**：挡住「忘了传 --ref 却恰好命中一条 `text` 为空
  的坏数据」这种随机改数据的路径。
- **装载期自检**：action 声明里若有 rest 型 flag（吃掉其后全部 token），
  必须排在 `flags` 最后——否则后面的旗标会被静默吞掉。
  *当前未启用 rest flag*（它无法与 `--pick` 组合，而消歧比少打引号重要），
  自检与判定函数留着，供将来启用时不再踩坑。
- **eslint 约束**：`src/modules/todo/**` 禁止用任务 id 拼定位路径。
  只保留这一条语法上说得清的规则——`{ id: nextTaskId(...) }`（分配新 id）、
  `{ task, id: task.id }`（回传）、`#{t.id}`（展示）都与定位无关，
  会误伤的规则比没有规则更糟。

### Fixed

- `locateAll` 改为**整串精确比对**，不做前缀/模糊匹配——「看起来像」不该被当成「就是它」。
- 错误文案不再把 id 当作任务标识（`task id=29 不存在` → `task「旧记录」不存在`），
  改用它真正用来定位的那个键。

## [0.1.0] - 2026-09-16

首个版本。KV 清单（todo）的 CLI + Web 面板，对接 GoFrame KV 后端（默认 `192.0.2.47:8988`）。

### Added

- **清单 CRUD**：`todo list / get / add / update / remove`，覆盖四把 key
  （`todo:open` / `todo:done` / `todo:freeze` / `todo:topics`）。
- **状态流转**：`todo done / freeze / unfreeze`，以及 `todo archive` 把旧完成记录归档到冷 key。
- **主题**：`topic list / add / remove`（带各状态任务数）。
- **主题提示词**：`prompt set / get / remove` —— 存 `todo:prompt:<topic>`，
  让 agent「拿任务即拿上下文」。
- **工作空间完整 CRUD**：`group list / get / add / update / remove`（声明为集合资源，
  五操作齐备且两端可达）+ `group current / use / members`。
  切换只改本机配置；解散有前置条件（组内须无 KV），且**不能解散当前使用中的空间**。
- **面板**：「已完成」列可一键**归档旧记录**（移到 `todo:done:cold:<日期>`）；
  任一列超过 15 条自动折叠，避免历史记录把待办挤出视野。
- **认证**：`auth login / logout / status / me`。token 存 `~/.nx-kv/config.json`，
  密码交互式隐藏输入、**不落盘**。
- **Web 面板**：`nx-kv serve`，三页（清单 / 工作空间 / 登录），无 emoji、单色、
  响应式、状态持久化、路径与标识点击即复制。
- **内置 skill**：`nx-kv skill install` 把 `assets/nx-kv/` 装到 `~/.claude/skills`，
  供 agent 学会用这个 CLI 领任务。
- **自省命令**：`routes`（命令 ↔ 路由对照 + `--http` 反查）、`bootstrap`（一次拿齐上下文）、
  `health`。

### 架构

沿用 server-cli-web 标准骨架：**一条 action 声明同时驱动 CLI、HTTP、面板**，
三端不可能分叉；分层由 eslint `no-restricted-imports` 强制；
`tests/unit/registry.test.mjs` 断言模块目录 ↔ 后端注册表 ↔ 前端视图注册表三方对齐。

### 安全

- 后端信封是 `{code,message,data}` 且 **HTTP 恒为 200**，成败看 `code` —— 判断收在一处。
- `remove` 等变更操作**按数组下标定位**，不按 id 批量过滤。
- 跨站写请求被 Origin 校验拒绝；静态服务做 resolve 后前缀校验。

### 已知问题

- 历史版本（≤0.1.1）把 `id` 当定位键，而同 id 多条是常态。
  单条操作现已改为按内容定位（见顶部 0.2.0），数据结构本身不变 ——
  既有记录里的 id 照旧保留，只是不再参与定位。

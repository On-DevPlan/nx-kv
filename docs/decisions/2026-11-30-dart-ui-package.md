# Dart 面板包：serve 与 ui 一起发，宿主只留适配器

- 状态：落地中（包已建、CI 门禁已加；发布通道未定）
- 日期：2026-11-30
- 相关：`.github/workflows/contract-guard.yml`、`packages/nx_kv_lab/`

## 背景

`contract/dart` 是生成物，fr 以 `git: ref: main` 消费、`pubspec.lock` 钉 `resolved-ref`。
pub 对 git 依赖没有版本范围，nx-kv 的每一次 main 前进都等价于一个新版本 ——
fr 只能改 lock，于是一天一个 `chore/nxkv-lock-<sha7>` 分支。

实测：nx-kv 近 30 天 566 次提交，契约指纹只变了 10 次。约 97% 的同步是纯噪声。

## 决策

1. **新建 `packages/nx_kv_lab`（Flutter 包）**，把「连接 + 界面」一起发：
   - `NxKvServe`：包着生成的 `nx_kv_client`，一次调用一次请求；
   - `NxKvLabPage`：整块面板，宿主 `push` 一行即可；
   - `NxKvHost`：唯一的依赖面（transport + 称呼，主题/编辑器/附件渲染可选）。
2. **宿主侧只保留一个适配器**（fr 约 25 行）：把 `MnWsEndpoint` 包成 `transport`。
   契约、面板、动作入口的变化全部随包升级。
3. **版本与 nx-kv 解耦**（发布时执行）：
   `兼容纪元.契约修订.构建`，例如 `1.42.0`。fr 写 `^1.0.0`，
   日常契约演进（新增 action / 可选字段）只涨 minor，fr 不改依赖；
   破坏性变更才进 `2.0.0`，由人拍板。
4. **只在契约变化时发版**：`gen:dart --check` 已能判定一致；
   发布流水线先 diff `contract/contract.json`，没变就跳过。

## 为什么不直接把包发成 git 依赖

git 依赖在 lock 里仍然落到 sha，等于把今天的噪声原样搬过去。
要么版本化发布（pub 源），要么运行期契约驱动（丢编译期类型）—— 二者不可兼得。
本决策选前者，因为 fr 的界面要的是强类型。

## 包内为什么自带一套面板，而不是搬 fr 的 Lab

fr 的 Lab（`lib/lab/demos/mnws/nxkv/**`，约 5.4k 行）深度依赖 fr 的
`design_tokens`、riverpod、`MnWsAppClient`、`MdComposerPage`、`NoteRootScope`。
搬进包需要先抽三个接口（transport / tokens / markdown 编辑器与渲染），
这是一次独立的迁移，不该和「先让出口成立」混在一步。

当前包内面板是**契约驱动**的：队列树、任务正文、新建/完成/反馈/编辑、契约面板
都直接吃生成客户端，新增 action 不需要改包。等 fr 的 Lab 迁移过来时，
`NxKvLabPage` 可以被替换成 `NxKvFrPage`，`NxKvHost` 的接口不变。

## 后果

- fr 的依赖从 `nx_kv_client`（git+sha）换成 `nx_kv_lab`（hosted + `^1.0.0`）；
  lock 仍会在 `pub upgrade` 时变，但不再需要人开分支、合 PR。
- nx-kv CI 多一个 Dart job（`dart-lab.yml`，只在包/契约变更时触发）。
- 发布需要先发 `nx_kv_client` 再发 `nx_kv_lab`（后者不能带 path 依赖）。

## 未决

- 兼容纪元的判定：CI 出建议值，人只确认 major。
- 是否把 fr 的 Lab 全量迁进包（决定 `NxKvLabPage` 的最终形态）。

## 追记（发布通道已定：pub.dev + OIDC）

- **通道**：pub.dev，GitHub Actions OIDC 可信发布（无长期 token，版本号不可变天然防重发）。
  约束：只能由 **tag push** 触发，且首次发布必须人工 —— 流程见 `docs/ops/dart-publish.md`。
- **版本口径改了**：原计划 `<兼容纪元>.<契约修订>.<构建>`，其中"构建"要靠 CI 运行号，
  而运行号在打标签时还不存在（标签里必须已经带着版本）。改成
  `<兼容纪元>.<发布计数>.0`，发布计数 = 触及契约/Dart 包的**提交数**：
  HEAD 的纯函数，可离线复算、单调递增，不需要状态文件，也不需要 CI 回写仓库。
- **打包在仓库外**：pub 用 git 判定包内容，仓库内被 `.gitignore` 忽略的目录会让它认为
  pubspec 被隐藏。脚本改到系统临时目录里改版本、去 `publish_to`、把 path 依赖换成 hosted。
- **fr 侧已删除** `.github/workflows/sync-nxkv-contract.yml` 与 `scripts/nxkv-contract.mjs`：
  开分支改 lock 这条链路整条撤掉。fr 的 `pubspec.yaml` 已换成 `nx_kv_client: ^1.76.0`。

## 追记二（口径再调：计数放 patch，世代冻结）

- **1.76.0 / 1.76.0 已上 pub.dev**（客户端与面板包同版本，面板包依赖 `^1.76.0`）。
- **版本口径第二次调整**：原 `<纪元>.<发布计数>.0` 会让中位（minor）天天涨，读起来像一次次功能批次，
  而实际多数发布只是契约加字段。改成 `<纪元>.<世代>.<发布序号>`：世代恒 76（`MINOR`），
  序号 = 发布路径提交数 − 基线 `COUNT_BASE`（76 = 1.76.0 发布时的计数）。
  于是 1.76.0 之后是 1.76.1、1.76.2……，仍然是 HEAD 的纯函数，`verify-tag` 照旧可对账。
- **代价**：`COUNT_BASE` 是个手工常量，只有在「从更短的历史上计算」时才会出错 ——
  脚本对这种情形直接报错（拒绝发出倒退的版本），CI 的 `fetch-depth: 0` 是必要前提。
- **每个版本都占存储**：pub 的版本号不可变，retract 只从解析里摘掉、不删字节。本项目单版本
  约 10 KB（客户端）/ 20 KB（面板包），百次发布也只有数 MB，不构成约束；真正的成本是
  版本列表变长与「发错也只能往前补」。


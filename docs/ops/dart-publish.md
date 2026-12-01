# Dart 包发布（pub.dev / OIDC）

面向前提：`contract/dart`（`nx_kv_client`，零依赖）与 `packages/nx_kv_lab`（`nx_kv_lab`，Flutter）
两个包，契约与面板的变化**只通过包版本**到达消费端（fr）。消费端写一条 `^1.76.0`，此后不再开分支、
不再改 lock。

## 一句话流程

```bash
node scripts/dart-release.mjs tag --push   # 打并推 dart-v<版本>
# ↓ CI（.github/workflows/dart-publish.yml）
# 门禁 → 发 nx_kv_client → 等 pub.dev 收录 → 发 nx_kv_lab
```

配了 `NXKV_RELEASE_TOKEN`（PAT）时，上面这一步由 `dart-auto-tag.yml` 在 main 上自动完成 ——
合进 main 就等于发布，全程不产生分支。

## 版本口径：`<纪元>.<世代>.<发布序号>`（例 `1.76.1`）

| 段 | 取值 | 谁改 |
|---|---|---|
| 纪元 | 契约不兼容（删字段 / 改类型 / 改必填）才 +1 | 人工改 `scripts/dart-release.mjs` 的 `EPOCH` |
| 世代 | **恒 76，日常不动** | 与纪元一起人工改 `MINOR`（只在做不兼容变更时） |
| 发布序号 | 发布路径提交数 − 基线 `COUNT_BASE`（当前 76） | 自动（HEAD 的纯函数） |

**为什么日常只推第三位**：中位一动，「1.77」会被读成一次功能批次，而实际绝大多数发布只是契约
新增字段。把计数放在 patch 位，语义与实现一致（都是向后兼容的增量），消费端的 `^1.76.0`
也能一直自动覆盖 `>=1.76.0 <2.0.0`。

为什么不用 nx-kv 自己的版本号：内容是随契约走的，版本却由前端改动推动，同一个号会对应两份内容，
而 pub 的版本号不可变 —— 撞号是必然。发布序号是 git 历史的纯函数：单调递增、可离线复算、
不需要状态文件，也不需要 CI 回写仓库。

`COUNT_BASE` 是 1.76.0 发布那一刻的提交数（76），所以其后第一次发布算出的就是 `1.76.1`。
浅克隆或跑在更短的分支上会让计数小于基线，脚本会直接报错而不是发出倒退的版本。

消费端写 `^1.76.0`（Dart 的 caret = `>=1.76.0 <2.0.0`），1.76.x 的日常演进全部自动吃掉。

## 一次性开通（每个包各做一次）

OIDC 有一处硬约束：**自动化发布只适用于已存在的包**，首次发布必须人工。顺序不能颠倒 ——
`nx_kv_lab` 依赖 `nx_kv_client ^<同版本>`，客户端没上 pub.dev 之前面板包解析不了。

```bash
# 1) 首次发布客户端（人工，会要求登录 pub.dev 的 token）
node scripts/dart-release.mjs stage nx_kv_client   # 打印打包目录
cd <打印出的目录> && dart pub publish --force

# 2) 在 pub.dev 打开该包 → Admin → Automated publishing →
#    Enable publishing from GitHub Actions
#      Repository:      On-DevPlan/nx-kv
#      Tag pattern:     dart-v{{version}}
#      Workflow 文件:   dart-publish.yml（pub.dev 会读取工作流路径做校验）
#    环境（environment）留空，除非自己配了受保护环境。

# 3) 首次发布面板包（同上，步骤 1 换成 nx_kv_lab，注意先算版本）
node scripts/dart-release.mjs stage nx_kv_lab
cd <打印出的目录> && flutter pub publish --force
```

两个包都要各自做一次「首次人工发布 + 开可信发布」。

## 发布前自检

```bash
node scripts/dart-release.mjs            # 版本 + 是否该发（与上个标签比 diff）
node scripts/dart-release.mjs stage nx_kv_client
cd <目录> && dart pub publish --dry-run  # 0 warnings 才算干净
```

`nx_kv_lab` 的 `--dry-run` 需要 `nx_kv_client ^<同版本>` 已在 pub.dev；本地验证打包是否可编译
的替代做法是临时加 `dependency_overrides` 指回 `contract/dart`，验完删掉。

## 标签由谁推（决定「一次推送就发版」能不能成立）

版本不写在任何文件里，是 HEAD 的纯函数，所以**没有「改版本号」这一步**。剩下的只是「谁来推标签」。

`GITHUB_TOKEN` 推的标签**不会**触发其它工作流（GitHub 防递归）——自动打标签再指望标签触发发布，
那条链路天生断。两条路：

- **自动（推荐，一次配置）**：建一个 fine-grained PAT，只给 `On-DevPlan/nx-kv` 的
  `Contents: Read and write`（有效期可设一年）→ 仓库 Settings → Secrets and variables →
  Actions → New repository secret → 名字 `NXKV_RELEASE_TOKEN`。之后 main 上只要动了契约/Dart 包，
  `.github/workflows/dart-auto-tag.yml` 就自动算版本、判重、打标签、推标签 → 发布。
  **不需要人再碰版本号或点发布。** 没配这个 secret 时该 workflow 只打一行 notice 就退出，不会红。
- **手动（兜底）**：本地 `pnpm dart:tag`（= `node scripts/dart-release.mjs tag --push`），
  10 秒，适合想看一眼再发的时候。

自动化链路每天最多产生 1 个版本、约 2 分钟 CI；判重用的是 pub.dev 的公开 API
（`published nx_kv_client`），所以重跑、重复推送都不会撞号。

### 「派发在 main」这件事的边界

发布链路从不读分支：`checkout` 拿到的是**标签指向的那个提交**，也就是 main 上的某个 commit。
全程只有两类 ref：`refs/heads/main`（不动）与 `refs/tags/dart-v*`（新增，不是分支，
`git branch` 列表不会变）。

做不到的是「只监听 main push、不带标签就发」：pub.dev 可信发布强制要求 tag 触发。
真要零标签，只能退回长期凭据（pub.dev 的 `PUB_TOKEN` 存 secret，main push 直接发），
代价是账号级 token 泄露即可发任意版本、且失去「版本 = 某个 tag」的审计线索。本仓库不走这条。

## 消费端（fr）怎么拿新版本

fr 的 `pubspec.yaml` 只声明 `nx_kv_client: ^1.76.0`，**不钉具体版本**；CI 的
`build-apk` / `deploy-web` 在 `flutter pub get` 之后多跑一句 `flutter pub upgrade nx_kv_client`，
于是 pub.dev 一有新 patch，下一次构建自动生效 —— fr 侧零改动、零分支、零 PR。
（定案 2026-12-01，见 fr 仓库 `pubspec.yaml` 该依赖上方的注释。）

三个必须记住的事实：

- `pub get` 本身**不会**前进：只要 `pubspec.lock` 里记录了该包，get 就照 lock 复现。
  「取最新」只能由 `pub upgrade nx_kv_client` 触发，它只动这一个包，其余仍按 lock 钉住。
- lock 里那条因此只是本地/IDE 的初始快照。fr 的 `pubspec_overrides.yaml`（不入库）
  会在本地把它改回 `source: path`，提交前务必确认那条是 hosted + 版本号 + sha256。
- caret 覆盖 `>=1.76.0 <2.0.0`：patch 怎么涨都不用改 fr；只有 `EPOCH`/`MINOR` 抬升
  （契约不兼容）才需要人工改一次 fr 的约束 —— 那是版本号里唯一承载人类语义的位置。

## 幂等与重跑

- 版本已存在于 pub.dev → 该包的发布步骤自动跳过（`published` 判定），重跑同一标签安全。
- 客户端刚发完到可被解析有传播延迟 → 面板包发布前会轮询 `/api/packages/nx_kv_client`（≤180s）。

### CI 的「发布 nx_kv_lab」卡满 `timeout-minutes` → 本地补发

现象：门禁与 `nx_kv_client` 都绿，`发布 nx_kv_lab` 一步跑满 20 分钟被判 cancelled，pub.dev 上
只有客户端的新版本。这一段是 `dart pub publish` 在等版本求解/令牌刷新，重试没用，直接本地补发：

```bash
node scripts/dart-release.mjs published nx_kv_lab   # 先确认这个版本还没上（幂等，已上就别发）
node scripts/dart-release.mjs stage nx_kv_lab        # 打包目录（仓库外）
cd <打印出的目录>

# 凭据过期的表现：走到 "Uploading..." 才报
#   Proxy failed to establish tunnel (502 Bad Gateway), uri=//accounts.google.com:443
# 只有 accounts.google.com 需要代理，pub.dev 直连；代理端口要挑**真能通**的那个
# （本机 62650 就是坏的，7890 可用）。

# ① 代理能通时（最常见）：大小写两份变量都要给 —— Dart 的
#    findProxyFromEnvironment 先读小写，只改大写等于没改。
env -u ALL_PROXY -u all_proxy \
  http_proxy=http://127.0.0.1:7890 https_proxy=http://127.0.0.1:7890 \
  HTTP_PROXY=http://127.0.0.1:7890 HTTPS_PROXY=http://127.0.0.1:7890 \
  NO_PROXY=127.0.0.1,localhost flutter pub publish --force

# ② 代理全挂了：直连试一次（pub.dev 本身不需要代理，只有换 token 那步要）
env -u HTTPS_PROXY -u HTTP_PROXY -u ALL_PROXY flutter pub publish --force
```

成功的标志是 `Successfully uploaded ... it may take up-to 10 minutes before the new version is
available`。发完用 `published nx_kv_lab` 复核，再让消费端（fr）重跑 CI —— 它的 `pubspec.lock`
里那条路径依赖会被 `pub upgrade` 换成本次版本。

> 版本号是 `HEAD` 的纯函数：补发不消耗新号，`stage` 出来的 pubspec 已经是那个号。

## 已知坑

- **打包目录必须在仓库之外**：pub 用 git 判定「哪些文件属于包」，被 `.gitignore` 忽略的目录会让它
  报「The pubspec is hidden」，LICENSE/README 也一起"消失"。脚本落在系统临时目录。
- **pubspec 的 description 里带冒号必须加引号**：`description: a: b` 会被 YAML 解析成嵌套映射，
  报错却指向冒号，看着像缩进问题。
- **发布路径不能设 `PUB_HOSTED_URL` 镜像**：镜像只代理读取，发布必须打 pub.dev。
- description 用 ASCII 英文短句（60–180 字符）：git 源依赖那条路径上 pub 会按系统码页解码，
  中文在 Windows 上有踩过的记录。

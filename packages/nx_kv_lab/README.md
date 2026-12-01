# nx_kv_lab

nx-kv 的**面板包**：把「连接（serve）+ 界面（ui）」一起发出去，宿主代码只写一次适配器，
之后契约增删、面板改版、新动作入口都随包升级。

```
宿主（fr / 任意 Flutter 应用）
  └─ 实现 NxKvHost：transport + 称呼（+ 可选：主题、选图、markdown 编辑器/渲染、附件打开）
       └─ NxKvLabPage(host: ...)   ← 包的 UI 出口，宿主路由里 push 这一句
            └─ NxKvServe          ← 包的 serve 出口，包着生成的 nx_kv_client
```

## 宿主只需要的两件事

```dart
// 注意是 extends：NxKvHost 是 base 类，可选钩子的默认实现只有继承才拿得到
// （implements 只承诺形状，会把五个可选钩子全变成必须重写的抽象成员）。
final class FrNxKvHost extends NxKvHost {
  FrNxKvHost(this.endpoint, this.target);

  final MnWsEndpoint endpoint;   // fr 自己的链路（应用前缀、设备令牌、桥）
  final MnWsAppTarget target;

  @override
  String get label => target.name;

  @override
  NxKvTransport get transport => (method, path, query, body) async {
        final res = await endpoint.request(
          method: method,
          path: path,
          app: 'nx-kv',
          pc: target.bridgeId,
          headers: const {'Content-Type': 'application/json'},
          body: body == null ? null : jsonEncode(body),
        );
        return res.json; // 必须是完整信封 {ok,data} / {ok,error}
      };
}
```

挂载：

```dart
MaterialPageRoute(builder: (_) => NxKvLabPage(host: FrNxKvHost(endpoint, target)));
```

**这一段是宿主唯一需要维护的代码**（约 25 行）。之后：

| 变化 | 宿主要做什么 |
| --- | --- |
| nx-kv 加 action / 改字段 | 无。升级包即可，新动作出现在契约面板，旧调用由生成客户端保证 |
| 面板交互 / 视觉调整 | 无。随包升级 |
| 主题想换成宿主的 design tokens | 实现 `NxKvHost.tokens`（一次性） |
| 想用宿主自己的 markdown 编辑器 / 渲染器 | 实现 `editMarkdown` / `buildMarkdown`（一次性） |
| 想在正文里插图 | 实现 `pickImage(context)`，只返回字节；上传与 embed 语法由包走 `file.upload` |
| 正文里的图要能看见（`![名](fileId)`、附件缩略图、全屏看图） | 实现 `readAttachment(id)`，按附件 id 回字节即可；画图、三态提示、缩放全在包内 |
| 契约不匹配 | 面板自己显示警告条（`NxKvServe.drift`），宿主不需要处理 |

## 可接入的出口

- `NxKvServe`：`topics / boards / boardTasks / tasks / show / claimNext / done / feedback /
  edit / add / upload / contract / bootstrap`，一步一次请求，不缓存会话。
- `NxKvLabPage`：自适应版式（≥860 常驻侧栏，否则抽屉）。侧栏是**组树**（项目组 → 项目 →
  队列，带搜索与徽标），组页列**组自己的**任务并可挑成员项目当落点新建；任务正文、完成、
  反馈、编辑、插图、契约面板全部内置；抬头「队列总览」是一屏看全的队列卡片页。
- `buildSideList`：侧栏行模型（纯函数）。组任务的计数口径、项目侧的剔除算法、搜索、
  显示序都在这里，宿主不需要重算。
- `NxKvMarkdown`：默认轻量渲染器（含 `![名](fileId)` 图片块与长按段落评价）；宿主可用
  `buildMarkdown` 整体替换。给了 `onQuote` 时正文变成不可选文本（`SelectableText` 会吃掉
  长按，段落评价就变成选区），复制走长按菜单里的「复制原文」。
- `controller.attachmentBytes(id)`：附件字节的会话内缓存（同一 id 只问宿主一次）。
- `NxKvInlineImage` / `NxKvImageViewer`：内联图与全屏图，宿主可以直接复用。
- `NxKvPress` / `NxKvMotion`：按压回弹与曲线常量（`glide` 收尾软、`snap` 会过冲）。
- `NxKvController.humanize`：把服务端/传输异常转成一句人话。

## 发布（推标签即发，pub.dev / OIDC）

`pubspec.yaml` 里的 `nx_kv_client` 是 path 依赖，只为仓库内联调；发布时由脚本在**仓库外的临时副本**里
把它换成同版本的 hosted 约束，本仓文件不动。

```bash
node scripts/dart-release.mjs tag --push   # 推 dart-v<版本>
```

CI 依次发 `nx_kv_client` → 等 pub.dev 收录 → 发 `nx_kv_lab`。版本口径
`<纪元>.<世代>.<发布序号>`（世代恒 76，序号 = 发布路径提交数 − 基线），fr 只写 `^1.76.0`，
日常契约演进不会让 fr 改依赖、也不用开分支。完整流程与一次性开通步骤见
`docs/ops/dart-publish.md`。

## 本地联调

fr 里加一个不进库的 `pubspec_overrides.yaml` 指向本目录即可：

```yaml
dependency_overrides:
  nx_kv_lab:
    path: ../nx-kv/packages/nx_kv_lab
```

`flutter pub get` 之后 `NxKvLabPage` 立刻可用，不用等发布。

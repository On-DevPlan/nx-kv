# M6：编辑态引擎换 @milkdown/crepe（外层只做 PM 套壳）

日期：2026-12-06　决策：用户拍板「crepe 整包」+「放弃字节保真、做一次性规范化迁移」

## 目标

编辑态（写）整体换成 milkdown 官方预置包 `@milkdown/crepe@7.23.1`：代码块
（CodeMirror 6 + 语言下拉）、slash 菜单、块拖拽手柄、链接 tooltip、latex、
表格编辑、占位符全部自带——所有 type 的编辑体验与 milkdown 完全一致。
nx-kv 外层只保留：存取回路、附件插入、评论锚、汉化与主题对齐。

## 关键事实（2026-12-06 核实）

- **序列化语义**：milkdown serializer = `mdast-util-to-markdown`（规范形）。
  7.23.1 每次保存全篇规范化（`*`→`-`、setext→ATX、缩进归一）。
- **上游已在修**：PR #2557/#2558（preserveSource：未编辑块保留原文、仅编辑块
  重写）已合并进 main（2026-12-01），**未随 7.23.1 发布**（npm dist 里无此
  选项，已验证）。下一个版本发布后一行打开。
- **迁移决策推迟**：E1-E3 集成工作与该选项无关。E3 完成时若 preserveSource
  已发布 → 打开开关，**零全库迁移**（仅编辑过的块按需规范化）；若未发布 →
  跑一次性全库规范化迁移 + 评论锚重算。host 代码预留 `preserveSource: true`
  参数位。

## 设计

```
components/md/pm/crepe-editor.tsx   # crepe 宿主：new Crepe({root, defaultValue,
                                    #   features, featureConfigs}) + create()
                                    #   + onMarkdownUpdate(~200ms debounce) → 保存回路
components/md/pm/crepe-ext/         # nx-kv 专有语法插件（E2）
└── highlight.ts   # ==高亮== mark（E2 交付；wiki/callout/nxkv链接/math 经核
                    #   实为字面文本/链接 mark 直通/crepe latex，无需插件）
```

- **feature 开关**：先关 top-bar / ai（面板有自己的工具栏位），其余默认开；
  实测后再调。
- **主题**：`@milkdown/crepe/theme/frame.css` + `frame-dark.css`（exports 已
  确认），CSS 变量覆写对齐面板 token（styles-v2）。
- **汉化**：crepe 无 i18n，占位符等走 featureConfigs 逐项配中文；菜单文案
  E3 盘点。
- **PM 统一副本**：nx-kv 现有直依 `prosemirror-*` 的胶水（块 ID 挂载、
  sel-emit、find-bar）改从 `@milkdown/prose` import——两套 PM 实例互不相认。

## 阶段

- **E1 spike**：隔离 home + crepe 挂任务正文，最小存取回路（load → 编辑 →
  serialize → PATCH），验证 roundtrip 幂等与 200ms debounce 保存。
- **E2 专有语法插件**：上列 5 件，parser/serializer 三件套先行，编辑体验
  （NodeView/菜单）后补。
- **E3 外挂件重接**：保存回路接 doc PATCH / 任务更新；附件插入；title-area、
  大纲 rail、选区菜单（部分被 crepe toolbar/slash 替代）；块 ID/评论锚挂载
  （改 @milkdown/prose）。
- **E4 迁移决策点**：preserveSource 发布 → 开关 + 锚点行为核对；未发布 →
  一次性规范化迁移（先对隔离库演练，评锚点漂移面）+ CLI 口径核对
  （kv-submit 交付文本、prompt 模板示例）。
- **E5 旧栈下线**：`modules/md/pm/`（schema/blocks/inline/input-rules/list）、
  M3 原子块 NodeView（code/math/image/divider-view）、raw-block-view +
  raw-view-registry、md-pm 系列 unit 重写/删除。

## 风险

| 风险 | 处置 |
|---|---|
| preserveSource 发布时间未知 | host 预留参数位；E4 双轨（开关 or 全库迁移） |
| crepe 块边界映射「where possible」：块结构重组时未编辑块也可能重写 | E4 演练统计实际重写面 |
| CodeMirror + crepe 包体（面板本机应用，可接受） | vite build 体积对比记录 |
| crepe 文案英文 | featureConfigs 汉化 + CSS 覆写盘点 |
| 外部镜像文档（path 绑定）写回盘路径 | E3 核对 docs 域写回口径 |
| 块 ID 内容寻址：编辑过的块 ID 变 → 评论锚漂移 | 锚重算 + quote 文本兜底展示（现有路径） |

## 状态

- [x] 决策 + 上游核实（本文件）
- [x] 依赖安装（@milkdown/crepe + @milkdown/kit 7.23.1，exact）
- [ ] E0 规范化影响面速查（remark roundtrip 对样例库的差异统计）
- [x] E1 spike：crepe 挂载 + 最小存取回路 + 探针（temp/probe-m6.mjs 6/6：挂载/键入
      onBody → Ctrl+S PATCH 落库/二次编辑幂等/零 pageerror；序列化口径实测：`*`
      列表保留、`1)`→`1.`、全篇规范化随首次保存发生）。接线：crepe-editor.tsx +
      pm-editor-host.tsx 开关位（`?ed=crepe` hash 参数，task.tsx 507 行不加行）；
      bundle：crepe+CodeMirror 落主 chunk 1.1M，E3 记懒加载项
- [x] E2 专有语法插件（scope 收敛为 1 个：==高亮==）——核实后发现 wiki/callout
      在旧编辑器也是字面文本、math 走 crepe latex，均无需插件，口径=编辑器现状平移：
      crepe-ext/highlight.ts（$remark 文本变换合成 mdast highlight 节点 + toMarkdown
      handler + markSchema(toDOM <mark>) + input rule /==([^=
]+)==$/）。
      探针 12/12（temp/probe-m6-e2.mjs）。两个序列化行为记录：
      ① 潜在链接开头的 `[` 规范形转义 `\[`（CommonMark 语义无损，阅读态反转义后
      双链/callout 照常识别）；② 单行 `$$x$$` 按 remark-math 口径归行内数学，
      块级公式要用围栏式（`$$` 独行）才能逐字节稳定回环
- [ ] E3 外挂件重接
- [ ] E4 迁移决策点执行
- [ ] E5 旧栈下线

## E3 桥接进度（2026-12-06）

已接（探针实证：dev 28/28、prod 12/12）：
- [x] 外部正文同步：body prop 变化 → parserCtx 解析后整篇替换。addFiles 等外部写者直接改 body，
      不同步的话附件片段在编辑器里看不见，用户再打字会被 crepe 下一次 emit 覆盖（丢数据）
- [x] 文件粘贴/拖拽 → onFiles：必须挂 editorViewOptionsCtx（视图直接 props 先于插件 props，
      否则 crepe 自带 image-block 抢走，把文件变成 blob: URL 插进正文）
- [x] Mod-s → onSave：编辑器吃掉并 preventDefault，不与全局 save-shortcut 重复触发
- [x] editorApi：focus / format / copySelection / deleteSelection 对着 editorViewCtx 实现
- [x] 文档页独立标题：separateTitle → crepe 之上渲染 TitleArea（任务页标题在正文首行、composer 无标题）
- [x] 选区菜单 onTextSel：关掉 Crepe.Feature.Toolbar，复用 nx-kv SelMenu（用户 2026-12-06 拍板）——
      发射复用旧栈 createSelEmitter（rAF 合批），坐标/markdown 口径照旧 selectionInfo

- [x] 评论锚 anchorMarks / onAnchorClick / flashBlock（crepe-ext/anchor.ts）：crepe 节点没有持久
      block id，每次 marks/savedIndex 变化或 doc 变更时用 reconcileBlocks 现算「顶层节点 → blockId」
      （ID 跟内容走，hash-LCS 天然吸收 crepe 文档比服务端块索引多标题行的错位）；块源文本口径 =
      单顶层节点包成 doc 序列化（与服务端算索引同一份 markdown）；渲染文本与源文本等长时按块内
      偏移精确标一段（posAtChar），否则退整块装饰；装饰 class / data-cid 沿用旧栈（is-anchored /
      is-anchored-block / is-anchor-hit），点击不吞事件（光标仍能落进被标段落）。探针还踩出一条
      面板导航坑：POST 评论后 page.goto 同 URL 换 cb 是同文档导航不重挂，useAnchorMarks 不重拉链，
      装饰永远不来——真重载要 page.reload()（见 e2e-driver-pitfalls 记忆）

- [x] Mod-f 查找条：crepe-ext/find.ts（插件）+ use-find.ts（React 状态）+ EditorFindBar 复用；
      口径照旧栈（Enter 跳转后焦点回编辑器，关条点 × 或输入框聚焦时 Esc）
- [x] @ 附件面板：crepe-ext/attach-trigger.ts（触发口径照旧栈 inspectTrigger，`/` 分支留给 crepe 自带
      slash 菜单）+ 复用 useAttachPicker/AttachPicker；插入按解析形态分路（行内引用替换 @query、
      图片块插在当前块后）。注：任务页粘贴后会残留一条本地附件条目（无 kind，选中不产生引用），
      旧栈同行为，非本桥问题
- [x] nxkv:// 内链 href 还原：milkdown link mark 的 toDOM 只放行 http(s)/mailto/tel/ftp，nxkv:// 会被
      清成 href=""——实测发现这是真数据丢失（编辑器内复制→粘贴变成 [文]()）。patch mark spec.toDOM
      一次修好渲染与剪贴板两条路（crepe-ext/link-href.ts，只还原 nxkv://task|ref，javascript: 等照旧清洗）。
      点击分派本来就不存在（旧栈编辑态/阅读态都没有），非回归
- [x] crepe 懒加载：pm-editor-host 用 React.lazy + Suspense，crepe（+CodeMirror）独立 chunk
      （836 kB / gzip 267 kB），主包不再带 milkdown

翻转前置全部就绪。

## 翻转完成（2026-12-06）

- pm-editor-host：编辑态默认 crepe（React.lazy + Suspense），`?ed=pm` 逃生回旧栈。
  三个调用面（任务页 / 文档页 / composer）同宿主，翻转即全部生效。
- 探针：dev 30/30（含 ？ed=pm 逃生断言 + 默认路径全流程）、prod e2 12/12。
- 旧栈（PmEditor 及 md/pm 模块、约 10 个测试）暂留作逃生口，E5 下线前建议先日常用一段时间。

## E4 迁移决策（待执行）

- preserveSource 未进 7.23.1（上游已合并，等发版）：E4 决策点 = 若后续版本带该选项则配开关，
  否则做一次性规范化迁移（存量正文过一遍 crepe 序列化）+ CLI 口径核对。迁移动真实数据，执行前需确认。

翻转（E5）：宿主一行（默认 crepe、?ed=pm 逃生）→ 删旧栈约 10.6k 行 + 约 10 个 md-pm 测试。

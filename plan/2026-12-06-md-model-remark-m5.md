# M5：阅读态 model/ 内核换 remark（完全抄 milkdown）

日期：2026-12-06　路线：用户选定「引入 remark 内核」（milkdown 同款选型）

## 目标

阅读态 markdown 渲染（components/md/model/ + modules/md/md-render.ts）的解析内核从
手写规则管线换成 remark，文件结构镜像 `.claude/repo/milkdown` 的
`preset-commonmark/src/{node,mark}`。nx-kv 特有语法收敛为薄扩展层。

## 为什么能抄 / 为什么抄这里

- milkdown 自己不写解析规则：`@milkdown/transformer` 依赖 `remark@15 + unified@11`，
  语法层只是逐节点的 parser/serializer（node/ 13 块 + mark/ 4 行内，GFM 在 preset-gfm）。
- nx-kv 阅读态过去手写 919 行规则；换 remark 后解析语义 = CommonMark 标准 + GFM，
  上游维护，减少自研。

## 设计

```
components/md/model/            （重组后）
├── parse.ts        # unified().use(remarkParse).use(remarkGfm).use(remarkMath) —— 镜像 transformer 内核选型
├── render.ts       # mdast walk → HTML；node/mark 分派表 —— 镜像 transformer 桥
├── ext.ts          # nx-kv 行内扩展：双链/nxkv链接/附件fileId/==高亮==/裸URL/脚注占位还原
├── node/           # 镜像 preset-commonmark/src/node/*：paragraph heading blockquote
│                   #   code-block hr html image list(+task box，preset-gfm 口径) table
├── mark/           # 镜像 preset-commonmark/src/mark/*：emphasis(+strong/del) inline-code link break
└── ext/
    ├── footnote.ts # 脚注预处理 pass（remark 无脚注；现逻辑迁移）
    └── latex.ts    # 零依赖 LaTeX 渲染器（自 math/latex.ts 迁入，math-block-view 同步改 import）
```

- **解析前 pass**：footnote 定义行抽取 + `[^x]` 占位（现 footnote/index.ts 逻辑原样迁移）；
  link-ref 不再需要手写规则——remark 原生 definition/linkReference（预处理改写成内联形态
  的老逻辑删除，走 AST 渲染）。转义规则整个删除——remark 原生处理 `\x`。
- **软换行**：text 值内的 `\n` → `<br>`（保持块模型观感，现有口径）。
- **raw html 节点**：一律转义字面显示（与现状一致，安全口径不放宽）。
- **callout** `[!TYPE]`：blockquote 渲染器内检测首段。
- **math**：remark-math 产 math/inlineMath 节点 → renderLatex（现有零依赖渲染器保留）。
- **高亮/双链/nxkv/附件/裸URL**：ext.ts 在文本节点渲染时套用（walker 控制遍历，
  code/link 内部天然跳过，不再需要 mapOutsideTags 标签扫描）。

## 不动的部分

- **编辑侧字节保真层**（pm/ schema、blocks/、inline.ts）——remark 是规范化解析，
  吃掉 fence info string、列表标记、`>` 后空格等原文，碰不了红线。
- `extractMdHeadings` / `headingAnchorId`（独立小函数，签名不变）。
- 消费者签名 `renderMarkdownHtml(src, attachments, knownNames)` 不变：
  raw-block-view（PM 兜底块）、task.tsx（回填摘要）、task-history-view、doc 页。
- 附件 chip 兜底（#118/#183）、空文档兜底、脚注文末列表——md-render.ts 层保留。

## 行为变化（CommonMark 合规带来的、预期的）

1. setext 标题（`标题\n===`）现在是 h1/h2，过去渲染成段落；
2. 无空行时 `段落\n---` 是 setext h2（过去是 hr）；
3. `_斜体_` 单独出现生效（词内 `snake_case` 仍安全——CommonMark 词内下划线不触发）；
4. 引用块支持 lazy continuation 与缩进 `>`；
5. 列表嵌套缩进按 CommonMark 口径（内容缩进 ≥ 标记宽）。

渲染测试钉子按新口径改写；预期受影响：md-syntax-core、md-autolink、
md-render-callout、md-bare-list-item-line、wikilink。

## 依赖

`unified@11`、`remark-parse@11`、`remark-gfm@4`、`remark-math@6`、`@types/mdast`
（与 milkdown transformer/crepe 同版本系）。面板包体增加 micromark 全家桶
（本机应用，可接受；零依赖取向就此放弃——用户已拍板）。

## 验收

1. 全量门禁绿（unit 按 CommonMark 口径修正后 0 fail）；
2. 面板实测三处：文档库页、任务回填摘要、编辑器兜底块（表格/脚注）——
   NX_KV_HOME 隔离 + Playwright；
3. 旧手写规则文件全部删除（registry/inline-scan/各 syntax 目录），
   `wc -l` 对比自研代码量下降。

## 状态

- [x] 依赖安装
- [x] parse.ts / render.ts / node/ / mark/ / ext/
- [x] md-render.ts 接线
- [x] 旧文件删除（registry / inline-scan / 16 个 syntax 目录全删；model/ 1205 → 674 行，-44%）
- [x] 测试修正（unit 1428/0；callout 7、autolink 9、syntax-core 35、blocks 21 全走 remark 内核）
- [x] 门禁：typecheck ✓、eslint（本会话范围）✓、build ✓、smoke 91/91 ✓、vite build ✓

## 面板实测结论（2026-12-06，NX_KV_HOME 隔离 + Playwright，temp/probe-m5.mjs 14/14）

阅读态内核在面板只有两条真实出线，探针按此分两部分断言：

1. **编辑器兜底块（rawBlock → renderMarkdownHtml，多行）**：任务正文里 PM 没有
   的构造（表格、脚注定义）经 PM splitter 落兜底块，remark 渲染 `table.md-table`
   表头 + `:--:` 对齐 + `.md-fn-list` 文末列表，全 PASS。
2. **任务回填摘要（.mdw-review-sum，单行）**：`roundSummary` 存储前被
   `normalizeSummary`（store-io.ts）折叠为单行——这是产品语义（现状一行话），
   不是缺陷；摘要面只验行内构造：行内公式、==高亮==、粗/斜/删/行内码、尖括号
   外链、裸地址（中文句号留链接外）、双链、nxkv 内链，全 PASS，零 pageerror。

callout 与块级公式在编辑器里是 M3 的 PM 真节点（不进 remark），文档库页可写
文档同样走 PM 编辑器——这两个构造的 remark 路径由 unit（md-render-callout、
md-syntax-core 的 math 组）覆盖，面板无独立出线。

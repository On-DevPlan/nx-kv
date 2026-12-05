# round 段任务树 = 整棵谱系树（root 变量从坐标升级为树）

- date: 2026-12-04
- 范围：交付提示词 `round` 段的任务树板块（`chainBrief()` → `seed.rounds.root` / `rootText` → 内置模板）
- 前序：`2026-12-04-round-full-chain-text.md`（原文整链内联）、`2026-12-03-round-single-segment.md`（单段 + kind 分支）

## 1. 问题

任务树板块原先是模板手写的线性链 `root → parent → 本轮`，只表达一条祖先路径。
但任务数据本身就是树（#245「链是树不是链」）：一个 root 下会有 feedback 下一轮、
comment 并行旁支、fork 分支等多条后代。把树压成链，agent 看不到「还有哪些并行的活、
本轮在树上的哪个位置」。用户口径：**root 变量应是一棵树，能显示整个 root 树，不要当前的链**。

## 2. 决定

- `chainBrief()` 的 `root` 从扁平坐标 `{id, round, title}` 升级为 `ChainTreeNode`：
  以最初需求为根、向下递归 `childLinks` 展开**全部**后代（含旁支）的整棵树，
  节点带 `{id, round, title, kind, current, children}`，`current` 标本轮。
- 不能复用 `taskChain().tree`：后者只沿「本轮 ← 祖先」单路径向上包，丢掉兄弟旁支；
  交付需要整棵树。改从 root 向下展开，`childLinks` 按 id 建索引，递归时每个节点只查一次子边，
  `seen` 防环（脏数据可造 A→B→A）。
- 新增 `rootText`：由 `renderLineageTree()` 把树渲染成缩进文本（├─/└─ 表层级、`（类型）`标签、
  ● 标本轮）。**模板引擎只支持 #if/#each、无递归能力**，故树的文本化在数据层完成，
  模板只输出 `{{rounds.rootText}}`。
- `round.ts` schema：`root` 改递归节点形状（`children: z.array(z.any())` 声明一层，避免
  schema-bridge 下钻递归），新增 `rootText` 字符串字段进白名单与 UI 目录。内置模板任务树板块
  改为优先输出 `rounds.rootText`。
- **兼容**：没带 `rootText` 时**不退回线性链**——那串 `root → parent → 本轮` 会把树伪装成
  全貌，比不给更误导；改为给自查命令 `localtask chain`。整块 `rounds` 缺失仍退回
  「第几轮 + chain 自查」。不编内容。`parent` / `chain` 语义不变。

## 3. 代价

- 整棵树要为树上每个节点读一次行取标题/轮次（原先只读祖先路径上的两个点）；
  树规模 = 该 root 下的派生总数，一父约束 + 64 层上限兜底。
- 树上节点只带标题节选（80 字）与边类型，**不带正文全文**——正文全文仍由 `chain` 按祖先路径内联，
  旁支的正文要不要看由 agent 按需 `show`。树负责「全貌」，chain 负责「原文」，职责分开。

## 4. chain[].round → turnNo（2026-12-04 追加）

原文链每轮的轮次字段原叫 `round`，与模板引擎内置 helper `round`（四舍五入）撞名：
Handlebars 对裸名 `{{round}}` 优先当 helper 调用，无参数 → 输出 `NaN`，交付里出现「第 NaN 轮」。
临时用 `{{./round}}` 前缀规避（带点路径走字段访问），但前缀符号易被误写回裸名。

最终决定把字段改名为 `turnNo`，模板写裸名 `{{turnNo}}`（无同名 helper，安全）。
`chainBrief().chain` 元素改输出 `{id, turnNo, text}`（新增 `ChainTextNode` 类型），
`parent` / `root` / `task` 的 `round` 保持不变——撞名只发生在 chain 循环体的裸名取值上。
变量目录的 `rounds.chain[].round` 随之变为 `rounds.chain[].turnNo`。

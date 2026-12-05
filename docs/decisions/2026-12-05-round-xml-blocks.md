# round 段原文板块改 XML 块 + 每轮末尾 ack 模块

- date: 2026-12-05
- 范围：交付提示词 `round` 段原文板块（`chainBrief().chain` → 内置模板）+ 模板引擎新增 `xmlBlock` helper
- 前序：`2026-12-04-round-full-chain-text.md`（整链原文）、`2026-12-04-round-root-tree.md`（整棵谱系树）

## 1. 问题

原文板块的轮次边界原先靠**正文里的分隔线**表达：

```
—— 第 1 轮 · 任务 #1 原文 · 开始 ——
<正文全文>
—— 第 1 轮 · 任务 #1 原文 · 结束 ——
```

两个问题：

1. **边界与正文同构**——分隔线是纯文本，agent 无法把它和正文内容区分开；正文里只要出现
   一条 `——` 就可能与边界混淆，多轮之后更难判断哪段属于哪一轮。
2. **每轮的 ack 拿不到**——`chainBrief()` 的祖先条目本来就读了 `roundSummary`，
   但映射成 `chain[]` 时只留 `{id, turnNo, text}`，**AI 那一轮的回复总结被丢掉**。
   agent 只能看到历轮正文，看不到「上一轮实际交付了什么」。

## 2. 决定

- **轮次边界改 XML 块**：每轮一个 `<round turn="N" task="#id">`，正文进 `<text>`，
  该轮 AI 回填的完成总结进 `<ack>`。任务树同样包 `<task-tree>`。整段仍由 compose 包在
  `<nx-kv.round>` 里，块可嵌套。
- **新增 helper `xmlBlock(tag, text)`**（`core/instruction-template.ts`）：
  输出 `<tag>\ntext\n</tag>`；**正文为空则整块不出**（不留空标签让 agent 猜），
  tag 非法直接空串（模板用户可改，坏 tag 会撑破整份结构）。不转义正文——与
  `wrapXmlBlocks` 同一口径，提示词是给 agent 读的纯文本。
  属性不由 helper 负责：外层标签在模板里手写，helper 只包内层可选块。
- **`chain[]` 元素新增 `summary`**（= 该轮行的 `roundSummary`），`ChainTextNode`
  改为 `Omit<ChainBriefNode,'round'|'title'> & { turnNo }`——形状本来就是这么派生的，
  写死一份接口只会漂移。`round.ts` 的 `dataSchema` 同步声明 `rounds.chain[].summary`。
- **消除重复**：chain 末位就是 parent，所以 chain 在场时不再单列
  「直接来源任务 #id 的完成总结」那一行（它已经是对应 `<ack>` 块）；
  fork（不内联 chain）与 chain 缺失的降级路径仍保留该行。

## 3. 代价

- 每轮 ack 全文进提示词，token 随轮次线性增长——与「整链原文全文」同口径，
  换取 agent 不必逐轮 `show` / `chain`。没有 ack 的轮次整块不出，不占位。
- 正文里若含 `</text>` / `</ack>` 字面量会破坏块结构：与 `wrapXmlBlocks` 一致不转义，
  按提示词域既有约定接受。
- 旧分隔线文案从内置模板移除；用户自定义模板不受影响（内置与用户层各自独立）。

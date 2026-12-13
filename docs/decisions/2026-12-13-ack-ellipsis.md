# 轮次 ack 压缩：首尾各 10 字 + `...`

- date: 2026-12-13
- 范围：`round` 段内置模板（`src/modules/promptplug/plugins/round.ts`）+ 模板引擎新增 `ellipsis` helper
- 前序：`2026-12-05-round-xml-blocks.md`（每轮末尾出 `<ack>`）

## 1. 问题

第 2 轮起，整条祖先链每轮都会带出该轮 AI 回填的完成总结（`<ack>`）。它原本整篇内联，
两处代价：

1. **token 随轮次线性增长**，而 ack 的用途只是「上一轮做到哪」——定位信息，不是要复用的正文；
2. **反馈语义错位**：轮次派生自反馈，说明上一轮做错了；把整篇错误总结继续携带给下一轮，
   等于把错误描述当上下文，容易被下一轮当成需求的一部分照抄。

## 2. 决定

- 新增 helper `ellipsis(text, head = 10, tail = 10)`（`core/instruction-template.ts`）：
  - 总长 ≤ head + tail 原样返回；
  - 否则 `前 head 字 + "..." + 后 tail 字`；
  - 空白（含换行）先压成单空格——多行总结按原样截会切在行中间；
  - 按码点切（`Array.from`），不劈开代理对；空值 / 纯空白 → 空串（`xmlBlock` 因此整块不出）。
- 模板里**所有** ack 出口都包 `ellipsis`：chain 的每轮 `<ack>`、fork 分支与 chain 缺失降级里的
  `直接来源任务 #id 的完成总结：…`。三处都是同一个语义（历史轮的完成总结）。
- **数据层不动**：`chainBrief().chain[].summary` 仍是全文，`chain` 命令也照旧给全文——
  压缩只是渲染选择，不是数据裁剪。

## 3. 代价

- 首尾各 10 字之外的信息（往往是真正的结论）不进提示词；agent 需要全文时走
  `nx-kv localtask chain --id <id>`（模板已写明这一点）。
- 中段被 `...` 替换后可能读起来不连贯——按「定位而非复用」的用途接受。

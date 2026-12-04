# 轮次上下文回到单段：一个区块 + kind 分支 + 共享任务树

- date: 2026-12-03
- 范围：交付提示词的轮次段（`round`）——把 2026-12-02 的 `round.reopen` / `round.comment` / `round.fork` 三段合回一段
- 前序：`docs/decisions/2026-12-02-round-kinds.md`（本节取代其「段拆分」部分，kind 文案策略保留）
- **后续修订（2026-12-04）**：原文板块由「只内联直接父一跳」改为「整条祖先链全文」，
  见 `docs/decisions/2026-12-04-round-full-chain-text.md`。

## 1. 问题

三种派生边（feedback / comment / fork）用的是**同一份数据**：`chainBrief()` 返回
`{ round, kind, parent{id,round,title,summary,text}, root{id,round,title} }`，
`claim/assemble.ts` 把它作为 `seed.rounds` 一次注入，compose 对每段都是
`{ ...buildData(), ...seed }` —— 运行期三段拿到的是同一个对象，不按 kind 裁剪。

拆成三段后，这份形状被三份 zod schema 各描述一半，实测漂移：

| 段 | 声明 | 后果 |
|---|---|---|
| `round.feedback` | `rounds.round` + `parent{id,round,title,summary,text}` + `root` | 只有它能用 `rounds.round` / `rounds.root.*` |
| `round.comment` | `parent{id, round?, title, text}` | `round` 声明成 optional，缺值渲染出「（第  轮）」 |
| `round.fork` | `parent{id, title}` | 声明里没有 `text/summary`，但白名单只校验两级路径 → 实际能用，目录里却看不到 |

白名单（`undeclaredTemplateVars`）只识别 `a.b` 两级，所以「声明了没有」与「能不能用」并不等价：
`{{rounds.parent.text}}` 在 fork 段可用，`{{rounds.root.title}}` 在 comment/fork 段被拒。
一个数据结构、一份运行期对象，却有三套可见性规则——这是拆段带来的净成本，没有换到任何隔离收益
（段间本来就不可能同时渲染：kind 只有一个值）。

## 2. 决定

**一个段 `round`**（order 15，tag `nx-kv.round`），模板内按 `rounds.kind` 分支：

```
{{#if (gt task.round 1)}}
  {{#if feedback}}  本轮第几轮 + 本轮正文怎么写
  {{else if comment}} 旁支语义（父任务仍推进 / 只处理这条批注 / 锚定原文 / 不回写）
  {{else if fork}}    副本语义（正文即完整需求 / 并行推进）
  {{/if}}
  {{#if (and rounds (ne rounds.kind "move"))}}
     任务树：#root《…》 → #parent《…》 → #self（本轮）
     直接来源任务 #parent 的完成总结
     直接来源任务 #parent（第 N 轮）正文原文（fork 跳过：正文本就是副本）
  {{/if}}
{{/if}}
```

- **变量只声明一次**：schema 里 `rounds` 的完整形状（`round` / `kind` / `parent{id,round,title,summary,text}` / `root`）对三种 kind 共享。
- **共享段只渲染一次**：任务树与父轮原文从各分支里搬出来，放在分支之后；三种 kind 走同一条路径。
- `move` 整段不出（正文完整、轮次没变）；第 1 轮不出（正文就是需求）。
- `rounds` 缺失时按 feedback 降级（「第几轮 + chain 自查」），沿用 12-02 的边界口径。
- `parent.round` 缺失时不留「（第  轮）」：模板用 `{{#if}}…{{else}} {{/if}}` 保证分隔。

## 3. 兼容

- 旧段 id `rounds` → 新段 `round`：工厂 `LEGACY_SEGMENT` 回落，比对基准是 `plugins/rounds.ts`
  的 `LEGACY_ROUNDS_BUILTIN`（用户只是复制内置没改过 → 跟随新内置）。
- 12-02 拆出的三个段 id **不做回落**：实测本机 `settings` 只有 `prompt.tpl.rounds`（33B 空段），
  三个拆分段零存量；且按 kind 定制的模板无法无歧义地合并回一段。

## 4. 代价

- 单段模板比单 kind 模板长（分支 + 共享段在一个字符串里），设置页里定制时要看懂 `{{#if}}` 结构。
  换取的是「一份数据一处声明」，不会再出现三份 schema 漂移。
- 用户若只想改 fork 的文案，必须复制整段再改分支——这是单段的固有代价，接受。

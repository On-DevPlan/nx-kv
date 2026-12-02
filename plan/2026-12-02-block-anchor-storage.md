# 块锚（Block Anchor）：评论定位的存储与实现设计

> 日期：2026-12-02。前置调研见会话结论（对照 Notion / W3C Web Annotation / Figma 锚模型）。
> 目标：评论（含后续反馈）能**持久定位**到正文中的块——带块 ID、可回跳高亮、漂移可降级。
> 红线：**正文真相不变**（`tasks.body` / `ref_bodies.body` 仍是 markdown TEXT）；反馈内核
> v25（`shared/links`）与外部绑定闭包零破坏。

---

## 0. 决策摘要

| 问题 | 决策 | 理由 |
|---|---|---|
| 存储真相 | **保持 markdown TEXT（方案 A）** | 任务正文也是该编辑器的正文；反馈内核整层是字符串原语；切 JSON 真相 = 重写刚收口的 v25 内核 |
| 块 ID 放哪 | **派生索引旁路表 `body_blocks`（v26）** | 正文文本不污染（ZWSP 教训）；任务/文档两kind一张表；索引是纯派生物，可随时重建 |
| 锚放哪 | **评论任务的 `tasks.ext.ext_anchor`** | ext 是现成 JSON 列；锚很小；随任务走、跟链不断 |
| 谁保证 ID 稳定 | **写路径服务端 reconcile（LCS）+ PM 会话内 plugin** | CLI / agent / 源码模式改正文不带块信息，服务端 reconcile 让 ID 穿越任意写者 |
| 锚解析时机 | **读时解析（read-time）** | 无写放大；失配逐级降级（命中 → 引文重锚 → drifted 灰态），评论永不丢 |
| 定位语义 | 锚 = `{blockId, range, quote{exact,prefix,suffix}}` | 抄 Notion 锚模型 + W3C selector 哲学：ID 命中 O(1)，引文保底 |

## 1. 数据模型

### 1.1 v26 迁移：`body_blocks`（新表，仅 DDL，无回填）

```sql
-- 块索引：正文块的身份表（纯派生物——可随时从正文重建，丢了只降级为引文模糊锚）。
-- body_kind: task（tasks.body）| ref（ref_bodies.body，仅 own 文档）
-- 区间身份：正文剥首个 H1 标题行后的 body-only 空间（与 liveBodyBlocks 同空间）。
CREATE TABLE body_blocks (
  body_kind  TEXT    NOT NULL CHECK (body_kind IN ('task','ref')),
  body_id    TEXT    NOT NULL,              -- task: tasks.id（十进制字符串）；ref: refs.id
  seq        INTEGER NOT NULL,              -- 块序（0 起，每次保存重排）
  block_id   TEXT    NOT NULL,              -- 16hex 小写（与 ref id 同口径生成）
  hash       TEXT    NOT NULL,              -- 块文本指纹（16 hex，规范化后）
  excerpt    TEXT    NOT NULL DEFAULT '',   -- 规范化文本摘要（前 120 字，相似度配对用）
  PRIMARY KEY (body_kind, body_id, seq)
);
CREATE UNIQUE INDEX ux_body_blocks_id ON body_blocks (body_kind, body_id, block_id);
```

- 表初始为空：索引在**首次保存/reconcile 时物化**；读路径必须容忍缺索引（退化引文锚）。
- 写策略：每次保存 `DELETE (kind,id) 全部行 + INSERT 新行`，与正文写入**同一事务**。
- `ref` kind 只对 own 文档（external 绑定只读，不建索引、不可锚）。

### 1.2 锚：`tasks.ext.ext_anchor`（不建新表）

`rows.ts` 的 `TASK_EXT` 注册 `ANCHOR: 'ext_anchor'`。形状：

```jsonc
{
  "ext_anchor": {
    "v": 1,
    "target": { "kind": "task", "id": "123" },   // 权威身份 tasks.id；可另附 key/seq 供导航
    "blockId": "3f2a…",                           // 16hex；索引缺失/失配时退化
    "range": { "start": 12, "end": 48 },          // 块规范化文本内的偏移（可选）
    "quote": { "exact": "…", "prefix": "…", "suffix": "…" }  // 保底真相
  }
}
```

- 评论（`comment`）派生新任务时由 reopen 动作写入；reopen 反馈将来可复用同键。
- `target.kind === 'ref'` 时 `id` 是 `ref_<16hex>`。

### 1.3 hash 规范化（前后端必须同源——本设计红线）

规范化 = 块文本去 ZWSP → `\r\n`→`\n` → 逐行去尾随空白（**只影响指纹**，正文一字不动——
#21 的教训是内容不能被加工，指纹可以）。
`hash` = 两路 32bit FNV 变体拼出的 16 hex（**不是 sha256**：shared 是同构零依赖层，
禁 `node:crypto`，浏览器 `SubtleCrypto` 是异步的而 hash 要在同步保存路径里算；
sha256 只用于防篡改，留在 core 层的 `ref_bodies.body_hash`）。
分段与规范化逻辑**只许一份实现**（见 §2）。

## 2. 纯计算层 `src/shared/blocks/`（L0，仿 shared/links 先例）

```
src/shared/blocks/
├── index.ts      对外出口（类型 + re-export）
├── segment.ts    分段：splitMdBlocks / joinMdBlocks / liveBodyBlocks / stripTitleHeading …
├── hash.ts       canonicalBlockText / blockHash / blockExcerpt（16 hex 口径）
├── id.ts         newBlockId（16 hex）
├── reconcile.ts  索引重锚：LCS + 相似度携带
└── anchor.ts     锚：makeAnchor / resolveAnchor（三级降级）
```

- **层位约束（踩过的坑，写在这里免得再犯）**：
  - `src/shared/**` 是同构纯层：只许同目录相对引用，**禁 node:\* 与第三方包**
    → 不能用 `node:crypto`（hash 改无依赖口径）、不能 import core。
  - `src/core/**` **不得 import shared**（lint 硬规）→ core 只做**行 I/O**
    （`src/core/attachmentdb/blocks.ts`），不含任何判定。
  - `src/modules/**` 之间**不得互依** → docs 与 localtask 各自调
    「shared 的纯函数 + core 的行 I/O」，两行组合在两个模块里各写一次（无逻辑重复）。
- **segment**：把 `modules/md/md-blocks.ts` 的纯核（本就零 DOM、有单测）**移植**进来；
  前端那份**暂留**（有并行会话在改该文件），两者由 §2 首条单测钉住同源，P2 再切。
- **reconcile（两遍）**：pass1 = hash 精确 LCS（O(n·m)；20k 正文 ≈ 百级块，无压力；
  >2000 块放弃携带，退化为全部新 ID + 引文锚）。同 hash 多块由顺序消歧；LCS 让 ID 跟内容走
  （插入/删除/重排均保 ID）。pass2 = 相似度携带（git rename detection 同款）：未配对的
  旧块 × 新块两两比相似度，过阈值（≥0.6）则 ID 跟过去——覆盖「块内改一个字，hash 全变
  但块还是同一个」的场景，锚不断。相似度 = 公共前缀+公共后缀 ÷ 较短一方（摘要被截断时
  只算前缀——长块末尾的编辑不该动它的身份），与词元包含度取大者。幂等：
  `reconcile(rows, sameHashes) === rows`。
- **anchor.resolve**（读时）：
  1. `blockId ∈ index` → `anchored`；range 夹取到块长；`quote.exact` ≠ 块内切片 →
     块内按 quote 重定位 range，仍 `anchored`；
  2. blockId 缺失 → 全文按 `exact` 找块，`prefix/suffix` 打分消歧 → `re-anchored`（展示即解析，不回写也正确）；
  3. 都失配 → `drifted`（灰态，评论卡片显示引文人肉对位——GDoc「原文本已更改」口径）。
- `shared/**` 的 lint 限制（同目录相对引用）同 links：平铺、不设子目录，导入只用同目录相对路径。

## 3. 写路径（存储层修正的核心）

### 3.1 所有写者收口到同一 reconcile（这是「修正」的本体）

```
PM 面板保存 ──► payload { body, blocks:[{id,hash}] } ─┐
CLI docs set / patch task（agent 主写路径）─► { body } ─┤
                                                       ▼
                    服务端：base = payload.blocks ?? DB 现行 rows
                    newIndex = reconcile(base, hashes(segment(body).blocks))
                    事务 { 写正文；DELETE+INSERT body_blocks }
```

- PM 带的 `blocks` 作 base：会话内新建块的 ID 不丢；服务端对「PM 眼中的旧块」重排消歧。
- 落点（均为 zod action，加可选参数 + 契约再生成）：
  - `docs-set`（`src/modules/docs/actions/docs-set.ts`）+ `blocks?`
  - task 更新（`patchTaskItem` 背后的 localtask 更新 action）+ `blocks?`
  - `reopen`（评论派生）+ `anchor?` → 写入派生任务 `ext.ext_anchor`
- 读响应补索引：`docs get` / task 详情 JSON 增 `blocks`（前端打开文档时用于重挂 ID）。

### 3.2 PM 会话内（`components/md/pm` / `modules/md/pm`）

- schema：三个顶层块节点（`paragraph` / `heading` / `rawBlock`）加 `attrs.id`（default null），
  `toDOM` 挂 `data-block-id`（定位跳转靠它 DOM 查询）。
- `blockIds` plugin（`appendTransaction`）：顶层块 `id == null` 补新 ID；paste 重复 ID 去重
  （第二份给新 ID）。split 出的新块天然 null → 新 ID；块内打字 attr 随节点保留。
- adapter（唯一进出通道，M1 已立）：
  - `pmDocToBlocks(doc)` → `{ blocks, index }`（hash 按 §1.3 对序列化后的块文本算）；
  - `blocksToPmDoc(blocks, savedIndex?)` → 用 `shared/blocks/reconcile` 把 ID 挂回节点；
  - `pm-editor.tsx`：`dispatchTransaction` 出口多带 index；挂载时吃服务端 `blocks`。
- live 只读视图（`live-block.tsx`）块包装器同步带 `data-block-id`（跳转/高亮的第二落点）。

## 4. 读路径（如何定位）

1. **评论卡片**加「定位」钮（`#107` 并排原文旁）：`resolveAnchor` →
   `anchored/re-anchored` → 打开目标文档页签 → 查 `[data-block-id="<id>"]` →
   `scrollIntoView` + 闪烁类；`drifted` → 打开文档 + toast 引文待对位。
2. **PM 编辑态**：已解析锚用 `Decoration.inline` 画高亮（黄底）；漂移锚不画（避免误导）。
3. 评论列表徽标：任务链视图给带 `ext_anchor` 的 comment 边加锚标记。

## 5. 分期落地（每期独立可验收、可停）

| 期 | 内容 | 验收 |
|---|---|---|
| **P1 ✅（已落地 2026-12-02）** | `src/shared/blocks/` 纯层（segment/hash/id/reconcile/anchor）+ v26 迁移（`body_blocks`）+ core 行 I/O（`src/core/attachmentdb/blocks.ts`）+ **写路径统一 reconcile**（docs `writeOwnDoc` / localtask `insertTask`+`updateTask`，与正文同事务）+ 单测 20 条 | 已验：reconcile 幂等/插入/改字/重排/重写、同内容双块、锚三级降级；DB 层「任务与文档改正文后老块 ID 不变」；tsc node+web 绿；lint 0 error；schema 决策门禁绿 |
| P2 ✅（内核侧落地 2026-12-02） | PM schema 三顶层块 `attrs.id`（toDOM 挂 `data-block-id`；parseDOM 刻意不读——粘贴=新身份）+ `blockIds` plugin（缺 ID 补发 / 重复去重）+ adapter 索引往返（parse 挂 savedIndex、serialize 吐 index）+ `onBody` 第三参带索引 | `md-pm-adapter` 15 条含 id 往返 5 条：identity/savedIndex 挂回/改字跟随/往返幂等。**余项**：读路径（docs get / task get 响应带 `blocks` + 契约再生成，等并行会话收口）后 pm-editor 挂载时传入 savedIndex；前端 md-blocks 切 shared（并行 WIP 占着文件，同源测试钉住） |
| **P3 ✅（已落地 2026-12-02）** | reopen 收 `anchor` → 派生任务 `ext.ext_anchor`；`task` JSON 投影 `anchor`；docs get 回 `blocks`；新动作 `localtask.blocks`；前端采集（`resolveAnchor` 引文兜底 → `makeAnchor`）+ 链面板「定位」按钮 + doc-bus 锚定跳转 + 任务页滚动闪烁；PM `savedIndex` 挂载 + `editorApi.selectionAnchor()` | `body-anchor-comment` 3 条（采集→落库→解析回同一块；锚必须指向父正文真实存在的块；无锚时评论照常派生）；契约 gen:actions/api/dart 全绿。**面板实测 ✅（2026-12-02）**：隔离库 + 临时端口 7878 + Playwright 实测——任务页 →「更多→任务链」打开链面板 → 评论节点带「定位」按钮 → 点击后**命中锚定块**（data-i=1，正是引文所在块）并滚进视野、**0 console error**；真实 ~/.nx-kv 零接触（库/home/文档树全隔离）。**余项**：任务页仍是 MdPanes（非 PM），块身份靠 data-i 序号定位 |
| **P4 ✅（内核已默认 2026-12-02）** | **PM 成为默认编辑器**（`?kernel=legacy` 回退旧双态）；翻默认前补齐 PM 缺失能力：划选浮条（`onTextSel` → 页面复用旧浮条：格式/复制/**评论**）、附件粘贴拖入（`handlePaste/handleDrop`）、排版对齐 legacy（外层补 `.mdw-lp`，否则 720 阅读列不生效、内容塌成 358px 窄柱）、块 ID 晚到挂载（索引晚于编辑器挂载 → 就地改 id，不重建 doc）、锚定闪烁（**PM 装饰**：手工 class 会被 updateState 冲掉）+ `editorApi.flashBlock` | 面板实测（隔离库 + 临时端口 + Playwright）：任务页 `pm-view=1 / 旧双态 0`（在用的确实是 PM）；打字回写 ✓；划选浮条含评论 ✓；评论写面板 ✓；链面板「定位」→ PM 里命中锚定块（HTML 带 `is-anchor-hit`）✓；0 console error。**未接**：斜杠菜单 / 查找 / 块侧栏拖拽 / composer 仍是旧内核 |

## 6. 测试

- 单测：`body-blocks-reconcile`（§5 P1 用例表：幂等/重排/增删/同内容双块/CRLF/ZWSP/
  **单字符编辑保 ID（pass2 相似度）**）、`body-blocks-anchor`（三级降级）、
  `md-pm-adapter` 扩展 id 往返 golden。
- e2e：遵循 nx-kv-panel-probe（`NX_KV_HOME` 隔离 + 临时端口 + Playwright），绝不碰真实队列。
- 既有红灯别误判：docs-ref-sync 幂等用例为已知红。

## 7. 风险与边界

- **并行会话**：本设计新增文件为主（`shared/blocks` 新目录、v26 新迁移、pm 三文件），
  与当前 working tree 的 `shared/links/*`、vsc-crumbs WIP 不交叠；但 `src/modules/localtask/*`
  有并行改动，P3 动 reopen 前先 `git status` 核对、只 add 自己的清单（记忆规则）。
- **契约**：action 加参数后须跑契约再生成（cli-tree.json / client.generated.ts），按 dev-nxkv B 序列。
- **性能**：LCS O(n·m) 百级块无压力；>2000 块保护性放弃携带。
- **多写者并发**：SQLite 事务串行化，后写者以 DB 现行 rows 为 base，天然收敛。
- **外部文档**：external 绑定只读、无索引、不可锚（UI 上评论入口对其隐藏或 quote-only）。

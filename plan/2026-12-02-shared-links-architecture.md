# `src/shared/links` 与派生边架构体系（代码级导读）

> 生成日期：2026-12-02。基于 main@ac55d001 之后的实际代码逐文件通读，含全部消费方。
> 权威决策文档：`docs/decisions/2026-12-01-feedback-architecture.md`（本文与其对齐，补充代码级细节）。

---

## 0. 一句话定位

`src/shared/links/` 是 **派生边（derivation link）的模型层**：它回答「一条新任务从父任务派生出来」这件事的全部行为——边叫什么、父任务怎么处置、新任务正文长什么样、轮次走几格、算不算「派生出了下一轮」。它是纯计算层（不碰 db / `node:` / doc-title），服务端、CLI、前端 import 同一份。

整个体系分五层，依赖方向单行：

```
L0 模型  ←  L1 词表  ←  L2 判据  ←  L3 换算  ←  L4 呈现
shared/links/   kinds.ts    repo 层 SQL   task-round.ts  CLI / 面板 / 交付
(base+子类)     (投影)      + 顺链规则    (轮次函数)     (两份渲染器)
```

---

## 1. 领域背景：派生边与任务链

### 1.1 task_links 表（schema v25 终态）

```sql
-- src/core/db/migrations/v25.sql
CREATE TABLE task_links (
  src_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 派生出的新任务
  dst_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,  -- 来源任务
  type       TEXT    NOT NULL CHECK (type IN ('comment','feedback','fork','move')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (src_id, dst_id, type),
  CHECK (src_id <> dst_id)
);
CREATE UNIQUE INDEX ux_task_links_parent ON task_links (src_id);   -- 一父约束 → 链是树
CREATE INDEX ix_task_links_children ON task_links (dst_id);        -- 反查子任务
```

约束语义（`infra/repo/links.ts:1-13` 头注）：

| 约束 | 含义 |
|---|---|
| `ux_task_links_parent`（src_id 唯一） | 一个任务只有一个**来源** → 祖先路径是一条线（链是树不是网）。但后代随时分叉（旧轮次再反馈/评论），树 ≠ 链表 |
| 方向恒为 `新(src) → 旧(dst)` | 遍历祖先走 `dst_id` 反查；反查子任务走 `ix_task_links_children` |
| 依附全局 `tasks.id` | 任务搬队列（换 topic）链不断 |
| `CHECK (type IN ...)` | 类型合法性的**唯一裁决者**——连 `core/db/import-json` 都不自己判词表（core 不依赖 shared），原值写入、被拒再退回 feedback |

### 1.2 tasks 表上承载派生语义的位置

| 位置 | 内容 | 消费方 |
|---|---|---|
| `tasks.round`（INTEGER, 默认 1） | 链上第几楼；根任务 = 1，派生 = 来源 + 1（fork/feedback/comment 都 +1，move 例外不变） | 对外 JSON 形态投影为 `reopenCount = round - 1`（`repo/rows.ts`） |
| `tasks.feedback` / `feedback_at` | **正文列**：该轮的完成总结（对外叫 `roundSummary` / `doneAt`）。与边的 type 无关——v24 之前两者都叫 feedback，是最容易看错的一处 | 交付侧 round 段、反馈回执 `before` |
| `tasks.ext.ext_superseded_by` | 取代本任务的是谁：同主题写 seq 数字，跨队列写 `"key:seq"` 绝对地址 | `deriveFeedback` 顺链走尖的判据 |
| `tasks.ext.ext_move_from` | 搬家来源/去向（双向写），识别「这是搬队列不是真 reopen」 | v23 数据回填、面板 |

EXT 键名集中定义在 `src/modules/localtask/infra/repo/rows.ts:29,37`（`EXT.SUPERSEDED_BY` / `EXT.MOVE_FROM`）。

### 1.3 四种边：职责矩阵

| type | 模型类 | 语义域 | 唯一写入入口 | 父任务处置 | round | childRoundCount | 正文字形 |
|---|---|---|---|---|---|---|---|
| `feedback` | `AcceptFeedback` | 反馈 | `localtask.feedback`（kind 缺省） | **取代**（done 保持 done；其余 cancelled + `ext_superseded_by`） | +1 | **计入** | 只写本轮 |
| `comment` | `CommentFeedback` | 反馈 | `localtask.feedback --kind comment` | **保留**（并行旁支） | +1 | 不计 | 追加到父正文 |
| `fork` | `ForkLink` | 提交 | `localtask fork` / `add --fork-of`（落 `addTask` forkOf 分支） | 不动 | +1 | 不计 | 逐字复制 |
| `move` | `MoveLink` | 提交 | `localtask update --project`（`relocateTask`） | **定格**（cancelled + `ext_move_from`） | **不变** | 不计 | 不改（搬行） |

两条分水岭：

- **反馈 ≠ 所有派生**。反馈 =「对着已交付任务提意见」→ 只编排上下文、不产生新活；fork/move 是提交侧顺手记下的来源边。这是**语义分类，不是类层级**——只有反馈域有中间层（§3.2）。
- **reopen 与 move 必须分开**（v23 的教训）：共用 type 时「这条是否已有下一轮」会得到三个矛盾答案（childRoundCount 算它一轮、`ext_superseded_by` 为空顺链不认它、链标签显示「反馈」）。

---

## 2. 目录文件地图（9 文件，平铺、无子目录）

```
src/shared/links/
├── base.ts        抽象基类：LinkModel / FeedbackModel + 全部数据形状（ParentSnapshot/DeriveInput/DerivePlan/LinkTraits）
├── index.ts       注册表：LINK_MODELS / FEEDBACK_MODELS / BY_TYPE / modelOf / findModel
├── kinds.ts       词表投影：LINK_KINDS / LINK_LABEL / FEEDBACK_KINDS / FEEDBACK_TRAITS / ROUND_LINK_KINDS + 判别函数
├── primitives.ts  正文拼装原语：段名常量 / boldFeedback / quoteBlock / feedbackSection / appendFeedback / feedbackRoundBody
├── feedback.ts      AcceptFeedback（验收反馈，派生下一轮）
├── comment.ts     CommentFeedback（划选评论，并行旁支）
├── fork.ts        ForkLink（分支，逐字复制）
├── move.ts        MoveLink（搬队列，同一轮换归属）
└── text.ts        再导出兼容层 + callout 体系 + 交付重排（reorderRoundsForDelivery）
```

**为什么平铺而不设 `model/` 子目录**：`eslint.config.js:229-234` 对 `src/shared/**` 的规则是 `no-restricted-imports: group: ['../**', 'node:*']`——只允许**同目录**相对引用（本意禁 node/三方依赖，顺带禁了 shared 内部跨目录）。模型子类的 `buildBody` 要用正文原语、`text.ts` 要用同一批原语，只要分两层目录就必然违规。**要拆子目录，先拆这条 lint 规则。**

依赖图（同目录相对引用）：

```
feedback/comment/fork/move ──→ base.ts（基类）
        │        └──────────→ primitives.ts（buildBody 要用）
index.ts ──→ base + 四个子类
kinds.ts ──→ index.ts（词表全部从注册表派生；注意 index 不反向依赖 kinds）
text.ts  ──→ primitives.ts（内部再导出 + callout 实现）
```

---

## 3. L0 模型层细读（`base.ts`）

### 3.1 数据形状

```ts
type ParentAction = 'supersede' | 'keep' | 'freeze';   // 取代 / 保留 / 定格
type BodyShape    = 'round' | 'append' | 'verbatim' | 'none';

interface ParentSnapshot {           // 父任务只读快照（派生判据只依赖这几项）
  text: string;                      // 父任务正文原文
  round: number;                     // 父在第几轮（tasks.round）
  status: string;                    // done 是终态，任何派生都不处置它
  roundSummary?: string;             // 父的完成总结——本轮模型不读，交付侧 round 段用
}

interface DeriveInput {              // 调用方把「用户说了什么」交给模型
  parent: ParentSnapshot;
  title?: string;                    // 原题（调用方提取后传入，模型不碰提取，保持零依赖）
  explicitText?: string;             // 显式正文：给了就整篇替换，不跑 buildBody（--text）
  feedback?: string;  quote?: string;
  heading?: string;   bold?: boolean;   // 覆盖默认段名/加粗口径（历史兼容）
}

interface DerivePlan {               // 派生计划：调用方照此执行，不再自己判断 kind
  text: string;  round: number;  parentAction: ParentAction;
  linkType: string;  countsRound: boolean;
}

interface LinkTraits {               // 特性表的行形状（FEEDBACK_TRAITS 的每行就是它）
  label: string;
  parent: 'supersede' | 'keep';
  round: 'increment' | 'inherit';
  body: 'envelope' | 'verbatim';
  countsAsRound: boolean;
}
```

`LinkTraits` 定义在 base.ts 而非 kinds.ts：kinds 依赖模型（词表由模型派生），模型不能反向 import kinds（shared 层只许同目录引用）。

### 3.2 `LinkModel` 抽象基类（base.ts:103-164）

六个抽象成员——「一个 kind = 一个类」在类里一次回答四个问题：

| 成员 | 回答的问题 |
|---|---|
| `type` / `label` | 边类型叫什么（`task_links.type` 取值 / 链标签、CLI、面板共用展示名） |
| `parentAction`（protected） | 父任务怎么处置 |
| `buildBody`（protected）+ `body` / `roundDelta` | 新任务正文长什么样 + 轮次怎么走（+1 或 0） |
| `countsRound` | 是否计入 `childRoundCount`（「本条已被下一轮取代」的判据） |

两个具体成员：

```ts
// traits 缓存成实例字段：调用方（测试）习惯引用比较 assert.equal，
// getter 每次新建对象会让「同一种类型的特性」不再恒等。
get traits(): LinkTraits { return (this._traits ??= { /* 从六个成员汇总 */ }); }

roundOf(parentRound: unknown): number { return (Number(parentRound) || 1) + this.roundDelta; }
```

**模板方法 `plan()`**（base.ts:148-160）——三步固定顺序，子类不重写：

```ts
plan(input: DeriveInput): DerivePlan {
  const parent = input.parent || { text: '', round: 1, status: '' };
  const round = this.roundOf(parent.round);              // 1. 轮次：父 + roundDelta
  const explicit = String(input.explicitText ?? '').trim();
  const text = explicit || this.buildBody(input, round); // 2. 正文：显式 text 整篇替换
  return {
    text, round,
    parentAction: String(parent.status) === 'done' ? 'keep' : this.parentAction, // 3. done 终态不处置
    linkType: this.type,
    countsRound: this.countsRound,
  };
}
```

三条固定规则收在基类、任何 kind 都走同一条路：

1. **显式正文优先**：`localtask feedback --text` 给了正文就不跑 `buildBody`；
2. **done 是终态**：上一轮的交付事实不因派生消失，`supersede` 在 done 上降级为 `keep`；
3. **出站形状统一**：调用方拿 `plan` 直接落盘，不再自己判断 kind。

### 3.3 `FeedbackModel` —— 唯一的中间层（base.ts:176-181)

```ts
export abstract class FeedbackModel extends LinkModel {
  protected feedbackOf(input: DeriveInput): string { return String(input.feedback ?? '').trim(); }
}
```

判据：**改变「这一轮执行者看到什么」= 反馈；改变「存在哪些活/归谁/排第几」= 提交**。反馈族不写新需求（正文来自父任务或用户意见），两个成员共享「本轮正文从哪来」这一个问题，所以值得一个中间层。

**为什么提交侧没有中间层**（base.ts:26-35 头注，2026-12-01 收口）：中间层的价值是**给分派点提供多态**。全仓唯一的 `modelOf(kind).plan()` 在 `lifecycle/feedback.ts`；提交侧没有这个点——`fork` 走 `addTask` 的 forkOf 分支、`move` 走 `relocateTask`，各自都知道自己是谁，不按 kind 分派。曾有过 `SubmitModel` 中间层：零方法、`plan()` 永不被调用，唯一内容是 `domain='submit'`——一个靠「不是反馈」的否定定义拼出来的族，已删除（`domain` 字段一并退休）。判断标准：**没有分派点就不需要多态容器**；新增提交类派生边时直接继承 `LinkModel`。

`FeedbackModel` 同时是「域」的类型载体：`FEEDBACK_MODELS` 由 `LINK_MODELS` 按 `instanceof FeedbackModel` 派生（§4），「继承了谁」与「属于反馈域」是同一个事实，不再手写第二份列表。

---

## 4. 四个子类（行为差异全在 `buildBody`）

### 4.1 `AcceptFeedback`（feedback.ts）—— 验收反馈

```ts
type='feedback'; label='反馈'; body='round'; roundDelta=1; countsRound=true; parentAction='supersede';
```

`buildBody` 三分支（feedback.ts:23-42）：

1. **没提意见**（`feedbackOf` 为空）→ 返回 `input.parent?.text` 原样——不是「清空」；派生一条与父同文的下一轮没有意义，调用方此时应报参数缺失，这里只保证不破坏内容；
2. **自定义段名**（`heading !== FEEDBACK_HEADING`，如面板传 `## 反馈修改`）→ 退回 `appendFeedback`（追加到父正文末尾）——段名本身就是「在后面加一块」的语义，与轮次正文（整篇重建）不是一回事；这是**历史兼容路径，老形状不当场变形**；
3. **默认** → `feedbackRoundBody({ title, round, quote, feedback })`。

### 4.2 `CommentFeedback`（comment.ts）—— 划选评论

```ts
type='comment'; label='评论'; body='append'; roundDelta=1; countsRound=false; parentAction='keep';
```

正文 = `appendFeedback(base=父正文, heading=PLAIN_FEEDBACK_HEADING 缺省, quote, feedback, bold 缺省 false)`——**保留父任务完整上下文**（评论是旁支、一次一跳，需要在父任务的语境里被读懂）。与 feedback 的差别只有父处置与正文形态两处——这正是分成两个子类而不是在一个类里写 `if (kind === 'comment')` 的理由：**差异是行为，不是参数**。同一任务可评论多次 → 多个并行子节点。

### 4.3 `ForkLink`（fork.ts）—— 分支

```ts
type='fork'; label='分支'; body='verbatim'; roundDelta=1; countsRound=false; parentAction='keep';
```

`buildBody` 逐字复制父正文——目的恰恰是**保留全部上下文**，与反馈域「只留本轮」方向相反。round 仍 +1：`round` 的语义是「链上第几楼」，分支确实加深了一层链；但不计 `childRoundCount`——不是「本条被下一轮取代」。它的 `plan()` **没有调用方**（提交侧写边不经模型），类的作用是让词表/标签/计轮判据从一份注册表生成。

### 4.4 `MoveLink`（move.ts）—— 搬队列

```ts
type='move'; label='搬队列'; body='none'; roundDelta=0; countsRound=false; parentAction='freeze';
```

连正文都不拼——换的是「活归谁」。轮次不变（搬队列不是新一轮）；父任务**定格**（freeze）：原位置留 tombstone，链尖不再从它延伸——否则「这条是否已有下一轮」会被算成有，而实际只是换了个队列。v23 之前它冒充 `reopen`，一个字符串表达两件事、三个读取方各给一个答案（详见 §9 迁移史）。

---

## 5. 注册表（`index.ts`）—— 类型→类的唯一映射

```ts
export const LINK_MODELS: readonly LinkModel[] = Object.freeze([
  new AcceptFeedback(), new CommentFeedback(), new ForkLink(), new MoveLink(),
]);                                                    // 顺序决定词表顺序
export const FEEDBACK_MODELS: readonly LinkModel[] = Object.freeze(
  LINK_MODELS.filter((m) => m instanceof FeedbackModel),   // 反馈域名单不手写
);

const BY_TYPE = new Map(LINK_MODELS.map((m) => [m.type, m]));
const FALLBACK = BY_TYPE.get('feedback') as LinkModel;

export function modelOf(kind: unknown): LinkModel {        // 未知 → 退回 feedback（脏数据不炸读取方）
  return BY_TYPE.get(String(kind ?? '')) ?? FALLBACK;
}
export function findModel(kind: unknown): LinkModel | null { return BY_TYPE.get(String(kind ?? '')) ?? null; }
```

- `modelOf`（脏值退 feedback）与 `findModel`（返回 null）两个口径：前者给「照常执行」的路径，后者给「需要区分脏值」的路径（`traitsOf` 用它）。
- **加一种派生行为的正确姿势 = 改 3 处**（index.ts:1-8 头注）：
  1. 写一个子类文件（反馈域继承 `FeedbackModel`，提交侧直接继承 `LinkModel`）；
  2. `LINK_MODELS` 里加一个实例（`FEEDBACK_MODELS` 自动派生，不用管）；
  3. 迁移脚本放宽 `task_links.type` 的 CHECK。

  以前是 4 处（词汇表 + 特性表 + CHECK + 渲染表），任何一处漏改就出现「链上显示裸串」或「轮次算错」——v23 的 move 冒充 reopen 就是漏改的后果。

---

## 6. L1 词表投影（`kinds.ts`）—— 投影，不是真相

kinds.ts 里**没有任何手写的常量值**，每个导出都从注册表 map/filter 得出：

| 导出 | 派生方式 | 用途 |
|---|---|---|
| `FEEDBACK_KINDS: ('feedback'\|'comment')[]` | `FEEDBACK_MODELS.map(m => m.type)` | `localtask.feedback` 的取值集合 |
| `LINK_KINDS: LinkKind[]` | `LINK_MODELS.map(m => m.type)` | `task_links.type` 全集，**与 CHECK 逐值相等** |
| `LINK_LABEL` | `LINK_MODELS.map(m => [m.type, m.label])` | 唯一标签词表（CLI 链树、面板链视图、Markdown 链图共用；别在渲染层再写 `Record<string,string>`） |
| `FEEDBACK_TRAITS` | `FEEDBACK_MODELS.map(m => [m.type, m.traits])` | 反馈特性表（父处置/轮次/字形/计轮）。**只读投影**：要「做什么」用 `modelOf(kind).plan()`，只需要「叫什么」才读这张表 |
| `ROUND_LINK_KINDS` | `LINK_MODELS.filter(m => m.countsRound)` | **计入 childRoundCount 的类型集**（目前只有 feedback），被仓储层拼进 SQL（§8.2） |
| `parseFeedbackKind(raw)` | — | 归一 `localtask.feedback` 的 kind：只有 `'comment'` 是特例，其余一律 feedback |
| `isFeedbackKind` / `isLinkKind` | includes | 类型窄化；注意 fork/move **不是** feedback kind |
| `traitsOf(kind)` | `findModel` + `instanceof FeedbackModel` | **只查反馈域**：非反馈值（fork/move/脏串）一律退回 feedback traits——这张表的既有契约 |
| `linkLabelOf(kind)` | `LINK_LABEL[k] ?? k` | 未知值**原样返回**（渲染层不该因为多一个脏值就崩） |

域判定用 `instanceof FeedbackModel` 而不是 `domain` 字段：那个字段只有两个取值、只有一个消费方，等价于一个布尔判断却要四处在子类里声明。**继承关系本身就是判据。**

---

## 7. 正文拼装：`primitives.ts` + `text.ts`

### 7.1 原语（`primitives.ts`，模型 buildBody 的唯一实现）

| 符号 | 内容 |
|---|---|
| `ACK_SUMMARY_HEADING` | `'## 上一轮完成总结'`（#144 前旧形态，只读兼容） |
| `FEEDBACK_HEADING` | `'## 验收反馈'`（ack 场景段名） |
| `PLAIN_FEEDBACK_HEADING` | `'## 反馈修改'`（非 ack 场景段名） |
| `boldFeedback(text)` | 反馈逐行加粗；空行不加粗（`**` 会渲染成空的粗体行） |
| `quoteBlock(quote)` | 划选原文 → `> 锚定：\n> …`（多行每行加 `> ` 前缀）；空选区返回空串 |
| `feedbackSection({heading,quote,feedback,bold})` | 段名 + （可选）锚定引用 + 反馈正文；**反馈空 → 空串**（调用方据此不追加） |
| `appendFeedback({base,...})` | 把反馈段**追加**到完整正文末尾（#79 口径：第一个区块永远是之前的任务）。base 空 → 只返回反馈段；反馈段空 → base 原样（尾换行规整） |
| `feedbackRoundTitle(baseTitle, round)` | `<原题> 反馈第 N 轮`；拼前先剥旧后缀（`/\s*[（(]?反馈第\s*\d+\s*轮[）)]?\s*$/`），否则叠成「…反馈第 2 轮 反馈第 3 轮」 |
| `feedbackRoundBody({title,round,quote,feedback})` | 反馈轮正文：`# <题>` + （可选）锚定 + 本轮反馈。**不加粗**（整段都是本轮反馈，没有「哪段是反馈」需要区分）；**正文不累积历史**（原始需求在父行、历轮总结在各自 `tasks.feedback`，再抄就是第 N 份副本） |

原语放 `primitives.ts` 而非 `text.ts` 的原因：子类 `buildBody` 要调它们，shared 层 lint 只允许同目录引用（§2）。

### 7.2 callout 体系与交付重排（`text.ts`）

`text.ts` 保留原路径、内部再导出 primitives（既有调用方零改动），自身实现三块：

**① 轮次 callout（#144）**——旧段名「## 上一轮完成总结」在多轮正文里说不清是**哪**一轮，改成带轮次号的 callout 块：

```markdown
> [!NOTE] 第 1 轮 · 完成总结
> ack 内容……

> [!WARNING] 第 1 轮 · 验收反馈
> **反馈内容……**
```

- `ACK_CALLOUT_TYPE='NOTE'`、`FEEDBACK_CALLOUT_TYPE='WARNING'`；面板 md 渲染器认 `[!TYPE]` 渲染色块，纯文本（CLI/agent）也自然可读。
- **语义判据统一**：`parseCalloutHead(line)` 解析首行 → `{type, title, round}`；`calloutRoleOf(head)` **类型为主判据**（NOTE=summary / WARNING=feedback），标题文本只在类型不认识时回退——「琥珀色警告块在结构上被当成上轮总结」这类分叉由此收口；`calloutTypeTitleConflict(head)` 给守卫用（类型与标题语义冲突检测，正常正文恒 false）。
- `ackCalloutSection` / `feedbackCalloutSection`：拼块（空内容 → 空串；反馈块的锚定引用并进同一 callout，`anchor.replace(/^> ?/gm,'')` 剥掉引用前缀）。

**② ack 场景整段追加（`appendAckFeedback`）**：`base + [!NOTE] 完成总结 + [!WARNING] 验收反馈`；轮次号缺省 `nextRoundOf(base) = countAckRounds(base) + 1`；`bodyHasAck(base, ack)`（旧段名与 callout 两种形态都认）**防连点两次重复追加**。

**③ 交付侧上下文重排（`reorderRoundsForDelivery`，#157）**：正文里的轮次 callout 按时间正序追加在末尾 → agent 收到的提示词里最新一轮反馈被压在最底，而 LLM 对首尾注意力最高。交付渲染时重排为：

1. 任务骨架（非轮次内容原位）；
2. **最新一轮完整内容**：验收反馈（当前要改什么）在前 → 完成总结（上轮做到哪）随后；
3. 历史轮次各一行摘要：`· 第 N 轮 反馈「…」；总结「…」`（`truncLine` 60 字截断）+ 分隔头「—— 历史轮次（已按最新反馈推进，仅供追溯）——」。

无轮次段时原样返回（老任务/单轮零影响）；新数据（正文只写本轮）它是恒等变换。

消费链：`shared/delivery-text.ts:14` import → `deliveryBodyText`（CLI `localtask get` 输出、面板预览共用）与 `claim/assemble.ts:16`（交付上下文）都在正文交给阅读方前调一次。

---

## 8. L2 判据：写入方与读取方全景

### 8.1 写入方清单（全仓仅 3 处 + 导入）

| # | 调用点 | type | 走模型？ | 细节 |
|---|---|---|---|---|
| 1 | `lifecycle/feedback.ts:161-175` `deriveFeedback` | `plan.linkType`（feedback/comment） | **是**（全仓唯一 `modelOf(kind).plan()` 分派点） | 见 §8.3 |
| 2 | `lifecycle/task-ops.ts:141-153,193-210` `addTask` forkOf 分支 | `forkKind`：显式 `feedback`/`fork`，**其余一律 `comment`** | 否 | `resolveForkRef` 规范化成 `'key:id'`（父不存在直接报错——链是拿来查的，虚链没意义）；发布时算好 `forkRound = nextRound(父round)`（以前不带 round，链上第二轮显示 1 楼）；插完事务内 `addLink(src=新rowId, dst=父rowId)` |
| 3 | `lifecycle/task-view.ts:88-172` `relocateTask` | **`move`**（硬编码） | 否 | 见下 |
| 4 | `core/db/import-json/links.ts:34-72` `importLinksAndDeps` | 原值写入 | 否 | **不做类型判定**（core 不依赖 shared）：CHECK 拒收时退回 feedback 重试一次并记 warning——旧行为静默压成 feedback 会把 fork 吞掉 |

**`cloneTask` 不写边**（task-ops.ts:437-438 明写）：克隆只复制正文内容，「从哪来」无语义，不写 forkOf/forkKind。

`relocateTask`（搬队列 = 派生模型，绝不再 UPDATE seq/created_at）五步：

1. 目标队列 `insertTask`（round 用 `sameRound(父round)` 不变、正文/时间目标/consumedAt 等照搬、`moveFrom` 审计、跨队列 blockBy 只带 `'key:id'`）；
2. 源任务 `tombstoneAsCancelled`（原子守卫 `WHERE status NOT IN ('done','cancelled')`，done 保持 done）+ `updateTask({deletedAt, moveFrom})`（软删与去向，不是状态）；
3. `addLink(type:'move')`；
4. 跨队列引用改写：扫 `ext LIKE '%fromKey:oldSeq%'` 命中的行，把 blockBy 里的旧地址改写成新地址（先子串命中再精确过滤，不拖全文进内存）；
5. 队列顺序：源摘除、目标追加；双 topic bumpRevision。

### 8.2 「是否已有下一轮」的唯一 SQL（`repo/tasks.ts:22,131-136`）

```ts
const ROUND_KINDS_SQL = ROUND_LINK_KINDS.map((k) => `'${k}'`).join(',');   // 来自词表，非用户输入
// rowToTaskWithDeps 里一条聚合同时算两个数：
SELECT count(*) AS n,
       sum(CASE WHEN type IN (${ROUND_KINDS_SQL}) THEN 1 ELSE 0 END) AS rounds
  FROM task_links WHERE dst_id = :id
// → task.childCount（#144：>0 反馈入口收起）、task.childRoundCount（#172：>0 本条不是链尖）
```

判据由**数据表达**而不是每处查询重复 `type='feedback'`；新增/移除计轮类型只改词表（改模型的 `countsRound`），不必回来找这行 SQL。

两个判据一致性的**结构性保证**（决策文档 §L2）：`AcceptFeedback` 是唯一同时 `parentAction='supersede'` 且 `countsRound=true` 的模型——其余三个都不写 `superseded_by`、都不计轮。

### 8.3 `deriveFeedback`（`lifecycle/feedback.ts:86-268`）—— 反馈域唯一写入口

CLI `localtask feedback`、`POST /api/localtasks/feedback`、任务页面板反馈/划选评论都汇到这里，差别只在 `kind`。流程：

1. **定位**：`resolveTaskKey` → 校验主题/任务存在且未软删；`parseFeedbackKind` 归一 kind。
2. **顺链走尖**（feedback.ts:113-135）：被 superseded 的 cancelled（`ext_superseded_by` 指着链尖）→ 循环跳到取代者直到没有后继（跨队列存 `"key:seq"`，游标带着 topic 一起走；guard 32 防脏环）。**反馈落在最新一代上，而不是让死记录复活**。手动作废（无 superseder）→ 拒绝：「要继续做请新建任务」。
3. **取模型出计划**：`parentRound = roundOfReopenCount(task.reopenCount)`（**别再靠正文里数 callout 反推**——正文只留当前轮，数不出来）；`titleOfBody` 提取原题（`docTitleFromMd` 口径，首行 `# 标题` 优先，退到首个非空行）；`modelOf(kind).plan({...})`。
4. **正文规整口径**：显式 `text` 走 `normalizeText`（#197：正文无 frontmatter，归属在关联里）；反馈路径保留模型给出的尾换行，**不二次裁剪**。
5. **落点**：默认同主题（链尖所在主题）；带 `moveTo.cwd` 直接派生到目标主题（派生不需要先建后搬），`movedFrom` 记旧地址。
6. **单事务落盘**（feedback.ts:194-250）：
   - `ensureTopic(hostKey)` → `insertTask`（round=`plan.round`、status pending 立即可领、timegoal 跟活走、blockBy 同队列保留本地 seq / 跨队列只带含 `:` 的绝对引用）；
   - `addLink(src=新rowId, dst=父rowId, type=plan.linkType)`——task_links 是链的唯一来源（history[] 下线）；
   - `plan.parentAction === 'supersede'` → `tombstoneAsCancelled(父, { supersededBy: hostKey===srcKey ? seq : "hostKey:seq" })`（**必须带绝对地址**：光写 seq 会被顺链逻辑按源主题解析到同号的另一条任务）；
   - 双 topic `bumpRevision` + `mutateOrder` 把新任务追加到队尾。
7. **回执**：`{ status:'ok', feedbacked:true, id, parentId, before:{status,consumedAt,completedAt,roundSummary}, kind, moved, movedFrom, task }`——`before` 是面板「验收反馈」展示上一轮状态的来源。

调用链：`actions/localtask-feedback.ts`（zod 契约 + `POST /api/localtasks/feedback`）→ `lifecycle/update.ts feedbackTask` → `service.feedbackTask` → `task-lifecycle.ts:56` 一行转发 → `deriveFeedback`。前端入口 `web/frontend/page/dir/task-feedback.ts`：

- **验收反馈** `spawnFeedbackTask` → `postFeedback({kind:'feedback', feedback, feedbackHeading:FEEDBACK_HEADING, feedbackBold:true})`——**服务端拼正文**（在盘上最新正文上追加轮次 callout；客户端拼装在「旧任务已被取代」时会把反馈挂到死节点上）；
- **划选评论** `submitCommentInPlace` → `serverCompose = !dirty && !inserts && 无附件` 时同样服务端拼；否则（客户端有服务端看不到的未保存编辑/附件/插入片段）客户端 `buildReopenText(PLAIN_FEEDBACK_HEADING)` 拼好后作为 `text` 传入——这是 §11 边界清单里明确保留的唯一客户端拼装分支。

### 8.4 读取方全景

| 读取方 | 用的 API | 说明 |
|---|---|---|
| `repo/links.ts` `addLink` | `LINK_TYPES = [...LINK_KINDS]` | 写前校验（类型非法/自派生/父不存在给可读报错；schema 兜底） |
| `repo/links.ts` `chainOf(taskId)` | 递归 CTE ×2 | 祖先（到根，depth 1=直接来源）+ 全部后代，一次各一条查询；**防环**（`dst_id <> :id` / `src_id <> :id`，手工脏数据可造 A→B→A）+ **限深 64**；祖先按 depth、后代按 depth+seq |
| `repo/links.ts` `childLinks` / `childrenCount` / `hasParent` / `parentLink` | 走两个索引 | 列表页「这条派生了几个」、一父判定 |
| `lifecycle/task-view.ts` `normalizeTask` | `childCount`/`childRoundCount`/`round` | 视图层字段（§8.2）；`round = roundOfReopenCount(reopenCount)` |
| `lifecycle/task-view.ts` `taskChain` | `chainOf` + `childLinks` | 出站 `nodes`（平铺，根→…→自己→…→叶，自己是"当前尖"）+ **`tree`**（结构真相：祖先**正序**逐层外包——倒序会把父包成根、整棵树上下颠倒，#245 修的既有 bug）+ `ancestors`/`children` 旧字段形状（面板兼容）+ `derivedFrom`（CLI 用） |
| `lifecycle/task-view.ts` `chainLite` | `isLinkKind` | `forkKind` **不翻译也不吞值**：v23 之前只放行 reopen/comment，导致 fork/move 节点链图显示裸串；脏值仍过滤 |
| `lifecycle/task-view.ts` `chainBrief` | `chainOf` 只读一跳 | 交付侧轮次上下文（§10） |
| CLI `ui/action-render.ts:85` `renderChain` | `KIND_TAG = { origin:'起点', current:'当前', ...LINK_LABEL }` | `origin`/`current` 是**渲染态**不是 task_links.type，故单列；树状缩进渲染（`│ ` 重复）优先，无 tree 退回平铺 |
| 面板 `page/chain/index.tsx` | `linkLabelOf` | 右栏缩进树（§10） |

---

## 9. Schema 演化史（为什么长成今天这样）

SQLite 不能 ALTER CHECK → 每次 type 词表变化都走 **12-step 重建**（建 `task_links_new` → 拷数据 → DROP 旧表 → RENAME → 重建两个索引）：

| 版本 | 变化 | 为什么 |
|---|---|---|
| v1 | 建表：`CHECK IN ('comment','feedback','feedback')` + `note` 列 | 初版三分：评论派生 / 重开 / 完成回调反馈。设计即定调：一父约束（树）、方向新→旧、依附全局 tasks.id（搬队列不断链）、递归 CTE 查链不需要单独结构 |
| v14 | 扩 `'fork'`（#177） | 任务链四类节点可区分 |
| v17 | 重建（id 迁移期顺带重建，词表未变） | 任务 id 依附全局主键的改造 |
| v23 | 扩 `'move'` + 数据回填 `v23-data.ts` | **「reopen」一个字符串被两件事写入**：反馈派生 vs 搬队列派生。共用 type 让三个判据互相矛盾：childRoundCount 把搬队列算成一轮反馈；`ext_superseded_by` 为空 → 顺链走尖不认它；`LINK_LABEL['reopen']='反馈'` → 搬队列节点标成「反馈」。回填按「双向都带 ext_move_from + 旧任务无 ext_superseded_by」识别，**不依赖 note 文本**（自由文本不可作判据） |
| v24 | 删 `'feedback'` 别名（`UPDATE ... SET type='reopen'` 后收紧 CHECK） | feedback 与 reopen 语义从第一天就是同一件事，两路并成 `localtask.reopen` 后零写入方、存量实测 0 行。因 `ux_task_links_parent` 对 src_id 唯一，改写不会撞主键 |
| v25 | **删 `note` 列** | 同一份反馈出现三份：① 子任务正文（权威）② 父行 `tasks.feedback`（总结，另一物）③ 边上 note（**零读取方**：CLI chain 不打印、面板只读 type、交付不读）。没有读取方的副本只会与正文漂移。删列让「反馈文本只有一个位置」成为 schema 级事实。真实库迁移后 354 条边（331 feedback / 11 move / 8 comment / 4 fork）一条不少 |

---

## 10. L3/L4：轮次换算与呈现

### 10.1 轮次唯一实现（`src/core/db/task-round.ts`）

同一组换算曾在 8 处各写一遍、两种写法（`+1` 与 `+1+1`，读者要自己还原哪个 `+1` 是「父 round」）。现在：

| 函数 | 语义 |
|---|---|
| `roundOfReopenCount(n)` | 对外形态 reopenCount → 库内 round（根=1，脏值按 1） |
| `reopenCountOfRound(r)` | 反向投影 |
| `nextRound(parentRound)` | **下一轮**：feedback / fork / comment 派生用 |
| `sameRound(parentRound)` | **轮次不变**：搬队列用 |

模型侧 `roundDelta`（0|1）是它的声明式版本；`plan()` 里只做 `roundOf(parent) = parent + roundDelta`。函数名即语义，调用处不再出现 `+1 + 1`。

### 10.2 交付侧的 round 段：一跳展开 + kind 分支（2026-12-03 改）

背景：反馈派生的正文只写当前轮（§7.1），agent 看不到「上一轮做到哪」「原始需求是什么」。原设计只给两条命令自查，实测代价是**每次反馈多一次工具往返**。

- 数据：`lifecycle/task-view.ts:446` `chainBrief({id})`——round≤1 → null；一次递归 `chainOf` 取 ancestors，depth 1 = 直接父（给 id/round/标题/**roundSummary**）、depth 最大 = 根（只给 id/round/标题，要全文再自查）。O(1)：父正文本身只有「标题+它那轮反馈」两块，不随轮次增长。
- 注入：`claim/assemble.ts:56-61,174` 把它作为 seed `rounds`（`SEED_PROTECTED_KEYS` 含 'rounds'，用户模板不可覆盖）。
- 渲染：`promptplug/plugins/round.ts`（order 15 / get 链，tag `nx-kv.round`）。**一个段**，模板内按 `rounds.kind` 分支（feedback / comment / fork 措辞不同，move 不出段）；分支之后是与 kind 无关的共享段：任务树 + 直接来源任务原文。`rounds.parent` / `rounds.parent.summary` / `rounds.root` 任一缺失不留空标签（段结构见 `docs/decisions/2026-12-03-round-single-segment.md`）。

```
<nx-kv.round>
本轮是第 4 轮（由反馈派生）：正文只写这一轮要改什么，不是完整需求。
任务树：#1《…》 → #3《…》 → #4（本轮）
直接来源任务 #3 的完成总结：…
直接来源任务 #3（第 3 轮）正文原文（已内联，不用再查）：
—— 原文 · 开始 ——
…
—— 原文 · 结束 ——
</nx-kv.round>
```

- **为什么不用 md note 块把历轮显示在正文里**（决策文档 §8，三条缺一不可）：它是副本不是事实（要每轮重写、无人保证一致）；它是文本不是索引（失去可查询性）；它会抢注意力（`[!WARNING]` 醒目色块应该给「现在要改什么」）。

### 10.3 面板右栏「任务链」（`web/frontend/page/chain/index.tsx`）

三次删除一个入口（v25 同期）：页内 ack 定位轨（`AckRail`，新正文没有 callout 了）、任务链**弹窗**（`TaskChainModal`，弹窗盖住正文——看链的动机恰恰是一边看链一边看正文）、进程页 `chain-view.tsx`（弹窗的替代品，与右栏合一）。

- `component: 'chain'`，落点 `AREA.RIGHT`，进 `SINGLETON_PANELS`（同一时刻只有一个，切任务只换内容不新开）；必须在 `RIGHT_AREA_COMPONENTS` 里——否则主区换页 `clearMainPanels` 会把它当主区内容删掉（实测：点链上一个节点，面板消失）。
- 数据 `GET /api/localtasks/chain` → `tree`（§8.4）。渲染用**缩进树**（`ChainRow` 递归，层级由 `.mdw-chain-kids` 嵌套缩进表达，内联 paddingLeft 会与外层叠加）而不是 SVG 树图：右栏 16% 宽，横向树图必然左右滚。
- 节点点击 `app.openPage` **只换主区**，右栏不动。链根的边类型是后端补的 `origin` 伪类型 → 显示「起点」；`kind==='comment'` 的节点有 `is-comment` 样式。

---

## 11. 不变式与边界（明确不修的）

1. **客户端拼装仍存在一处**：`submitCommentInPlace` 在 `dirty || 附件 || 插入` 时用 `shared/links/text.ts` 的原语客户端拼 `text`。不是重复实现——差异在 **base 来源**（客户端有服务端看不到的未保存内容）；服务端可算的路径一律走 `postFeedback`。
2. **fork 的 round 是 +1**：`round` 定义为「链上第几楼」，不是「第几轮反馈」。
3. **两份渲染不合并**（CLI ANSI 树 / 面板 DOM 树）：输出载体不同，共享 `LINK_LABEL` 词表已足够。
4. **旧段名正文不追溯改写**：`## 上一轮完成总结` 形态的存量正文原样保留；`ReopenFeedback.buildBody` 的自定义 heading 分支就是为这类历史形状不当场变形。
5. **`note` 不补回**：「这一轮的意见」读子任务正文、「上一轮的总结」读父行 `tasks.feedback`、「被谁取代」读 `ext_superseded_by`——三个问题各有归属，**边只记拓扑**。

另有一条架构级红线：`modelOf(kind).plan()` 的分派点**只此一家**；给 fork/move 补 `SubmitModel` 中间层、或给它们接 `plan()` 的调用方，都要等「提交侧需要派生正文」那天再说（决策文档 §9 明文：不要因为「它们没被调用」就加容器）。

---

## 12. 测试地图

| 测试 | 锁什么 |
|---|---|
| `tests/unit/feedback-kinds.test.mjs` | 六锁：①反馈域只有 feedback/comment；②feedback 取代+计轮 / comment 保留+不计；③**`LINK_KINDS` 与最新迁移脚本的 CHECK 双向逐值相等**（运行时从 `src/core/db/migrations/` 找版本号最大且含 `CREATE TABLE task_links_new` 的脚本抽 CHECK）；④`feedback` 彻底不可识别；⑤`ROUND_LINK_KINDS` 只有 feedback；⑥`parseFeedbackKind` 未知值一律 feedback |
| `tests/unit/feedback-text.test.mjs` | 正文原语 / callout / 重排 |
| `tests/unit/localtask-feedback.test.mjs` | deriveFeedback 全流程（顺链走尖、父处置、回执） |
| `tests/unit/localtask-chain.test.mjs` | taskChain / chainOf（树、防环） |
| `tests/unit/localtask-fork.test.mjs` / `localtask-gfork.test.mjs` | fork 派生（同主题/跨主题） |
| `tests/unit/localtask-move-link.test.mjs` | relocateTask 写 move 边、round 不变 |
| `tests/unit/link-note-doc.test.mjs` | v25 无 note 后的文档/行为一致性 |
| `tests/unit/db-migrate-v23/-v24/-sample.test.mjs` | 迁移路径（sample 期望含 `24->25`） |

---

## 13. 修改指引速查

| 想做什么 | 改哪里 |
|---|---|
| 改某种反馈的行为（正文/轮次/父处置） | 对应子类（`feedback.ts` / `comment.ts`），**不改** `deriveFeedback` |
| 加一种派生边 | 新子类文件 → `LINK_MODELS` 加实例 → 迁移放宽 CHECK（§5） |
| 加/改「计不计轮」 | 子类的 `countsRound`（`ROUND_LINK_KINDS` 与 SQL 自动跟随） |
| 改标签/链显示名 | 子类的 `label`（`LINK_LABEL` 自动跟随，渲染层零改动） |
| 改反馈轮正文形态 | `primitives.ts` 的 `feedbackRoundBody`（注意与 round 段/交付重排的口径联动） |
| 改交付时历史折叠方式 | `text.ts` 的 `reorderRoundsForDelivery` + `plugins/rounds.ts` 模板 |
| 动 CHECK 词表 | 必须走 12-step 迁移重建 + 同步 `kinds.ts`（测试会双向比对拦住漏改） |

---

## 14. 附：关键调用关系图

```
前端任务页 task-feedback.ts
  ├─ spawnFeedbackTask ──→ POST /api/localtasks/feedback {kind:'feedback'} ─┐
  └─ submitCommentInPlace ─→ 同上 {kind:'comment', text?}               │
CLI localtask feedback ─→ actions/localtask-feedback.ts ─→ update.ts        │
                                                          ↓             ↓
                                        lifecycle/feedback.ts deriveFeedback
                                          1. 顺链走尖（ext_superseded_by）
                                          2. modelOf(kind).plan()   ← shared/links 唯一分派点
                                          3. tx: insertTask + addLink + tombstoneAsCancelled + order
                                                          │
                     ┌───────────────────────────────────┼──────────────────────────┐
              addTask forkOf 分支                relocateTask                 import-json
              (type: feedback/fork/comment)        (type: move)                 (原值+CHECK 兜底)
                     └───────────────────────────────────┴──────────────────────────┘
                                                          │
                                              infra/repo/links.ts addLink
                                                          │
        读取：childRoundCount(tasks.ts SQL) · chainOf(递归CTE) · taskChain/chainBrief(task-view)
                                                          │
                     ┌────────────────────┬───────────────┴───────────┐
                CLI renderChain      面板右栏 chain/index.tsx    交付 round 段(round.ts)
                (KIND_TAG+LINK_LABEL)   (linkLabelOf, tree)      (chainBrief 一跳展开)
```

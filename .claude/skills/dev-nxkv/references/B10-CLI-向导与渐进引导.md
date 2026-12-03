# B10 · 知识 · CLI 向导（渐进式引导）

> 被 `A03-加或改命令与业务规则.md` 引用：命令多了以后人记不住参数；向导由**入参声明**驱动，
> 加命令不用另写引导代码。

## 这是什么

`nx-kv <命令> --wizard`（等价写法 `nx-kv wizard <命令>`）：
解析已有参数 → 只问缺的 → 回看/修改 → 确认 → 生成可复跑命令 → 执行。

## 分层

| 层 | 文件 | 职责 |
|---|---|---|
| 声明 | `src/modules/<id>/actions/<x>.ts` | zod 入参声明 = 问题来源（`.describe()` 就是提问说明） |
| 扫描 | `src/runtime/args.ts` | token 扫描 + 字段映射（cli.ts 与向导共用一份，不分叉） |
| 计划 | `src/runtime/wizard/plan.ts` | 纯函数：问什么、缺什么、怎么校验 |
| 渲染 | `src/runtime/wizard/render.ts` | 回看面板 + 可复跑命令 |
| 交互 | `src/runtime/wizard/prompts.ts` | @clack/prompts 适配（可注入 io，测试用真库） |
| 编排 | `src/runtime/wizard/index.ts` | 流程：问 → 回看 → 确认 → 出 token |
| 接线 | `src/runtime/cli.ts` | `--wizard` 全局 flag / `wizard` 前缀；执行仍走正常通道 |

## 命令自己要开口：`wizard` 提示

zod 表达不了「不给就报错，但有替代路径」——`localtask add` 的正文 `text` 是 optional
（`--file` 是替代），可一个都不给就报错。向导默认只问必填字段，于是这条最常用的命令
反而没有向导。命令可以在 `@action` 里显式开口：

```ts
@action({
  wizard: { ask: ['text'], skipIfProvided: ['file'] },
})
```

| 字段 | 意思 |
|---|---|
| `ask` | 即使不是必填也要问的字段 |
| `skipIfProvided` | 给了其中任一个，就不问 `ask` 里的字段 |

## 用法

```powershell
node bin/kv.mjs board get --wizard
node bin/kv.mjs help
```

- 非交互环境（stdin 不是 TTY）**不提问**，直接报缺哪些参数——agent 不会被挂死。
  但**参数齐备**的命令（如 `health`）照跑不误：没问什么就不该拦。
- `--wizard` 与 `--json` 互斥：向导要终端，结构化输出请直接传参。
- 生成的命令与实际执行的 token 是**同一份**：向导只负责把参数凑齐，校验与渲染一处都不重写。
- 确认那一步有四个选项：执行 / 修改某项 / **只看命令（打印不执行，dry-run 等价物）** / 取消。

## 改动的落点

| 想改什么 | 改哪 |
|---|---|
| 提问文案 | action 的 `.describe()`（`shortHint` 会截成一句） |
| 问哪些字段 | `src/runtime/wizard/plan.ts` 的 `questionsFor`（默认：必填且没给的） |
| 命令点名要问别的字段 | action 的 `wizard` 提示（见上） |
| 枚举候选 / 布尔问法 | `src/runtime/wizard/plan.ts` 的 `optionsOf`、`src/runtime/wizard/index.ts` 的 `askField` |
| 回看面板样式 | `src/runtime/wizard/render.ts` 的 `renderReview` |
| 命令串拼法 | `src/runtime/wizard/render.ts` 的 `buildTokens` / `quoteArg` |
| 交互控件 | `src/runtime/wizard/prompts.ts`（text / select / confirm） |

> `buildTokens` 的约束：**拼出来的 token 要能被同一个解析器解回同样的值**。
> 值以 `--` 开头时 flag 值写成 `--name=value`，位置参数用 `--` 分隔挡住；
> 可选位置参数缺失而后面有值时**直接报错**（位置不能跳过，命令表达不了那个组合）。
>
> `quoteArg` 只给「安全集」外的字符加引号——`&` `;` `>` `*` `$` 这些 shell 元字符
> 不加引号会让粘过去的命令跑出别的意思；中文不是元字符，不加引号。

## 自检

```powershell
node --import tsx --test tests/unit/wizard-plan.test.mjs
node --import tsx --test tests/unit/wizard-render.test.mjs
node --import tsx --test tests/unit/wizard-flow.test.mjs
node --import tsx --test tests/unit/wizard-clack.test.mjs
node --import tsx --test tests/unit/wizard-cli.test.mjs
pnpm run test:wizard
```

## 定位代码

```powershell
grep -rn "questionsFor\|optionsOf" src/runtime/wizard/
grep -rn "makeClackPrompts\|clackPrompts" src/runtime/wizard/
grep -rn "runWizard\|viaWizard" src/runtime/cli.ts
```

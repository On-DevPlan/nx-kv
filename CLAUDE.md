# nx-kv

本机任务队列（localtask）+ 文档库（ref）+ 仓库登记的 CLI 与 Web 面板。CLI 与面板同源同构，面板上的每个按钮底层都是同一条 CLI 命令。
数据全在本机 SQLite（`~/.nx-kv/nxkv.db`，schema 版本见 `src/core/db/version.ts`），无后端、无登录。

改本仓库前先读 `.claude/skills/dev-nxkv/`：A 序列照着做，B 序列查知识（命令 / 契约 / 门禁 / 前端地图都在那里）。

## 常用命令

```bash
pnpm dev            # vite :5181 + 后端 :7877（/api 自动代理）
pnpm gen            # 改完 action 声明必须跑（重新生成契约与插件清单）
pnpm lint           # eslint + TDZ + schema 决策 + 行数 + skill 骨架，五道合一
pnpm typecheck      # gen + tsc -b（node / web 两套，strict）
pnpm test:unit      # tests/unit/*.test.mjs
pnpm test:smoke     # 假后端 + 临时配置
pnpm test           # lint + typecheck + build + smoke + unit（交付以它为准）
node bin/kv.mjs routes   # 命令 ↔ 路由对照；help --json 是命令表
```

## 分层边界（eslint 强制，越界直接报错）

| 目录 | 职责 | 禁止 |
|---|---|---|
| `src/core/` | 最底层：db、附件仓、编排 | 不得依赖 modules / runtime / web / shared |
| `src/modules/<id>/` | 功能域；`actions/` `service` `repo` 分层 | 模块之间不得互依，共享逻辑下沉 core |
| `src/runtime/` | CLI / serve / HTTP 装配层 | 模块只能依赖它的类型 / 装饰器 / 容器层，装配层反向依赖会成环 |
| `src/shared/` | 同构纯函数 | 除同目录相对引用外不得依赖任何东西 |
| `src/web/frontend/` | React 面板 | 不得 import `modules/` `runtime/` `core/`，只经 HTTP 取数，收口到 `page/<name>/api.ts` |
| `packages/plugin-sdk/` | 插件通用契约 | 只放跨插件通用契约，不放业务 |

## 硬规则

1. **全仓 TypeScript**：源码只有 `.ts` / `.tsx`，import 路径保留 `.js` / `.jsx` 后缀。
2. **一个 action 一个文件**：`src/modules/<id>/actions/<cli首词>-<动词>.ts`，`@action` + zod 内联 + 方法名 `run`；改完跑 `pnpm gen` 并**重启 serve**。
3. **schema 只加不改**：新迁移 `vN+1.sql`（已发布快照不可变）+ `DIRECT_EDGES` 登记边 + 每张 `CREATE/DROP TABLE` 前一行 `-- @decision docs/decisions/<文件>.md` 且文件真实存在。
4. **前端只走 HTTP**：跨端共享的纯函数放 `src/shared/`；页面不裸调 `api()`。
5. **测试不碰真实库**：一律用 `tests/support/test-store.mjs` 的临时库；确要动真实库先 `node bin/kv.mjs system backup`。
6. **单文件 ≤ 500 行**：超限先拆文件，不加 registry 豁免（`scripts/line-lint-registry.json` 只许降不许升）。

## 注释风格：精简，不堆

注释是给「读代码的人省时间」的，不是给代码复述一遍。

- **只写不显然的东西**：为什么这么写、有什么坑、为什么不选另一种。
- **不写代码已经说清的**：函数名、类型签名、明显的控制流一律不加注释；逐行翻译代码等于没写。
- **不写演变史**：改动历史、设计取舍、"以前是怎么做的"移到 `docs/decisions/<日期>-<主题>.md`，代码里最多留一句指路。
- **不重复**：同一件事已在别处说明（README、skill、决策文档），此处不抄一遍。
- **长度**：文件头注释只在有全局约束时写；单个注释块不超过 3 行；能一行说清就一行。
- **自检**：加注释前问一句——删掉这行，有人会踩坑吗？不会就删。

代码本身能表达的就交给代码：好名字 > 注释。

## 交付

- 收尾跑 `pnpm lint && pnpm typecheck && pnpm test`，贴真实输出，不写"应该没问题"。
- 面板改动必须实测：隔离环境（`NX_KV_HOME` 指到 `temp/` 下）+ 临时端口 + Playwright，URL 带 `?cb=1` 绕缓存，改 action 后重启 serve。绝不碰用户真实队列。
- 提交用 Conventional Commits（`feat(scope):` / `fix(scope):` / `docs(scope):`），正文用中文写「为什么」。
- 并行会话可能在改同一批文件：**只 `git add` 本次自己改的文件**，不要 `git add -A`。
- 推送显式写远端：`git push origin main`（全局 `remote.pushDefault` 指向不存在的 upstream，裸 push 必败）。
- 发版（版本号 / CHANGELOG / 契约 / tag / CI）走 `dev-nxkv` 的 `A07-发版.md`，不要混在功能提交里做。

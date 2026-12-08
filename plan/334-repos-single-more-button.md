# 334 · 仓库管理页组模式双「更多」修复

## 问题

`#/repos` 切到组分支后出现两个「更多」触发器，堆在页面右上角，反逻辑：

1. 头部 `ToolActsBar kind="repos"` 的「更多 ▾」（页面级：分组管理 / 参考仓库管理 / 导入导出）
2. 组分支信息条的 `RowMenu`「⋯」（组级：添加成员 / 导出 VSCode 工作区 / 刷新状态）

main / default 分支只有一个（头部）——#150 收敛过一次，但组级 ⋯ 留在信息条，切换即翻倍。

## 方案

合并成**一个**「更多 ▾」：ToolActsBar 新增 `contextItems` 可选 prop（上下文项钉在
「更多」菜单顶部，带分隔线，不参与编排持久化）；组分支信息条删除 RowMenu，
只留「文档 N →」主按钮。组模式下菜单 = 组动作在前 + 页面管理在后。

## TODO（完成即勾）

- [x] 定位双「更多」来源（index.tsx:350 头部 / index.tsx:386 RowMenu）
- [x] bar.tsx 加 contextItems prop + 菜单渲染 + 空态条件
- [x] index.tsx 传组动作 contextItems、删 RowMenu、修注释与 import
- [x] pnpm typecheck / lint / build
- [x] 隔离环境探针（temp/home-probe-334 + 7879 + headless CDP）：
  before 7/7 复现 headMore=1+barMore=1；after 16/16（组模式只 1 个页级「更多」、
  菜单 6 项且组动作在前、MemberPicker 与工作区导出均打开、零 pageerror）
- [x] 修复前 + 修复后截图 → `.tool/ui/334/{before,after}-*.png`
- [x] 回归测试 `components/tool-acts/bar.test.tsx`（4/4；vitest 全车道 83/83）
- [ ] 两个独立 sub agent 评审（10 分制量表 + 审美）→ 按扣分项改
- [ ] 注释按仓库规范收紧（去演变史）+ 评审扣分项修复
- [ ] 全量门禁 `pnpm test` 终跑
- [ ] 提交到新分支（不合并 main，等用户验收）
- [ ] timegoal check 每轮带证据；reached 后按 ack done

## 本轮记录

- R1（14:46）：实现 + 门禁 + 探针 + 截图 + 单测，check 记 reached:false（剩 32.5 分钟）

## 约束回顾

- 分支 `fix/334-repos-group-dual-more`，用户验收前不合并 main
- 槽位原型（slot-prototype.html）本次不涉及 → 总结里说明
- 探针放 temp/，绝不碰真实队列（7877 在跑，勿动其数据；build 会共用 src/web/public，属已知行为）

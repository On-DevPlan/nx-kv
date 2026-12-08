# 334 · 仓库管理页组模式双「更多」修复

## 问题

`#/repos` 切到组分支后出现两个「更多」触发器，堆在页面右上角，反逻辑：

1. 头部 `ToolActsBar kind="repos"` 的「更多 ▾」（页面级：分组管理 / 参考仓库管理 / 导入导出）
2. 组分支信息条的 `RowMenu`「⋯」（组级：添加成员 / 导出 VSCode 工作区 / 刷新状态）

main / default 分支只有一个（头部）——#150 收敛过一次，但组级 ⋯ 留在信息条，切换即翻倍。

## 方案

合并成**一个**「更多 ▾」：ToolActsBar 新增 `contextItems` / `contextLabel`
（上下文项钉在「更多」菜单顶部并带小标题，不参与编排持久化）；信息条删掉 RowMenu。
R2 按两份评审收敛为：组里高频的**添加成员 / 刷新状态**放信息条（与 main 同款按钮），
低频的**导出 VSCode 工作区**挂头部「更多」的「本组」区。

## TODO（完成即勾）

- [x] 定位双「更多」来源（index.tsx:350 头部 / index.tsx:386 RowMenu）
- [x] bar.tsx 加 contextItems / contextLabel prop + 菜单渲染 + 空态条件 + 复合 key
- [x] index.tsx：组动作按频率分流（信息条按钮 / 菜单上下文区）、删 RowMenu、注释收紧
- [x] style.css：`.ta-more-label`、`.ta-bar .btn.is-open`；icons.tsx：IconExport
- [x] pnpm typecheck / lint / build（index.tsx 571 行，与 main 持平）
- [x] 隔离探针：before 7/7 复现页级更多=2；after 21/21（1440×900：真实鼠标事件、页内全量计数、
  刷新状态点穿只发 1 次 refCheck、跨页 dir 展开态、零 pageerror）；1100×800 最终代码 19/19（未开 dir 段）
- [x] 修复前后截图 → `.tool/ui/334/{before,after}-*.png`
- [x] 回归测试 `components/tool-acts/bar.test.tsx` 9/9（含 task/doc kind 菜单原样、group 可访问名）
- [x] 两个独立 sub agent 评审（量表 7.0→8.5→9.0/10、审美 7/10）→ 扣分项已修
- [x] 全量门禁 `pnpm test`：R1、R2、最终代码（`c94fadd5`）均 exit 0（unit 1391/1391、vitest 88/88），
  输出尾段落 `temp/test-334-out.txt`
- [x] 提交到新分支（`618bfd8d` + `f0dfa680` + `c94fadd5`，不合并 main、不推远端，等用户验收）
- [ ] timegoal reached 后按 ack done

## 本轮记录

- R1（14:46）：实现 + 门禁 + 探针（7/7 → 16/16）+ 截图 + 单测，check reached:false
- R2（15:00）：按两份评审扣分项修（归属小标题、动作分流、图标语义与尺寸、展开态、
  复合 key、注释）；探针升级后 17/17；提交 618bfd8d；check reached:false（剩 18.1 分钟）
- R3（15:04）：复评 8.5/10；测试三态拆分、plan 回写 → 提交 f0dfa680；check reached:false
- R4（15:12）：复评剩余可修项——上下文区包成 `role="group"` + `aria-label`、测试头注释改口径、
  信息条注释去掉不准确的「右侧」；探针加跨页回归（dir 页展开态）后 21/21；提交 `c94fadd5`
- R5（15:20）：独立复评 9.0/10，无代码缺陷，扣分全在证据链与交接文档——门禁输出落盘、
  本文件补最终哈希与 21/21、before 记录的脚本漂移写明；窄窗口在最终代码上重跑 19/19

## 未采纳（附理由）

- 信息条动作区右对齐（`margin-left:auto`）：既有布局，与本 bug 无关，不搭车改
- 行级「更多」改纯图标：行级作用域，超出任务范围
- before 基线不可重跑：共享构建产物已含修复；且 `temp/probe-334-before.json` 出自**旧版探针脚本**
  （断言形状 `{headMore,barMore}`，现脚本 before 模式输出 `count=N`）——证据以该 JSON + `before-group.png` 为准

## 约束回顾

- 分支 `fix/334-repos-group-dual-more`，用户验收前不合并 main
- 槽位原型（slot-prototype.html）本次不涉及 → 总结里说明
- 探针放 temp/，绝不碰真实队列（7877 在跑，勿动其数据；build 会共用 src/web/public，属已知行为）
- 未探到的覆盖缺口：`default` 分支未单独跑（与 main 同一代码路径，`branchBoard` 为空）；
  窄窗口（1100×800）记录在重拍默认宽度截图时被覆盖，磁盘上只剩控制台结果 19/19

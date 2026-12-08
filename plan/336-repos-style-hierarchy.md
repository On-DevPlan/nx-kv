# 336 · 仓库管理页样式层次与展开状态感

## 问题（反馈第 2 轮）

用户看完 #334 后反馈：仓库 tab 切换与列表**无层次**、**无展开的状态感**。

修复前截图（`.tool/ui/336/before-*.png`）定位到三处根因：

1. **两张同高卡片上下叠**：分支信息条（main + 搜索 + 刷新状态）和区块切换条
   （仓库 5 / 参考仓库 3 / 文档 2）长得一样、上下堆着，「导航」和「上下文」读不出层级；
   选中 tab 只是一颗淡绿药丸，和右侧动作药丸同款。
2. **表内主次不分**：仓库名下面的完整路径折行成两行抢视觉；文档列 30% 只放
   「＋ 写项目介绍」；操作列 322px 被超约束的百分比列挤压，「更多」折到第二行；
   hover 色几乎不可见。
3. **展开折叠没有状态**：参考仓库 chips 的「+N / 收起」、「展开全部 N」都是纯文字虚线按钮，
   无箭头、无旋转、无 aria-expanded；「查看详情」也读不出「会打开什么东西」。

## 方案

- **工具行合并**：信息条 + 切换条合成一条 `rp-toolbar`——左「看哪块」（下划线式 tab，
  选中态压住工具行底边线）· 中「搜」· 右「做」（文档 N → / 添加成员 / 刷新状态）；
  组分支保留绿左边线。
- **分支选择器分层**：浮层分组小标题（总览 / 项目组 / 未归组）；触发器加浅底加重。
- **表内层次**：路径单行省略；列宽改超约束为正好放得下（操作列 352px 一行装下四颗按钮）；
  hover 用 `var(--soft)`；参考仓库表远程地址列 24%→18%。
- **展开状态感**：`+N / 展开全部` 变实线 chip + 旋转箭头 + `aria-expanded`；
  「查看详情」尾加右向 chevron。

## TODO（完成即勾）

- [x] 播种隔离库到真实密度（5 开发仓库 / 3 参考仓库 / 3 组 / 组级绑定），before 截图 7 张
- [x] index.tsx：branchbar + blocktabs 合并为 rp-toolbar；动作按钮类名 rp-toolbar-*
- [x] block-tabs.tsx / repos-branch.css：tab 改下划线式；清死样式（rp-block-side 等无引用）
- [x] branch-picker.tsx：浮层分组小标题（总览 / 项目组 / 未归组）；触发器加重
- [x] repo-table.tsx / ref-block.tsx：展开 chips 加 chevron + aria-expanded；DocsEntry 加右箭头
- [x] 列宽与行内层次 CSS（路径单行保尾截头、hover、操作列 352px、远程地址 18%）
- [x] pnpm typecheck / lint / build（全 exit 0）+ vitest 88/88
- [x] after 截图同机位 7 张 + 功能探针（工具行结构、tab 选中态、aria-expanded、
  #334 回归：页级更多=1、「本组」区仍在）——运行中
- [ ] 独立 sub agent 评审（量表）
- [ ] 提交到 `fix/334-repos-group-dual-more`（不合并 main、不推远端）
- [ ] timegoal reached 后 ack done

## 本轮记录

- R1（16:15）：方案与实现全部落地；三处根因各对应一组改动；过程中发现路径单行
  省略会把末段截掉（五行路径长得一样）→ 改用 direction:rtl 保尾截头

## 约束回顾

- 继续在 `fix/334-repos-group-dual-more` 分支（用户：仍然不合并到 main）
- #334 的结构不能回退：组里「文档 / 添加成员 / 刷新状态」仍是可见按钮，
  「导出 VSCode 工作区」仍在头部「更多 → 本组」
- `rp-bind-more / rp-bind-toggle` 被 ref-panel 共用：只改共享视觉（虚线→实线），箭头只加在 repos 两处
- 探针与截图放 temp/ 与 .tool/ui/336/，绝不碰真实队列（7877 在跑）

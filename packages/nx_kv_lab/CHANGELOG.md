# Changelog

## 0.1.0

- 首个版本：`NxKvServe`（连接）、`NxKvLabPage`（面板）、`NxKvHost`（宿主适配面）。
- 面板覆盖：队列树、任务列表、任务正文、新建 / 领取下一条 / 完成 / 反馈 / 编辑、契约对账。
- 自适应版式：宽度 ≥ 860 常驻侧栏，否则收进抽屉。
- 自带轻量 markdown 渲染；宿主可通过 `buildMarkdown` / `editMarkdown` 接管。

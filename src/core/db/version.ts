// schema 版本与 Node 版本下限（唯一权威）。
//
// 两个数字都只在这里出现，其它地方一律 import，避免「一处改了、另一处没改」——
// 这类漂移的表现是「库比程序新」的误判，很难看出来。

/**
 * 当前程序认识的 schema 版本（`PRAGMA user_version` 的期望值）。
 *
 * v2（2026-11-08）：新增 attachments / task_attach / ref_attach，删除 task_refs /
 * ref_relations；旧 manifest.json 与正文 fileId 引用在迁移阶段落库。
 *
 * v3（2026-11-09）：templates 加 scope（可见域 JSON 数组，默认 '["*"]'）与
 * origin_topic（创建来源主题，默认 ''）——存量行原地升为全局可见，零破坏。
 *
 * v4（2026-11-09）：参考仓库绑定从仓库级升到**组级**（group_refs）；组的成员仓库
 * 共享组上的参考仓库，不做继承/覆盖。旧 ext_linked 绑定由 v4-data.js 搬运。
 *
 * v5（2026-11-12）：attachments 重建，新增 kind='mdfile'（本地 md 文件指针）与
 * storage='external'；新增 abs_path / anchor_dir / missing_at / last_seen_at 四列
 * 与路径部分唯一索引。纯 DDL 迁移，无数据搬运。
 *
 * v6（2026-11-12）：refs 升级为「文档本体」——新增 rel（逻辑名，唯一）/ origin /
 * body_bytes；正文进 ref_bodies（1:1，CASCADE）；ref_attach 的 role 增 'source'
 * （外部 md 文件同步来源）。盘上 docs 树正文一次性入库，逐篇 sha256 回读比对。
 *
 * v7（2026-11-12）：refs 增加 desc（短描述）。ref 不再当实体文件，列表与提示词
 * 模板以 desc 作为快速定位标签；不新增任何路径 / 文件名字段。
 *
 * v8（2026-11-13）：删除 refs.rel。ref 的地址只有 id（DB 身份）与 locator（外部
 * 实际位置）；历史文档树路径在迁移时解析成显式 ref 绑定，运行时不再按路径找文档。
 * ref_bindings 增加 tag（原 docLinks 的分类标签）。
 */
// v9（2026-11-14）：tasks.status 新增 `plan`（不进队列的临时草稿态）；
//   SQLite 不能 ALTER CHECK，按 v5 的 12-step 模式重建 tasks 并快照/回填所有关系表。
// v10（2026-11-14）：attachments.kind 新增 `folder`（本地文件夹路径指针，
//   不复制目录内容）；同样按 v5 的 12-step 模式重建以扩 CHECK。
// v11（2026-11-15）：refs 增加 orphan_since（无任何 ref_bindings 的失绑起算时间）；
//   新增 ref_gc_log（孤儿到期清理的不可变留痕）。存量孤儿按升级时刻起算。
// v12（2026-11-16）：去掉「分类标签」概念——删 ref_bindings.tag 列。
//   关系描述文档的定位不走 tag：desc 就在 ref 上。
// v13（2026-11-17）：彻底删除「关系表上的业务 note」概念——4 张关系表 drop note 列。
//   关系表本身就表达多对多；文档描述走 ref.desc + 正文标题，参考仓库描述走绑定 ref 的文档。
// v14（2026-11-22）：task_links.type 扩 `fork`（任务链四类节点可区分）。
// v15（2026-11-23）：attachments.kind 新增 `repo`（参考仓库指针：#184 附件挂仓库，
//   字节留在原 checkout，交付时强制参考源码）；同样 12-step 重建扩 CHECK。
// v16（2026-11-24）：任务归属从正文 frontmatter 搬进库内列——tasks 加 repo_key，
//   topics.group_key 启用（组任务拆 (cwd, group_key) 独立队列），删哨兵仓库 #197。
// v17（2026-11-24）：归属规范成两条 topic 关联——tasks.repo_topic_id（必填，编号/领取按它）
//   + tasks.group_topic_id（可空，组归属）；丢弃 repo_key，组队列换成 group:<组key> 形态 #197。
// v18（2026-11-25）：恢复带待领任务的软删队列（幽灵队列——活任务挂软删队列任何 cwd
//   都领不到）；prune 的旧模型分支同步补 pending 守卫 #200。
// v19（2026-11-27）：内部插件宿主表（plugin_state / entry_visibility / legacy_data /
//   storage_migrations）；旧 templates 用户行暂存为 plugin_legacy_data。
// v20（2026-11-27）：删除 templates（内置任务模板由 packages/plugin-task-template 接管）；
//   v20-data 先补拷最后一刻用户行再 DROP。
// v21（2026-11-27）：plugin_entry_visibility 增加 is_default——每个 scope 可指定
//   「＋ 新建页」默认触发哪个插件列表项（缺省仍跟随插件声明）。
// v22（2026-11-30）：纯数据修复——回填 repos 行缺失的 ext.ext_legacy_id（本机主键）。
//   空主键来自队列目录的自动登记（ext 写成 '{}'），面板拿到 id='' 时「删除登记」
//   的请求路径退化成 /api/repos/，路由匹配不上 → 报「接口不存在」。
// v23（2026-12-01）：task_links.type 扩 `move`——搬队列不再冒充 `reopen`。两者共用
//   一个 type 时，「这条任务是否已有下一轮」有三个互相矛盾的判据：childRoundCount
//   按 reopen 入边计数（把搬队列算成一轮）、supersededBy 为空（不认它）、链标签显示
//   「反馈」。存量 reopen 边按「双向 ext_move_from + 无 ext_superseded_by」回填成 move。
// v24（2026-12-01）：task_links.type 删除历史别名 `feedback`（并入 `reopen`）。它与
//   reopen 本就是同一件事（对着已交付任务提意见、派生新一轮），只是 v14 之前两个入口
//   各写一个值；并路之后零写入方，却让每个读取方多背一句映射。存量 0 行，回填即合并。
// v25（2026-12-01）：task_links 删除 `note` 列。反馈正文已收口到子任务正文
//   （`# 标题 反馈第 N 轮` + 本轮反馈），边上那份是第三份副本，且零读取方
//   （CLI chain 不打印、面板只读 type、交付 rounds 段不读）。move 的
//   'moved to <key>' 属诊断字符串，归属真相在 ext_move_from 与目标队列。
// v26（2026-12-02）：新增块索引表 `body_blocks`——正文块的身份（16 hex block_id）
//   与内容指纹。**正文真相不变**（tasks.body / ref_bodies.body 仍是 markdown TEXT）：
//   块身份落旁路索引，保存正文时在同一事务里重算（旧索引 + 新正文 → reconcile，
//   LCS 精确配对 + 相似度携带），ID 跟内容走而不跟位置走。表是纯派生物：随时可从
//   正文重建，丢了只降级为「引文模糊锚」。用途：评论（划选反馈）能持久定位到
//   正文某块，而不是只留一段引文文本等人肉对位。分段/hash/reconcile 三份纯函数
//   住 src/shared/blocks/（前后端同源）；core 只做行 I/O（core 不 import shared）。
// v27（2026-12-03）：task_links.type 把 `reopen` 更名为 `feedback`，动作层同步
//   （`localtask feedback` / `POST /api/localtasks/feedback`）。对 v24 二选一的翻案：
//   feedback 才是这条边的自然名，动作名与词表一致。存量 reopen 行 UPDATE 归一后
//   12-step 重建扩 CHECK。对外 JSON 形态的 `reopenCount` 字段不改名（旧 store
//   兼容字段，与边词表是两个层面）。
// v28（2026-12-03）：`move` 退出 task_links 词表——搬队列改**原地换归属**
//   （advanceSeq 整行换 (repo_topic_id, seq)，rowid 不变），不派生、不写边。
//   task_links 回归纯谱系（feedback / comment / fork）：move 不是「一件活儿派生出
//   另一件活儿」，是属性变更；v23 给独立 type 只是让排除成为可能，没有消除排除本身。
//   历史回填：墓碑行的出入边重指到活行（链史连续），move 边删除，墓碑行保留
//   （旧地址 show 的「已搬到哪」指引靠 ext_move_from 继续工作）。
export const CURRENT_SCHEMA_VERSION = 28;

/**
 * 运行时最低 Node 版本。
 *
 * `node:sqlite` 22.5.0 起才有，且 22.5–22.12 要加 `--experimental-sqlite` 标志，
 * **22.13.0 起免标志** —— 所以下限只能定在 22.13.0。
 */
export const REQUIRED_NODE_VERSION = '22.13.0';

/** Node 版本检查结果。 */
export interface NodeVersionCheck {
  ok: boolean;
  version: string;
  message: string;
}

/**
 * 比较两个 `x.y.z` 版本串。
 * @returns {number} a<b 返回负数，相等 0，a>b 正数
 */
export function compareVersions(a: unknown, b: unknown): number {
  const pa = String(a || '0').split('.').map((n) => Number(n) || 0);
  const pb = String(b || '0').split('.').map((n) => Number(n) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * 检查当前（或给定）Node 版本是否够用。
 *
 * 为什么要在**业务代码 import 之前**检查：否则用户看到的是
 * `ERR_UNKNOWN_BUILTIN_MODULE: No such built-in module: node:sqlite` 加一段栈，
 * 完全指不出「你的 Node 太老」这个真因。
 *
 * @param {string} [version] 默认 `process.versions.node`
 * @returns {{ok: boolean, version: string, message: string}}
 */
export function checkNodeVersion(version: string = process.versions.node): NodeVersionCheck {
  const cur = String(version || '0.0.0');
  if (compareVersions(cur, REQUIRED_NODE_VERSION) >= 0) {
    return { ok: true, version: cur, message: '' };
  }
  return {
    ok: false,
    version: cur,
    message:
      `nx-kv 需要 Node >= ${REQUIRED_NODE_VERSION}（当前 ${cur}）。\n` +
      '原因：存储层使用 Node 内置 SQLite；22.13 起不再需要 --experimental-sqlite 标志。',
  };
}

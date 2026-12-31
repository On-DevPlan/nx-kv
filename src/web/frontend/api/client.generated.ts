// AUTO-GENERATED —— 由 scripts/gen-api-client.mjs（runtime/codegen.ts）生成，勿手改。
//
// 类型来自 zod schema（import type，zod 运行时不进浏览器包）；运行时校验在服务端
//（runtime/zod-bridge.ts，CLI 与 HTTP 共用同一份 schema）。传输层是手写的那一半：
// 调 createApiClient 时传入 api/client.ts 的 api() 即可。
// 重新生成：pnpm gen:api。新鲜度由 tests/unit/api-client.test.mjs 对账。

import type { z } from 'zod';
import type {
  SkillGetAction,
  SkillGroupsAction,
  SkillInstallAction,
  SkillListAction,
} from '../../../modules/bundled/actions/_manifest.generated.js';
import type {
  LocaltaskGetAction,
  LocaltaskPreviewAction,
} from '../../../modules/claim/actions/_manifest.generated.js';
import type {
  DocsAttachAction,
  DocsAttachmentsAction,
  DocsBindingsAction,
  DocsDetachAction,
  DocsGcAction,
  DocsGetAction,
  DocsIndexAction,
  DocsLinkAction,
  DocsListAction,
  DocsMainAction,
  DocsOrphansAction,
  DocsOrphansPurgeAction,
  DocsRefAddAction,
  DocsRefUnbindAction,
  DocsRemoveAction,
  DocsSetAction,
  RepoDocAddAction,
  RepoDocListAction,
  RepoDocRemoveAction,
  RepoKnowledgeAction,
} from '../../../modules/docs/actions/_manifest.generated.js';
import type {
  FileContentAction,
  FileGetAction,
  FileOpenPathAction,
  FileOrphansAction,
  FilePruneAction,
  FileUploadAction,
} from '../../../modules/file/actions/_manifest.generated.js';
import type {
  TimegoalCheckAction,
  TimegoalClearAction,
  TimegoalListAction,
  TimegoalLogAction,
  TimegoalPruneAction,
  TimegoalSetAction,
  TimegoalShowAction,
  TimegoalUpdateAction,
} from '../../../modules/goals/actions/_manifest.generated.js';
import type {
  LocaltaskAddAction,
  LocaltaskAttachAction,
  LocaltaskAttachNoteAction,
  LocaltaskAttachmentsAction,
  LocaltaskBlocksAction,
  LocaltaskBoardTasksAction,
  LocaltaskCancelAction,
  LocaltaskCancelManyAction,
  LocaltaskChainAction,
  LocaltaskCloneAction,
  LocaltaskCloseManyAction,
  LocaltaskConfigAction,
  LocaltaskDetachAction,
  LocaltaskDoneAction,
  LocaltaskEventsAction,
  LocaltaskFeedbackAction,
  LocaltaskForkAction,
  LocaltaskListAction,
  LocaltaskPendingAction,
  LocaltaskPlanAction,
  LocaltaskPresenceAction,
  LocaltaskPruneAction,
  LocaltaskRemoveAction,
  LocaltaskRemoveManyAction,
  LocaltaskReorderAction,
  LocaltaskSearchAction,
  LocaltaskShowAction,
  LocaltaskSyncQueuesAction,
  LocaltaskTaskRestoreAction,
  LocaltaskTasksAction,
  LocaltaskTimegoalLogAction,
  LocaltaskTopicAddAction,
  LocaltaskTopicRemoveAction,
  LocaltaskTopicRemoveManyAction,
  LocaltaskUpdateAction,
} from '../../../modules/localtask/actions/_manifest.generated.js';
import type {
  PluginBindAction,
  PluginCandidatesAction,
  PluginCheckAction,
  PluginContextAction,
  PluginEntriesAction,
  PluginFileAction,
  PluginGetTaskAction,
  PluginListAction,
  PluginRemoveAction,
  PluginRpcAction,
  PluginSetDefaultAction,
  PluginSetHookAction,
  PluginSetStateAction,
  PluginSetVisibilityAction,
  PluginTaskCreatedAction,
  PluginToolbarAction,
  PluginTreeAction,
  PluginUpdateAction,
  PluginVisibilityAction,
  PretaskDraftAction,
} from '../../../modules/plugin/actions/_manifest.generated.js';
import type {
  PromptRegistryAction,
  PromptTemplateActivateAction,
  PromptTemplateDeleteAction,
  PromptTemplateSaveAction,
} from '../../../modules/promptplug/actions/_manifest.generated.js';
import type {
  BoardAddAction,
  BoardAssignAction,
  BoardExportAction,
  BoardGetAction,
  BoardImportAction,
  BoardListAction,
  BoardNoteAction,
  BoardPrefixAction,
  BoardPruneAction,
  BoardRekeyAction,
  BoardRemoveAction,
  BoardUpdateAction,
  BoardWorkspaceAction,
  RepoAddAction,
  RepoBindAction,
  RepoBindTopicsAction,
  RepoCloneAction,
  RepoDetectAction,
  RepoDirsAction,
  RepoExportAction,
  RepoGetAction,
  RepoImportAction,
  RepoImportDiffAction,
  RepoKeyMigrateAction,
  RepoKeyRefreshAction,
  RepoKeySetAction,
  RepoListAction,
  RepoOpenAction,
  RepoRefAddAction,
  RepoRefCheckAction,
  RepoRefCloneAction,
  RepoRefNoteAction,
  RepoRefOfAction,
  RepoRefSyncAction,
  RepoRemoteAction,
  RepoRemoteCheckAction,
  RepoRemoteListAction,
  RepoRemotePickAction,
  RepoRemoveAction,
  RepoScanAction,
  RepoUpdateAction,
} from '../../../modules/repos/actions/_manifest.generated.js';
import type {
  SettingGetAction,
  SettingSetAction,
} from '../../../modules/setting/actions/_manifest.generated.js';
import type {
  BootstrapAction,
  ContractAction,
  HealthAction,
} from '../../../modules/system/actions/_manifest.generated.js';

/** 传输层契约（手写的那一半）：返回 data（错误信封由 api() 拆好，失败即 throw）。 */
export interface Transport {
  request(method: string, path: string, body?: unknown): Promise<unknown>;
}

export interface ApiClient {
/** 聚合上下文：版本 / 命令表 */
  bootstrap(): Promise<Awaited<ReturnType<InstanceType<typeof BootstrapAction>['run']>>>;
/** 契约快照：带 output 的 action + 指纹（端侧据此对账自己是不是旧契约） */
  contract(): Promise<Awaited<ReturnType<InstanceType<typeof ContractAction>['run']>>>;
/** 健康检查（纯本机） */
  health(): Promise<Awaited<ReturnType<InstanceType<typeof HealthAction>['run']>>>;
/** 读本机设置（附件自动下载、附件目录、参考仓库存储根） */
  get(): Promise<Awaited<ReturnType<InstanceType<typeof SettingGetAction>['run']>>>;
/** 改本机设置（只改传入项） */
  set(input?: z.input<InstanceType<typeof SettingSetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof SettingSetAction>['run']>>>;
/** 新建看板（主题容器） */
  add(input: z.input<InstanceType<typeof BoardAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardAddAction>['run']>>>;
/** 把仓库聚合进看板（可同时在多个看板；--remove 移出；--before 插位；仓库给 id / key / 路径） */
  assign(input: z.input<InstanceType<typeof BoardAssignAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardAssignAction>['run']>>>;
/** 导出看板 JSON（可回灌给 board import） */
  export(): Promise<Awaited<ReturnType<InstanceType<typeof BoardExportAction>['run']>>>;
/** 查看单个看板（含成员仓库与描述） */
  boardGet(input: z.input<InstanceType<typeof BoardGetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardGetAction>['run']>>>;
/** 导入看板 JSON（一个看板 = 一个主题；按 path/name 匹配已登记仓库） */
  import(input?: z.input<InstanceType<typeof BoardImportAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardImportAction>['run']>>>;
/** 看板清单：每个主题里有哪些仓库、各自的一句话描述 */
  list(): Promise<Awaited<ReturnType<InstanceType<typeof BoardListAction>['run']>>>;
/** 写/清组内描述：仓库在看板里的角色与配合关系（--note 留空 = 清除；仓库给 id / key / 绝对路径） */
  note(input: z.input<InstanceType<typeof BoardNoteAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardNoteAction>['run']>>>;
/** 按前缀归组：把名字以 <prefix> 开头的仓库一次性挂进看板（--board 给目标看板；不给就按前缀名自动建同名看板） */
  prefix(input: z.input<InstanceType<typeof BoardPrefixAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardPrefixAction>['run']>>>;
/** 清理占位成员：组里引用、本机没登记且没有远程地址的仓库（默认预览，--apply 落盘；带 remote 的加 --all 才清） */
  prune(input?: z.input<InstanceType<typeof BoardPruneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardPruneAction>['run']>>>;
/** 把组里的占位 key 重绑到本机仓库（关系改、登记不动；组内描述与文档绑定跟着搬） */
  rekey(input: z.input<InstanceType<typeof BoardRekeyAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardRekeyAction>['run']>>>;
/** 删看板（里面的仓库回到未分组，登记不动） */
  remove(input: z.input<InstanceType<typeof BoardRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardRemoveAction>['run']>>>;
/** 改看板名称 / 描述 */
  update(input: z.input<InstanceType<typeof BoardUpdateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardUpdateAction>['run']>>>;
/** 把组导出成 VSCode 工作区文件（.code-workspace）；--include-refs 连参考仓库一起导出 */
  workspace(input: z.input<InstanceType<typeof BoardWorkspaceAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof BoardWorkspaceAction>['run']>>>;
/** 登记一个仓库 */
  repoAdd(input: z.input<InstanceType<typeof RepoAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoAddAction>['run']>>>;
/** 把「未绑定」队列按路径前缀绑到真实仓库（先建 refs 再绑；默认预览，--apply 落盘） */
  bindTopics(input?: z.input<InstanceType<typeof RepoBindTopicsAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoBindTopicsAction>['run']>>>;
/** 绑定参考仓库到组或单个开发仓库（两类并存；--board 组级、--repo 仓库级；--remove 摘除） */
  bind(input: z.input<InstanceType<typeof RepoBindAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoBindAction>['run']>>>;
/** 按 remote 克隆并登记（--key 指定占位 key → 组里位置自动补齐） */
  clone(input: z.input<InstanceType<typeof RepoCloneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoCloneAction>['run']>>>;
/** 探测目录的 git remote（添加仓库前自动填充远程地址；只读） */
  detect(input: z.input<InstanceType<typeof RepoDetectAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoDetectAction>['run']>>>;
/** 列已登记仓库下某目录的子目录（只读；面包屑选子目录用） */
  dirs(input: z.input<InstanceType<typeof RepoDirsAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoDirsAction>['run']>>>;
/** 导出仓库布局 JSON（全局 key + 分组 + 参考关系；不含本地路径）；--zip 打包成 zip */
  repoExport(input?: z.input<InstanceType<typeof RepoExportAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoExportAction>['run']>>>;
/** 查看单个仓库的登记信息 */
  repoGet(input: z.input<InstanceType<typeof RepoGetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoGetAction>['run']>>>;
/** 导入前的差异检查：逐条给出 新增/有差异/一致/本地未拥有（零副作用） */
  diff(input?: z.input<InstanceType<typeof RepoImportDiffAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoImportDiffAction>['run']>>>;
/** 导入仓库布局（--strategy ours|overwrite|duplicate；--select 按 key 挑；--clone 选克隆范围） */
  repoImport(input?: z.input<InstanceType<typeof RepoImportAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoImportAction>['run']>>>;
/** 把内部关系（看板成员/绑定）从随机 id 改写成 key（幂等；--apply 落盘） */
  migrate(input?: z.input<InstanceType<typeof RepoKeyMigrateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoKeyMigrateAction>['run']>>>;
/** 刷新仓库 key：扫描 git remote（SSH 优先），提示可更新的 key/远程地址；--apply 落盘 */
  refresh(input?: z.input<InstanceType<typeof RepoKeyRefreshAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoKeyRefreshAction>['run']>>>;
/** 设置自定义 key（全局唯一，不跟随远程地址自动变）；--follow 恢复为跟随 remote */
  keySet(input: z.input<InstanceType<typeof RepoKeySetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoKeySetAction>['run']>>>;
/** 仓库清单（本地任务的主题会按路径匹配到这里，取它的上下文） */
  repoList(input?: z.input<InstanceType<typeof RepoListAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoListAction>['run']>>>;
/** 在系统文件管理器中打开 */
  open(input: z.input<InstanceType<typeof RepoOpenAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoOpenAction>['run']>>>;
/** 把一个已存在的 checkout 登记为参考仓库（不 clone；remote 缺省读 origin） */
  refAdd(input: z.input<InstanceType<typeof RepoRefAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRefAddAction>['run']>>>;
/** 检查参考仓库完整性：目录/.git/origin 一致性 + 组级/仓库级绑定死链（零副作用） */
  check(): Promise<Awaited<ReturnType<InstanceType<typeof RepoRefCheckAction>['run']>>>;
/** 克隆远程仓库为参考仓库（落到 gitRepoRoot，登记 + 可选绑定当前目录的开发仓库） */
  refClone(input: z.input<InstanceType<typeof RepoRefCloneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRefCloneAction>['run']>>>;
/** 写/清绑定描述：这个参考在该组/该仓库里参考什么（描述落成该参考仓库文档列表里的一篇文档，desc 由系统生成；--note 留空 = 清除那篇） */
  refNote(input: z.input<InstanceType<typeof RepoRefNoteAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRefNoteAction>['run']>>>;
/** 查参考仓库：--id 某仓库（缺省当前目录）看它直接绑的 + 所属组绑的，两类并列；--board 某组 看这个组绑定的（带绑定描述） */
  of(input?: z.input<InstanceType<typeof RepoRefOfAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRefOfAction>['run']>>>;
/** 同步参考仓库（git pull --ff-only；--all 同步全部） */
  sync(input?: z.input<InstanceType<typeof RepoRefSyncAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRefSyncAction>['run']>>>;
/** 检查 remote 是否存在（git ls-remote：存在 / 不存在 / 不可达，三种结论分清） */
  remoteCheck(input?: z.input<InstanceType<typeof RepoRemoteCheckAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRemoteCheckAction>['run']>>>;
/** 列出仓库的全部 remote 候选（git remote -v），标出当前采纳的那条 */
  remoteList(input?: z.input<InstanceType<typeof RepoRemoteListAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRemoteListAction>['run']>>>;
/** 人工指定采纳哪条 remote（key 随之重算；自定义 key 不动） */
  pick(input: z.input<InstanceType<typeof RepoRemotePickAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRemotePickAction>['run']>>>;
/** 登记/更新仓库的远程 git 地址（无 --url = 从目录 origin 读取存档并重算 key） */
  remote(input: z.input<InstanceType<typeof RepoRemoteAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRemoteAction>['run']>>>;
/** 移除登记（不动磁盘文件） */
  repoRemove(input: z.input<InstanceType<typeof RepoRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoRemoveAction>['run']>>>;
/** 扫描目录发现 git 仓库；--dry-run 只列出（发现模式，不登记） */
  scan(input?: z.input<InstanceType<typeof RepoScanAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoScanAction>['run']>>>;
/** 修改仓库路径 / 名称 / 备注 / 类型 / 远程地址 / key；--get-loop* 配置项目级「持续 get」（waitgoal：该项目 get 无任务时阻塞等人回填；指令文案在 设置 → 提示词模板 → 持续 get，仓库侧只有开关 + 分钟）。描述已改为文档，不再经这里改 */
  repoUpdate(input: z.input<InstanceType<typeof RepoUpdateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoUpdateAction>['run']>>>;
/** 给文档挂资源：--path / --fileId / --url / --task / --doc / --folder / --repo 之一；默认追加进正文，--no-embed 只挂附件区（不写正文） */
  attach(input: z.input<InstanceType<typeof DocsAttachAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsAttachAction>['run']>>>;
/** 这篇文档用了哪些资源（ref_attach：图片/文件/URL/内部 task、ref 引用） */
  attachments(input: z.input<InstanceType<typeof DocsAttachmentsAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsAttachmentsAction>['run']>>>;
/** 查文档归属（--ref <refId> 看这篇被谁引用；--host <repo> 只看仓库自己的文档；--group <组> 看组域文档集：组 → 组内仓库 → 成员仓库自己 → 组内参考仓库自己；hostKind 标宿主是开发仓库/参考仓库/组；position=0 为主篇） */
  bindings(input?: z.input<InstanceType<typeof DocsBindingsAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsBindingsAction>['run']>>>;
/** 解除文档与附件的关系（#189：只解除关联；清理走库级 GC，不在这里删资源） */
  detach(input: z.input<InstanceType<typeof DocsDetachAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsDetachAction>['run']>>>;
/** GC 没有正文的文档（默认只报数；--apply 真删，并清掉宿主里指向它们的主篇/文档集引用） */
  gc(input?: z.input<InstanceType<typeof DocsGcAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsGcAction>['run']>>>;
/** 读文档全文：ref:<refId>（或裸 refId）= 文档库条目；path:<绝对路径> = 外部（须在绑定闭包内） */
  docsGet(input: z.input<InstanceType<typeof DocsGetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsGetAction>['run']>>>;
/** 双链索引（docId + 文件名；前端点击 [[..]] 前拉一次；解析规则见 core/wikilink.js） */
  index(): Promise<Awaited<ReturnType<InstanceType<typeof DocsIndexAction>['run']>>>;
/** 维护组的附加文档列表（--ref <refId> | --path <外部路径>；--remove <序号> 移除；--before <序号> 插位；同 ref 重复添加 = 移位） */
  link(input: z.input<InstanceType<typeof DocsLinkAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsLinkAction>['run']>>>;
/** 文档树索引（自有 + 可选外部；零副作用，双链解析的数据源） */
  docsList(input?: z.input<InstanceType<typeof DocsListAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsListAction>['run']>>>;
/** 把某一篇设为主篇：原主篇退回附加篇（不丢归属），目标从附加篇摘出（不会出现两份） */
  main(input?: z.input<InstanceType<typeof DocsMainAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsMainAction>['run']>>>;
/** 孤儿到期清理（默认只预演；--apply 软删空正文到期孤儿，有正文的只列清单） */
  purge(input?: z.input<InstanceType<typeof DocsOrphansPurgeAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsOrphansPurgeAction>['run']>>>;
/** 列出无归属的孤儿文档（失绑时间 / 剩余天数 / 是否有正文；只读） */
  orphans(input?: z.input<InstanceType<typeof DocsOrphansAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsOrphansAction>['run']>>>;
/** 新建文档条目（desc + 归属；正文为空、直接可编辑；不创建任何文件） */
  refAdd2(input?: z.input<InstanceType<typeof DocsRefAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsRefAddAction>['run']>>>;
/** 删除自有文档（外部绑定不可删） */
  docsRemove(input: z.input<InstanceType<typeof DocsRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsRemoveAction>['run']>>>;
/** 写文档正文 / 描述（面板保存走这里；ref 是 DB 实体，--ref 可给 refId；只给 --desc 时不动正文） */
  docsSet(input: z.input<InstanceType<typeof DocsSetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsSetAction>['run']>>>;
/** 解绑直接 ref 的归属（不删文档；没有归属后回到 orphan） */
  unbind(input: z.input<InstanceType<typeof DocsRefUnbindAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof DocsRefUnbindAction>['run']>>>;
/** 给项目加一篇介绍文档：--ref <refId> | --path <外部绝对路径>（同 ref 重复添加 = 移到末尾） */
  docAdd(input: z.input<InstanceType<typeof RepoDocAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoDocAddAction>['run']>>>;
/** 列出项目的介绍文档集（主篇 + 其余各篇，refId + desc） */
  docList(input: z.input<InstanceType<typeof RepoDocListAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoDocListAction>['run']>>>;
/** 从项目的介绍文档集里摘掉一篇（--index 从 1 起，1 = 主篇） */
  docRemove(input: z.input<InstanceType<typeof RepoDocRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoDocRemoveAction>['run']>>>;
/** 取仓库完整知识：项目介绍 + 所属组（介绍/组内描述/绑定文档）+ 参考仓库（--md 拼成单篇 markdown；缺省当前目录） */
  knowledge(input?: z.input<InstanceType<typeof RepoKnowledgeAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof RepoKnowledgeAction>['run']>>>;
/** 向某主题（工作目录）的队列回填一条任务（正文可多行 markdown；--file <文件|-> 从文件/标准输入读，长文本不必靠引号硬拼；有阻塞中的 get（--timeout）在等则即时投递，否则排队）；--duration 给任务带时间目标（领取即计时，完成前必须 check）；--board/--project 让任务落库归属（组队列 + 仓库队列两条 topic 关联，正文不写任何头），并落进该项目的队列 */
  localtaskAdd(input?: z.input<InstanceType<typeof LocaltaskAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskAddAction>['run']>>>;
/** 改一条附件绑定的说明（desc）：--attachment <资源 id> --note <说明>（只动说明，角色/位置不变） */
  attachNote(input: z.input<InstanceType<typeof LocaltaskAttachNoteAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskAttachNoteAction>['run']>>>;
/** 给任务挂附件：--path 存本机附件仓 / --fileId 引用已有附件 / --url / --task（同主题任务）/ --ref（文档）/ --folder（本地文件夹路径）/ --repo（已登记仓库）；默认嵌进正文，--no-embed 只挂到附件区（不写正文），--ref 加 --inline 文档进原文（交付带全文） */
  localtaskAttach(input: z.input<InstanceType<typeof LocaltaskAttachAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskAttachAction>['run']>>>;
/** 列出某条任务引用的附件（正文里的 ![名](fileId) 嵌入），以及本地是否已有（给 agent 直接读本地文件） */
  localtaskAttachments(input: z.input<InstanceType<typeof LocaltaskAttachmentsAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskAttachmentsAction>['run']>>>;
/** 读一条任务正文的块索引（blockId/指纹/摘要）：评论「定位」跳转与 PM 编辑器挂载 savedIndex 用 */
  blocks(input: z.input<InstanceType<typeof LocaltaskBlocksAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskBlocksAction>['run']>>>;
/** 全部项目组的本组任务（端侧组页 / 侧栏徽标一次拿全）：按库内组队列关联（tasks.group_topic_id）聚合，带归属项目 */
  boardtasks(input?: z.input<InstanceType<typeof LocaltaskBoardTasksAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskBoardTasksAction>['run']>>>;
/** 批量取消待领取任务（按 --ids，定位到 --cwd 主题或 --key）：只处理 pending，已领取/已完成/已取消跳过；取消为终态，原文留档 */
  cancelMany(input: z.input<InstanceType<typeof LocaltaskCancelManyAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskCancelManyAction>['run']>>>;
/** 关闭某主题的等待：阻塞中的 get（--timeout）立即收尾（与超时同一出口，带 cancelled 标记；不删主题与任务） */
  cancel(input?: z.input<InstanceType<typeof LocaltaskCancelAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskCancelAction>['run']>>>;
/** 查一条任务的链：history 节点（origin/reopen/comment/current）+ 旧 forkOf 祖先/子任务；面板点节点可旁路查看正文 */
  chain(input: z.input<InstanceType<typeof LocaltaskChainAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskChainAction>['run']>>>;
/** 克隆任务：复制正文内容为一条新任务（同主题）。不带派生链、不继承时间目标与依赖——开新活用 */
  localtaskClone(input: z.input<InstanceType<typeof LocaltaskCloneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskCloneAction>['run']>>>;
/** 批量收口还没结束的任务（按 --ids，定位到 --cwd 主题或 --key）：不要求先领取；--status done 写完成总结，cancelled 只改状态；待领取与已领取都能收（已领取的 agent 侧回执会被忽略），已完成/已取消跳过；带时间目标且未到点的任务默认拦下（--force 强制完成） */
  closeMany(input: z.input<InstanceType<typeof LocaltaskCloseManyAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskCloseManyAction>['run']>>>;
/** 配置等待超时（秒）（系统上下文固定 XML 区块；提示词模板正文固定在插件类里，不再可配） */
  config(input?: z.input<InstanceType<typeof LocaltaskConfigAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskConfigAction>['run']>>>;
/** 解除任务与附件的关系（#189：只解除关联，资源进孤儿池；清理走库级 GC，不在这里删资源） */
  localtaskDetach(input: z.input<InstanceType<typeof LocaltaskDetachAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskDetachAction>['run']>>>;
/** 标记任务完成：--summary 完成总结必填；带时间目标的任务未到点会被拒绝（blocked），到点自动记录最终 check */
  done(input: z.input<InstanceType<typeof LocaltaskDoneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskDoneAction>['run']>>>;
/** 等待事件流：waiting 开始 / reminder 30s·10s / resolved delivered|timeout（SSE 长连接） */
  events(input?: z.input<InstanceType<typeof LocaltaskEventsAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskEventsAction>['run']>>>;
/** 按反馈派生下一轮（验收反馈 / 重做 / 评论）：新任务新编号、pending 立即可领；旧任务 done 保持 done（claimed/pending → cancelled），链记在 task_links */
  feedback(input: z.input<InstanceType<typeof LocaltaskFeedbackAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskFeedbackAction>['run']>>>;
/** Fork 任务：复制正文内容为新任务，并把它挂到源任务的任务链下（保留评论/反馈链）；不继承时间目标与依赖 */
  fork(input: z.input<InstanceType<typeof LocaltaskForkAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskForkAction>['run']>>>;
/** 总览全部主题（工作目录、现状、是否等待中、待领取数） */
  localtaskList(input?: z.input<InstanceType<typeof LocaltaskListAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskListAction>['run']>>>;
/** 全部主题的待领取任务（一条 SQL）+ 正在跑的任务：每行带主题名 / 主题键 / cwd / 编号 / 标题 / 轮次 / 时间；--cwd 只看一个主题、--limit 只取前 N 条、--no-claimed 不带正在跑的 */
  pending(input?: z.input<InstanceType<typeof LocaltaskPendingAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskPendingAction>['run']>>>;
/** 临时草稿态：plan 不进队列（get 领不到），pending 转回正常待领取；只允许 pending ↔ plan 双向切换 */
  plan(input: z.input<InstanceType<typeof LocaltaskPlanAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskPlanAction>['run']>>>;
/** 探测主面板上当前打开的「实时任务」标签数（活动 SSE 连接数；用于 get --timeout 阻塞不重复开页） */
  presence(): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskPresenceAction>['run']>>>;
/** 清理旧脏数据（旧模型无目录主题、空主题；--missing-dir 连目录已不存在的主题一起清；等待中一律保留） */
  localtaskPrune(input?: z.input<InstanceType<typeof LocaltaskPruneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskPruneAction>['run']>>>;
/** 批量删除任务（按 --ids，定位到 --cwd 主题或 --key）：一次落盘，逐条软删除（可 restore 恢复）；缺失的编号不阻断其余删除 */
  removeMany(input: z.input<InstanceType<typeof LocaltaskRemoveManyAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskRemoveManyAction>['run']>>>;
/** 删除一条任务（按 --id，定位到 --cwd 主题或 --key）；删除是**可恢复**的（软删除），加 --purge 彻底清除 */
  localtaskRemove(input: z.input<InstanceType<typeof LocaltaskRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskRemoveAction>['run']>>>;
/** 调整待领取任务优先级（--id <编号> 移到 --before-id <编号> 前或 --after-id <编号> 后） */
  reorder(input: z.input<InstanceType<typeof LocaltaskReorderAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskReorderAction>['run']>>>;
/** 按关键字搜索一个主题的任务（SQL 过滤 + 最新排序 + 取前 N 条；只回轻量行，不拉整主题正文） */
  search(input?: z.input<InstanceType<typeof LocaltaskSearchAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskSearchAction>['run']>>>;
/** 查看单条任务（按 --id，定位到 --cwd 主题或 --key）；正文引用附件时带附件清单与本地路径（自动下载跟随本机设置） */
  show(input: z.input<InstanceType<typeof LocaltaskShowAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskShowAction>['run']>>>;
/** 补齐仓库 / 组缺的队列 topic（幂等，只补不删）——仓库管理页的「刷新队列」与编排后自动刷新走它 */
  syncQueues(): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskSyncQueuesAction>['run']>>>;
/** 恢复一条被删除（软删除）的任务（撤销删除） */
  restore(input: z.input<InstanceType<typeof LocaltaskTaskRestoreAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskTaskRestoreAction>['run']>>>;
/** 看一个主题的任务清单（按 --key 或 --cwd 定位）：--q 关键字过滤、--limit 只取最新 N 条（时间倒序）；只回列表字段（含各时间戳/轮次/总结），不含正文 */
  tasks(input?: z.input<InstanceType<typeof LocaltaskTasksAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskTasksAction>['run']>>>;
/** 查看任务级时间目标的每轮 check 记录（时间、已用/剩余、是否到点、当轮总结） */
  timegoalLog(input: z.input<InstanceType<typeof LocaltaskTimegoalLogAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskTimegoalLogAction>['run']>>>;
/** 登记一个工作目录：空目录也常驻（prune 不清）；--summary 顺带写「现状摘要」（面板顶栏摘要的编辑入口） */
  topicAdd(input: z.input<InstanceType<typeof LocaltaskTopicAddAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskTopicAddAction>['run']>>>;
/** 批量删除主题（--keys/--cwds 逗号分隔，或 --all；等待中默认跳过，--force 连等待中删） */
  topicRemoveMany(input?: z.input<InstanceType<typeof LocaltaskTopicRemoveManyAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskTopicRemoveManyAction>['run']>>>;
/** 删除整个主题（含全部任务；按 --cwd 或 --key，等待中需 --force） */
  topicRemove(input?: z.input<InstanceType<typeof LocaltaskTopicRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskTopicRemoveAction>['run']>>>;
/** 编辑任务内容（按 --id，定位到 --cwd 主题或 --key）；可同时改时间目标声明（--duration/--goal-prompt/--clear-goal，仅未领取时可改——领取即计时，起表后声明是既成事实） */
  localtaskUpdate(input: z.input<InstanceType<typeof LocaltaskUpdateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskUpdateAction>['run']>>>;
/** 领取任务：有任务立即领（含任务级 timegoal 的 check 指令）；没任务默认立即返回 timeout，项目开启「持续 get」后自动唤起阻塞窗口等人回填 */
  localtaskGet(input?: z.input<InstanceType<typeof LocaltaskGetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskGetAction>['run']>>>;
/** 预览一条任务领取时（get，含 --timeout 阻塞）的交付提示词（只读：不领取、不写盘、不启动计时、不为附件发网）；草稿用 --text 直接预览 */
  preview(input?: z.input<InstanceType<typeof LocaltaskPreviewAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof LocaltaskPreviewAction>['run']>>>;
/** 把来源不明的外部插件绑定到 git 仓库（地址取插件自己的 package.json 声明）：克隆到安装根并登记，之后跟随 git 更新 */
  pluginBind(input: z.input<InstanceType<typeof PluginBindAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginBindAction>['run']>>>;
/** 插件候选条目标准接口（面板列表 / 正文搜索与引用；按插件启用状态聚合） */
  candidates(input?: z.input<InstanceType<typeof PluginCandidatesAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginCandidatesAction>['run']>>>;
/** 检查外部插件的更新来源：npm 通道查 npm 并登记，git 通道比对远端分支，来源不明的只读探测；内置插件不查 */
  pluginCheck(input?: z.input<InstanceType<typeof PluginCheckAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginCheckAction>['run']>>>;
/** 取当前 topic 的完整上下文（插件缺东西时自行请求） */
  context(input?: z.input<InstanceType<typeof PluginContextAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginContextAction>['run']>>>;
/** 列出当前主题可见的 pretask 入口（按插件分组；all=true 含隐藏项） */
  entries(input?: z.input<InstanceType<typeof PluginEntriesAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginEntriesAction>['run']>>>;
/** 读取已登记仓库内的文件（插件页用；二进制/超大文件会标记） */
  file(input: z.input<InstanceType<typeof PluginFileAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginFileAction>['run']>>>;
/** 列出插件注册的 gettask 区块（任务编辑页 dock tab + 领取交付时的插件区块） */
  gettask(input?: z.input<InstanceType<typeof PluginGetTaskAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginGetTaskAction>['run']>>>;
/** 列出插件（内置 + 外部登记；全局开关、入口数、client/style URL、加载错误） */
  pluginList(): Promise<Awaited<ReturnType<InstanceType<typeof PluginListAction>['run']>>>;
/** 卸载外部插件登记（--purge 同时删除安装目录；--safe 根外只注销）；内置插件不受影响 */
  pluginRemove(input: z.input<InstanceType<typeof PluginRemoveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginRemoveAction>['run']>>>;
/** 调用插件自有 RPC（插件管理页用；例如 task-template 的模板 CRUD） */
  rpc(input: z.input<InstanceType<typeof PluginRpcAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginRpcAction>['run']>>>;
/** 设某个 scope 的「新建页」默认入口（空 entryId = 不指定，主按钮落空白任务页） */
  setDefault(input: z.input<InstanceType<typeof PluginSetDefaultAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginSetDefaultAction>['run']>>>;
/** 按 hook UI 点位显示 / 隐藏（插件内部粒度开关：侧栏设置页 / 任务 dock / 工具栏动作 / 新建页入口） */
  setHook(input: z.input<InstanceType<typeof PluginSetHookAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginSetHookAction>['run']>>>;
/** 启用 / 关闭某个内部插件（全局开关；各 topic 的入口可见性另配） */
  setState(input: z.input<InstanceType<typeof PluginSetStateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginSetStateAction>['run']>>>;
/** 写某个 scope 的入口可见性与顺序 */
  setVisibility(input: z.input<InstanceType<typeof PluginSetVisibilityAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginSetVisibilityAction>['run']>>>;
/** 草稿提交创建任务后通知插件（迁移按 draftKey 暂存的插件数据） */
  taskCreated(input: z.input<InstanceType<typeof PluginTaskCreatedAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginTaskCreatedAction>['run']>>>;
/** 列出插件注册的工具区动作（工具区「更多」菜单项 / 编排里的一项） */
  toolbar(input?: z.input<InstanceType<typeof PluginToolbarAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginToolbarAction>['run']>>>;
/** 列出已登记仓库的目录（插件页用） */
  tree(input: z.input<InstanceType<typeof PluginTreeAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginTreeAction>['run']>>>;
/** 把一个外部插件更新到最新（npm 通道重装最新版；git 通道 pull --ff-only 并重建；来源不明的拒绝） */
  pluginUpdate(input: z.input<InstanceType<typeof PluginUpdateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginUpdateAction>['run']>>>;
/** 读某个 scope 的入口可见性 / 顺序 / 默认入口（管理页用） */
  visibility(input: z.input<InstanceType<typeof PluginVisibilityAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PluginVisibilityAction>['run']>>>;
/** 按 pretask 入口生成 task 编辑页草稿（只生成正文，不落队列） */
  draft(input: z.input<InstanceType<typeof PretaskDraftAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PretaskDraftAction>['run']>>>;
/** 时间运算 + 原文回显 prompt + 写入一次状态日志；每次必须提供当前现状 --summary */
  timegoalCheck(input: z.input<InstanceType<typeof TimegoalCheckAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalCheckAction>['run']>>>;
/** 清空本目录 timegoal（无则 no_goal，不抛错） */
  clear(input: z.input<InstanceType<typeof TimegoalClearAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalClearAction>['run']>>>;
/** 列出所有有 timegoal 的目录（按截止升序；已到点的单列在归档区） */
  timegoalList(): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalListAction>['run']>>>;
/** 查看本目录 timegoal 的检查日志（每轮 check 的现状） */
  log(input: z.input<InstanceType<typeof TimegoalLogAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalLogAction>['run']>>>;
/** 彻底清除已到点 / 已归档的时间目标（到点本身已自动归档，这里是连归档区一起清） */
  timegoalPrune(): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalPruneAction>['run']>>>;
/** 为本目录设置/替换 timegoal：duration + 完整全局提示词（原文固化到 store） */
  timegoalSet(input: z.input<InstanceType<typeof TimegoalSetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalSetAction>['run']>>>;
/** 查看当前 timegoal（不算时间）：--cwd 目录级，--task 任务级（key 在领取交付里自带） */
  timegoalShow(input?: z.input<InstanceType<typeof TimegoalShowAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalShowAction>['run']>>>;
/** 更新本目录 timegoal 的提示词（可选同时改时长，--duration；保留起点，不重置计时） */
  timegoalUpdate(input: z.input<InstanceType<typeof TimegoalUpdateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof TimegoalUpdateAction>['run']>>>;
/** 取附件本体：面板内联预览；CLI 打印本机路径 */
  content(input: z.input<InstanceType<typeof FileContentAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof FileContentAction>['run']>>>;
/** 查单个附件的元数据与本机路径 */
  fileGet(input: z.input<InstanceType<typeof FileGetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof FileGetAction>['run']>>>;
/** 在系统文件资源管理器中打开本机路径 */
  openPath(input: z.input<InstanceType<typeof FileOpenPathAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof FileOpenPathAction>['run']>>>;
/** 列出无主资源（没有任何任务/文档关系边；删任务、删文档、删正文行之后用） */
  fileOrphans(): Promise<Awaited<ReturnType<InstanceType<typeof FileOrphansAction>['run']>>>;
/** 回收无主资源（DB 行 + 附件根目录内的本机/镜像字节；仍被引用的不删） */
  filePrune(input?: z.input<InstanceType<typeof FilePruneAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof FilePruneAction>['run']>>>;
/** 上传附件到本机附件仓（不碰网；本地任务/文档贴图用） */
  upload(input?: z.input<InstanceType<typeof FileUploadAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof FileUploadAction>['run']>>>;
/** 输出内置 skill 全文（prefix + sentinel + 正文 + install 状态），并顺手装到本机 */
  skillGet(input?: z.input<InstanceType<typeof SkillGetAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof SkillGetAction>['run']>>>;
/** 列出可装的 group（groups.json 的组名 → 它包含哪些 skill） */
  groups(): Promise<Awaited<ReturnType<InstanceType<typeof SkillGroupsAction>['run']>>>;
/** 安装内置 skill 到 skills 目录（默认 nx-kv → ~/.claude/skills；--group <key> 一键装一组；--all 装全部并直接覆盖） */
  install(input?: z.input<InstanceType<typeof SkillInstallAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof SkillInstallAction>['run']>>>;
/** 列出包内自带 skill（含文件数与描述）+ 默认装哪个 + 有哪些 group */
  skillList(): Promise<Awaited<ReturnType<InstanceType<typeof SkillListAction>['run']>>>;
/** 提示词插件注册表：按时机链（get / check / done）列出插件的内置模板 / 变量目录 / 链内顺序 */
  registry(): Promise<Awaited<ReturnType<InstanceType<typeof PromptRegistryAction>['run']>>>;
/** 切换提示词段启用的模板（builtin 或用户条目） */
  activate(input: z.input<InstanceType<typeof PromptTemplateActivateAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PromptTemplateActivateAction>['run']>>>;
/** 删除提示词段的用户模板（启用中的删除后回落 builtin） */
  delete(input: z.input<InstanceType<typeof PromptTemplateDeleteAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PromptTemplateDeleteAction>['run']>>>;
/** 保存提示词段模板（新建/编辑用户条目；保存前按该段变量白名单校验） */
  save(input: z.input<InstanceType<typeof PromptTemplateSaveAction>['_input']>): Promise<Awaited<ReturnType<InstanceType<typeof PromptTemplateSaveAction>['run']>>>;
}

export function createApiClient(transport: Transport): ApiClient {
  return {
    // action: system.bootstrap
    async bootstrap() {
      const path = `/api/bootstrap`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof BootstrapAction>['run']>>;
    },
    // action: system.contract
    async contract() {
      const path = `/api/contract`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof ContractAction>['run']>>;
    },
    // action: system.health
    async health() {
      const path = `/api/health`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof HealthAction>['run']>>;
    },
    // action: setting.get
    async get() {
      const path = `/api/setting`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof SettingGetAction>['run']>>;
    },
    // action: setting.set
    async set(input?: z.input<InstanceType<typeof SettingSetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof SettingSetAction>['_input']>);
      const path = `/api/setting`;
      const body = { "gitRepoRoot": inp["gitRepoRoot"], "gitDevRoot": inp["gitDevRoot"], "orphanTtlDays": inp["orphanTtlDays"], "sidebarNamespaces": inp["sidebarNamespaces"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof SettingSetAction>['run']>>;
    },
    // action: board.add
    async add(input: z.input<InstanceType<typeof BoardAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardAddAction>['_input']>);
      const path = `/api/boards`;
      const body = { "name": inp["name"], "desc": inp["desc"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardAddAction>['run']>>;
    },
    // action: board.assign
    async assign(input: z.input<InstanceType<typeof BoardAssignAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardAssignAction>['_input']>);
      const path = `/api/boards/assign`;
      const body = { "id": inp["id"], "board": inp["board"], "before": inp["before"], "remove": inp["remove"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardAssignAction>['run']>>;
    },
    // action: board.export
    async export() {
      const path = `/api/boards/export`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof BoardExportAction>['run']>>;
    },
    // action: board.get
    async boardGet(input: z.input<InstanceType<typeof BoardGetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardGetAction>['_input']>);
      const path = `/api/boards/${encodeURIComponent(String(inp["id"]))}`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof BoardGetAction>['run']>>;
    },
    // action: board.import
    async import(input?: z.input<InstanceType<typeof BoardImportAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardImportAction>['_input']>);
      const path = `/api/boards/import`;
      const body = { "file": inp["file"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardImportAction>['run']>>;
    },
    // action: board.list
    async list() {
      const path = `/api/boards`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof BoardListAction>['run']>>;
    },
    // action: board.note
    async note(input: z.input<InstanceType<typeof BoardNoteAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardNoteAction>['_input']>);
      const path = `/api/boards/note`;
      const body = { "id": inp["id"], "board": inp["board"], "note": inp["note"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardNoteAction>['run']>>;
    },
    // action: board.prefix
    async prefix(input: z.input<InstanceType<typeof BoardPrefixAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardPrefixAction>['_input']>);
      const path = `/api/boards/prefix`;
      const body = { "prefix": inp["prefix"], "board": inp["board"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardPrefixAction>['run']>>;
    },
    // action: board.prune
    async prune(input?: z.input<InstanceType<typeof BoardPruneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardPruneAction>['_input']>);
      const path = `/api/boards/prune`;
      const body = { "board": inp["board"], "all": inp["all"], "apply": inp["apply"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardPruneAction>['run']>>;
    },
    // action: board.rekey
    async rekey(input: z.input<InstanceType<typeof BoardRekeyAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardRekeyAction>['_input']>);
      const path = `/api/boards/rekey`;
      const body = { "from": inp["from"], "to": inp["to"], "board": inp["board"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardRekeyAction>['run']>>;
    },
    // action: board.remove
    async remove(input: z.input<InstanceType<typeof BoardRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardRemoveAction>['_input']>);
      const path = `/api/boards/${encodeURIComponent(String(inp["id"]))}`;
      const body = { "force": inp["force"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardRemoveAction>['run']>>;
    },
    // action: board.update
    async update(input: z.input<InstanceType<typeof BoardUpdateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardUpdateAction>['_input']>);
      const path = `/api/boards/${encodeURIComponent(String(inp["id"]))}`;
      const body = { "name": inp["name"], "desc": inp["desc"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof BoardUpdateAction>['run']>>;
    },
    // action: board.workspace
    async workspace(input: z.input<InstanceType<typeof BoardWorkspaceAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof BoardWorkspaceAction>['_input']>);
      let path = `/api/boards/${encodeURIComponent(String(inp["id"]))}/workspace`;
      const q = new URLSearchParams();
      if (inp["include-refs"] !== undefined) q.set("include-refs", String(inp["include-refs"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof BoardWorkspaceAction>['run']>>;
    },
    // action: repo.add
    async repoAdd(input: z.input<InstanceType<typeof RepoAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoAddAction>['_input']>);
      const path = `/api/repos`;
      const body = { "path": inp["path"], "name": inp["name"], "icon": inp["icon"], "desc": inp["desc"], "notes": inp["notes"], "type": inp["type"], "remote": inp["remote"], "key": inp["key"], "key-custom": inp["key-custom"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoAddAction>['run']>>;
    },
    // action: repo.bind-topics
    async bindTopics(input?: z.input<InstanceType<typeof RepoBindTopicsAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoBindTopicsAction>['_input']>);
      const path = `/api/repos/bind-topics`;
      const body = { "repo": inp["repo"], "apply": inp["apply"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoBindTopicsAction>['run']>>;
    },
    // action: repo.bind
    async bind(input: z.input<InstanceType<typeof RepoBindAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoBindAction>['_input']>);
      const path = `/api/repos/bind`;
      const body = { "id": inp["id"], "repo": inp["repo"], "board": inp["board"], "remove": inp["remove"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoBindAction>['run']>>;
    },
    // action: repo.clone
    async clone(input: z.input<InstanceType<typeof RepoCloneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoCloneAction>['_input']>);
      const path = `/api/repos/clone`;
      const body = { "remote": inp["remote"], "key": inp["key"], "name": inp["name"], "desc": inp["desc"], "type": inp["type"], "depth": inp["depth"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoCloneAction>['run']>>;
    },
    // action: repo.detect
    async detect(input: z.input<InstanceType<typeof RepoDetectAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoDetectAction>['_input']>);
      const path = `/api/repos/detect`;
      const body = { "path": inp["path"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoDetectAction>['run']>>;
    },
    // action: repo.dirs
    async dirs(input: z.input<InstanceType<typeof RepoDirsAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoDirsAction>['_input']>);
      let path = `/api/repos/dirs`;
      const q = new URLSearchParams();
      if (inp["path"] !== undefined) q.set("path", String(inp["path"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoDirsAction>['run']>>;
    },
    // action: repo.export
    async repoExport(input?: z.input<InstanceType<typeof RepoExportAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoExportAction>['_input']>);
      let path = `/api/repos/export`;
      const q = new URLSearchParams();
      if (inp["zip"] !== undefined) q.set("zip", String(inp["zip"]));
      if (inp["repos"] !== undefined) q.set("repos", String(inp["repos"]));
      if (inp["boards"] !== undefined) q.set("boards", String(inp["boards"]));
      if (inp["no-unassigned"] !== undefined) q.set("no-unassigned", String(inp["no-unassigned"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoExportAction>['run']>>;
    },
    // action: repo.get
    async repoGet(input: z.input<InstanceType<typeof RepoGetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoGetAction>['_input']>);
      const path = `/api/repos/${encodeURIComponent(String(inp["id"]))}`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoGetAction>['run']>>;
    },
    // action: repo.import.diff
    async diff(input?: z.input<InstanceType<typeof RepoImportDiffAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoImportDiffAction>['_input']>);
      const path = `/api/repos/import/diff`;
      const body = { "file": inp["file"], "json": inp["json"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoImportDiffAction>['run']>>;
    },
    // action: repo.import
    async repoImport(input?: z.input<InstanceType<typeof RepoImportAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoImportAction>['_input']>);
      const path = `/api/repos/import`;
      const body = { "file": inp["file"], "json": inp["json"], "strategy": inp["strategy"], "select": inp["select"], "boards": inp["boards"], "clone": inp["clone"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoImportAction>['run']>>;
    },
    // action: repo.key.migrate
    async migrate(input?: z.input<InstanceType<typeof RepoKeyMigrateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoKeyMigrateAction>['_input']>);
      const path = `/api/repos/key/migrate`;
      const body = { "apply": inp["apply"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoKeyMigrateAction>['run']>>;
    },
    // action: repo.key.refresh
    async refresh(input?: z.input<InstanceType<typeof RepoKeyRefreshAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoKeyRefreshAction>['_input']>);
      const path = `/api/repos/key/refresh`;
      const body = { "id": inp["id"], "all": inp["all"], "apply": inp["apply"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoKeyRefreshAction>['run']>>;
    },
    // action: repo.key.set
    async keySet(input: z.input<InstanceType<typeof RepoKeySetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoKeySetAction>['_input']>);
      const path = `/api/repos/key`;
      const body = { "id": inp["id"], "key": inp["key"], "follow": inp["follow"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoKeySetAction>['run']>>;
    },
    // action: repo.list
    async repoList(input?: z.input<InstanceType<typeof RepoListAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoListAction>['_input']>);
      let path = `/api/repos`;
      const q = new URLSearchParams();
      if (inp["type"] !== undefined) q.set("type", String(inp["type"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoListAction>['run']>>;
    },
    // action: repo.open
    async open(input: z.input<InstanceType<typeof RepoOpenAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoOpenAction>['_input']>);
      const path = `/api/repos/open`;
      const body = { "id": inp["id"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoOpenAction>['run']>>;
    },
    // action: repo.ref.add
    async refAdd(input: z.input<InstanceType<typeof RepoRefAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRefAddAction>['_input']>);
      const path = `/api/repos/ref/add`;
      const body = { "path": inp["path"], "remote": inp["remote"], "name": inp["name"], "desc": inp["desc"], "notes": inp["notes"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRefAddAction>['run']>>;
    },
    // action: repo.ref.check
    async check() {
      const path = `/api/repos/ref/check`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoRefCheckAction>['run']>>;
    },
    // action: repo.ref.clone
    async refClone(input: z.input<InstanceType<typeof RepoRefCloneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRefCloneAction>['_input']>);
      const path = `/api/repos/ref/clone`;
      const body = { "url": inp["url"], "name": inp["name"], "desc": inp["desc"], "notes": inp["notes"], "board": inp["board"], "bind": inp["bind"], "depth": inp["depth"], "no-bind": inp["no-bind"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRefCloneAction>['run']>>;
    },
    // action: repo.ref.note
    async refNote(input: z.input<InstanceType<typeof RepoRefNoteAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRefNoteAction>['_input']>);
      const path = `/api/repos/ref/note`;
      const body = { "id": inp["id"], "repo": inp["repo"], "board": inp["board"], "note": inp["note"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRefNoteAction>['run']>>;
    },
    // action: repo.ref.of
    async of(input?: z.input<InstanceType<typeof RepoRefOfAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRefOfAction>['_input']>);
      let path = `/api/repos/ref/of`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["board"] !== undefined) q.set("board", String(inp["board"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoRefOfAction>['run']>>;
    },
    // action: repo.ref.sync
    async sync(input?: z.input<InstanceType<typeof RepoRefSyncAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRefSyncAction>['_input']>);
      const path = `/api/repos/ref/sync`;
      const body = { "id": inp["id"], "all": inp["all"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRefSyncAction>['run']>>;
    },
    // action: repo.remote.check
    async remoteCheck(input?: z.input<InstanceType<typeof RepoRemoteCheckAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRemoteCheckAction>['_input']>);
      let path = `/api/repos/remote/check`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["url"] !== undefined) q.set("url", String(inp["url"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoRemoteCheckAction>['run']>>;
    },
    // action: repo.remote.list
    async remoteList(input?: z.input<InstanceType<typeof RepoRemoteListAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRemoteListAction>['_input']>);
      let path = `/api/repos/remote/list`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoRemoteListAction>['run']>>;
    },
    // action: repo.remote.pick
    async pick(input: z.input<InstanceType<typeof RepoRemotePickAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRemotePickAction>['_input']>);
      const path = `/api/repos/remote/pick`;
      const body = { "id": inp["id"], "url": inp["url"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRemotePickAction>['run']>>;
    },
    // action: repo.remote
    async remote(input: z.input<InstanceType<typeof RepoRemoteAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRemoteAction>['_input']>);
      const path = `/api/repos/remote`;
      const body = { "id": inp["id"], "url": inp["url"], "refresh": inp["refresh"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRemoteAction>['run']>>;
    },
    // action: repo.remove
    async repoRemove(input: z.input<InstanceType<typeof RepoRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoRemoveAction>['_input']>);
      const path = `/api/repos/${encodeURIComponent(String(inp["id"]))}`;
      const body = { "force": inp["force"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoRemoveAction>['run']>>;
    },
    // action: repo.scan
    async scan(input?: z.input<InstanceType<typeof RepoScanAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoScanAction>['_input']>);
      const path = `/api/repos/scan`;
      const body = { "root": inp["root"], "depth": inp["depth"], "dry-run": inp["dry-run"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoScanAction>['run']>>;
    },
    // action: repo.update
    async repoUpdate(input: z.input<InstanceType<typeof RepoUpdateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoUpdateAction>['_input']>);
      const path = `/api/repos/${encodeURIComponent(String(inp["id"]))}`;
      const body = { "path": inp["path"], "name": inp["name"], "icon": inp["icon"], "desc": inp["desc"], "notes": inp["notes"], "type": inp["type"], "remote": inp["remote"], "key": inp["key"], "key-custom": inp["key-custom"], "get-loop": inp["get-loop"], "get-loop-minutes": inp["get-loop-minutes"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoUpdateAction>['run']>>;
    },
    // action: docs.attach
    async attach(input: z.input<InstanceType<typeof DocsAttachAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsAttachAction>['_input']>);
      const path = `/api/docs/attach`;
      const body = { "ref": inp["ref"], "path": inp["path"], "fileId": inp["fileId"], "url": inp["url"], "task": inp["task"], "doc": inp["doc"], "folder": inp["folder"], "repo": inp["repo"], "name": inp["name"], "noEmbed": inp["noEmbed"], "no-embed": inp["no-embed"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsAttachAction>['run']>>;
    },
    // action: docs.attachments
    async attachments(input: z.input<InstanceType<typeof DocsAttachmentsAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsAttachmentsAction>['_input']>);
      let path = `/api/docs/attachments`;
      const q = new URLSearchParams();
      if (inp["ref"] !== undefined) q.set("ref", String(inp["ref"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof DocsAttachmentsAction>['run']>>;
    },
    // action: docs.bindings
    async bindings(input?: z.input<InstanceType<typeof DocsBindingsAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsBindingsAction>['_input']>);
      let path = `/api/docs/bindings`;
      const q = new URLSearchParams();
      if (inp["ref"] !== undefined) q.set("ref", String(inp["ref"]));
      if (inp["host"] !== undefined) q.set("host", String(inp["host"]));
      if (inp["group"] !== undefined) q.set("group", String(inp["group"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof DocsBindingsAction>['run']>>;
    },
    // action: docs.detach
    async detach(input: z.input<InstanceType<typeof DocsDetachAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsDetachAction>['_input']>);
      const path = `/api/docs/attach`;
      const body = { "ref": inp["ref"], "attachment": inp["attachment"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsDetachAction>['run']>>;
    },
    // action: docs.gc
    async gc(input?: z.input<InstanceType<typeof DocsGcAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsGcAction>['_input']>);
      const path = `/api/docs/gc`;
      const body = { "apply": inp["apply"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsGcAction>['run']>>;
    },
    // action: docs.get
    async docsGet(input: z.input<InstanceType<typeof DocsGetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsGetAction>['_input']>);
      let path = `/api/docs/item`;
      const q = new URLSearchParams();
      if (inp["ref"] !== undefined) q.set("ref", String(inp["ref"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof DocsGetAction>['run']>>;
    },
    // action: docs.index
    async index() {
      const path = `/api/docs/index`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof DocsIndexAction>['run']>>;
    },
    // action: docs.link
    async link(input: z.input<InstanceType<typeof DocsLinkAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsLinkAction>['_input']>);
      const path = `/api/docs/link`;
      const body = { "board": inp["board"], "ref": inp["ref"], "path": inp["path"], "remove": inp["remove"], "before": inp["before"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsLinkAction>['run']>>;
    },
    // action: docs.list
    async docsList(input?: z.input<InstanceType<typeof DocsListAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsListAction>['_input']>);
      let path = `/api/docs`;
      const q = new URLSearchParams();
      if (inp["external"] !== undefined) q.set("external", String(inp["external"]));
      if (inp["offset"] !== undefined) q.set("offset", String(inp["offset"]));
      if (inp["limit"] !== undefined) q.set("limit", String(inp["limit"]));
      if (inp["q"] !== undefined) q.set("q", String(inp["q"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof DocsListAction>['run']>>;
    },
    // action: docs.main
    async main(input?: z.input<InstanceType<typeof DocsMainAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsMainAction>['_input']>);
      const path = `/api/docs/main`;
      const body = { "repo": inp["repo"], "board": inp["board"], "ref": inp["ref"], "path": inp["path"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsMainAction>['run']>>;
    },
    // action: docs.orphans.purge
    async purge(input?: z.input<InstanceType<typeof DocsOrphansPurgeAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsOrphansPurgeAction>['_input']>);
      const path = `/api/docs/orphans/purge`;
      const body = { "apply": inp["apply"], "ttlDays": inp["ttlDays"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsOrphansPurgeAction>['run']>>;
    },
    // action: docs.orphans
    async orphans(input?: z.input<InstanceType<typeof DocsOrphansAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsOrphansAction>['_input']>);
      let path = `/api/docs/orphans`;
      const q = new URLSearchParams();
      if (inp["ttlDays"] !== undefined) q.set("ttlDays", String(inp["ttlDays"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof DocsOrphansAction>['run']>>;
    },
    // action: docs.ref.add
    async refAdd2(input?: z.input<InstanceType<typeof DocsRefAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsRefAddAction>['_input']>);
      const path = `/api/docs/ref`;
      const body = { "desc": inp["desc"], "owner": inp["owner"], "repo": inp["repo"], "group": inp["group"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsRefAddAction>['run']>>;
    },
    // action: docs.remove
    async docsRemove(input: z.input<InstanceType<typeof DocsRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsRemoveAction>['_input']>);
      const path = `/api/docs/item`;
      const body = { "ref": inp["ref"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsRemoveAction>['run']>>;
    },
    // action: docs.set
    async docsSet(input: z.input<InstanceType<typeof DocsSetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsSetAction>['_input']>);
      const path = `/api/docs/item`;
      const body = { "ref": inp["ref"], "body": inp["body"], "desc": inp["desc"], "bodyFile": inp["bodyFile"], "body-file": inp["body-file"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsSetAction>['run']>>;
    },
    // action: docs.ref.unbind
    async unbind(input: z.input<InstanceType<typeof DocsRefUnbindAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof DocsRefUnbindAction>['_input']>);
      const path = `/api/docs/unbind`;
      const body = { "ref": inp["ref"], "type": inp["type"], "repo": inp["repo"], "group": inp["group"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof DocsRefUnbindAction>['run']>>;
    },
    // action: repo.doc.add
    async docAdd(input: z.input<InstanceType<typeof RepoDocAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoDocAddAction>['_input']>);
      const path = `/api/repos/docs`;
      const body = { "id": inp["id"], "ref": inp["ref"], "path": inp["path"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoDocAddAction>['run']>>;
    },
    // action: repo.doc.list
    async docList(input: z.input<InstanceType<typeof RepoDocListAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoDocListAction>['_input']>);
      let path = `/api/repos/docs`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoDocListAction>['run']>>;
    },
    // action: repo.doc.remove
    async docRemove(input: z.input<InstanceType<typeof RepoDocRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoDocRemoveAction>['_input']>);
      const path = `/api/repos/docs`;
      const body = { "id": inp["id"], "index": inp["index"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof RepoDocRemoveAction>['run']>>;
    },
    // action: repo.knowledge
    async knowledge(input?: z.input<InstanceType<typeof RepoKnowledgeAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof RepoKnowledgeAction>['_input']>);
      let path = `/api/repos/knowledge`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["md"] !== undefined) q.set("md", String(inp["md"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof RepoKnowledgeAction>['run']>>;
    },
    // action: localtask.add
    async localtaskAdd(input?: z.input<InstanceType<typeof LocaltaskAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskAddAction>['_input']>);
      const path = `/api/localtasks`;
      const body = { "text": inp["text"], "file": inp["file"], "cwd": inp["cwd"], "summary": inp["summary"], "board": inp["board"], "project": inp["project"], "duration": inp["duration"], "goal-prompt": inp["goal-prompt"], "goalPrompt": inp["goalPrompt"], "block-by": inp["block-by"], "blockBy": inp["blockBy"], "gate": inp["gate"], "fork-of": inp["fork-of"], "forkOf": inp["forkOf"], "fork-kind": inp["fork-kind"], "forkKind": inp["forkKind"], "status": inp["status"], "draft": inp["draft"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskAddAction>['run']>>;
    },
    // action: localtask.attach-note
    async attachNote(input: z.input<InstanceType<typeof LocaltaskAttachNoteAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskAttachNoteAction>['_input']>);
      const path = `/api/localtasks/attach-note`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "attachment": inp["attachment"], "note": inp["note"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskAttachNoteAction>['run']>>;
    },
    // action: localtask.attach
    async localtaskAttach(input: z.input<InstanceType<typeof LocaltaskAttachAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskAttachAction>['_input']>);
      const path = `/api/localtasks/attach`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "path": inp["path"], "fileId": inp["fileId"], "url": inp["url"], "task": inp["task"], "ref": inp["ref"], "folder": inp["folder"], "repo": inp["repo"], "inline": inp["inline"], "name": inp["name"], "kind": inp["kind"], "note": inp["note"], "noEmbed": inp["noEmbed"], "no-embed": inp["no-embed"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskAttachAction>['run']>>;
    },
    // action: localtask.attachments
    async localtaskAttachments(input: z.input<InstanceType<typeof LocaltaskAttachmentsAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskAttachmentsAction>['_input']>);
      let path = `/api/localtasks/attachments`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskAttachmentsAction>['run']>>;
    },
    // action: localtask.blocks
    async blocks(input: z.input<InstanceType<typeof LocaltaskBlocksAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskBlocksAction>['_input']>);
      let path = `/api/localtasks/blocks`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskBlocksAction>['run']>>;
    },
    // action: localtask.boardtasks
    async boardtasks(input?: z.input<InstanceType<typeof LocaltaskBoardTasksAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskBoardTasksAction>['_input']>);
      let path = `/api/localtasks/boardtasks`;
      const q = new URLSearchParams();
      if (inp["board"] !== undefined) q.set("board", String(inp["board"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskBoardTasksAction>['run']>>;
    },
    // action: localtask.cancel-many
    async cancelMany(input: z.input<InstanceType<typeof LocaltaskCancelManyAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskCancelManyAction>['_input']>);
      const path = `/api/localtasks/items/cancel`;
      const body = { "ids": inp["ids"], "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskCancelManyAction>['run']>>;
    },
    // action: localtask.cancel
    async cancel(input?: z.input<InstanceType<typeof LocaltaskCancelAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskCancelAction>['_input']>);
      const path = `/api/localtasks/cancel`;
      const body = { "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskCancelAction>['run']>>;
    },
    // action: localtask.chain
    async chain(input: z.input<InstanceType<typeof LocaltaskChainAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskChainAction>['_input']>);
      let path = `/api/localtasks/chain`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskChainAction>['run']>>;
    },
    // action: localtask.clone
    async localtaskClone(input: z.input<InstanceType<typeof LocaltaskCloneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskCloneAction>['_input']>);
      const path = `/api/localtasks/clone`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskCloneAction>['run']>>;
    },
    // action: localtask.close-many
    async closeMany(input: z.input<InstanceType<typeof LocaltaskCloseManyAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskCloseManyAction>['_input']>);
      const path = `/api/localtasks/items/close`;
      const body = { "ids": inp["ids"], "cwd": inp["cwd"], "key": inp["key"], "status": inp["status"], "summary": inp["summary"], "force": inp["force"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskCloseManyAction>['run']>>;
    },
    // action: localtask.config
    async config(input?: z.input<InstanceType<typeof LocaltaskConfigAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskConfigAction>['_input']>);
      const path = `/api/localtasks/setting`;
      const body = { "timeout": inp["timeout"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskConfigAction>['run']>>;
    },
    // action: localtask.detach
    async localtaskDetach(input: z.input<InstanceType<typeof LocaltaskDetachAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskDetachAction>['_input']>);
      const path = `/api/localtasks/attach`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "attachment": inp["attachment"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskDetachAction>['run']>>;
    },
    // action: localtask.done
    async done(input: z.input<InstanceType<typeof LocaltaskDoneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskDoneAction>['_input']>);
      const path = `/api/localtasks/done`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "summary": inp["summary"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskDoneAction>['run']>>;
    },
    // action: localtask.events
    async events(input?: z.input<InstanceType<typeof LocaltaskEventsAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskEventsAction>['_input']>);
      let path = `/api/localtasks/events`;
      const q = new URLSearchParams();
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      if (inp["timeout"] !== undefined) q.set("timeout", String(inp["timeout"]));
      if (inp["limit"] !== undefined) q.set("limit", String(inp["limit"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskEventsAction>['run']>>;
    },
    // action: localtask.feedback
    async feedback(input: z.input<InstanceType<typeof LocaltaskFeedbackAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskFeedbackAction>['_input']>);
      const path = `/api/localtasks/feedback`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "text": inp["text"], "kind": inp["kind"], "quote": inp["quote"], "anchor": inp["anchor"], "feedback": inp["feedback"], "feedbackHeading": inp["feedbackHeading"], "feedbackBold": inp["feedbackBold"], "project": inp["project"], "board": inp["board"], "attachments": inp["attachments"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskFeedbackAction>['run']>>;
    },
    // action: localtask.fork
    async fork(input: z.input<InstanceType<typeof LocaltaskForkAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskForkAction>['_input']>);
      const path = `/api/localtasks/fork`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskForkAction>['run']>>;
    },
    // action: localtask.list
    async localtaskList(input?: z.input<InstanceType<typeof LocaltaskListAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskListAction>['_input']>);
      let path = `/api/localtasks`;
      const q = new URLSearchParams();
      if (inp["lite"] !== undefined) q.set("lite", String(inp["lite"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskListAction>['run']>>;
    },
    // action: localtask.pending
    async pending(input?: z.input<InstanceType<typeof LocaltaskPendingAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskPendingAction>['_input']>);
      let path = `/api/localtasks/pending`;
      const q = new URLSearchParams();
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["limit"] !== undefined) q.set("limit", String(inp["limit"]));
      if (inp["claimed"] !== undefined) q.set("claimed", String(inp["claimed"]));
      if (inp["no-claimed"] !== undefined) q.set("no-claimed", String(inp["no-claimed"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskPendingAction>['run']>>;
    },
    // action: localtask.plan
    async plan(input: z.input<InstanceType<typeof LocaltaskPlanAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskPlanAction>['_input']>);
      const path = `/api/localtasks/plan`;
      const body = { "id": inp["id"], "to": inp["to"], "fixed": inp["fixed"], "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskPlanAction>['run']>>;
    },
    // action: localtask.presence
    async presence() {
      const path = `/api/localtasks/presence`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskPresenceAction>['run']>>;
    },
    // action: localtask.prune
    async localtaskPrune(input?: z.input<InstanceType<typeof LocaltaskPruneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskPruneAction>['_input']>);
      const path = `/api/localtasks/prune`;
      const body = { "all-finished": inp["all-finished"], "dry-run": inp["dry-run"], "missing-dir": inp["missing-dir"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskPruneAction>['run']>>;
    },
    // action: localtask.remove-many
    async removeMany(input: z.input<InstanceType<typeof LocaltaskRemoveManyAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskRemoveManyAction>['_input']>);
      const path = `/api/localtasks/items`;
      const body = { "ids": inp["ids"], "cwd": inp["cwd"], "key": inp["key"], "purge": inp["purge"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskRemoveManyAction>['run']>>;
    },
    // action: localtask.remove
    async localtaskRemove(input: z.input<InstanceType<typeof LocaltaskRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskRemoveAction>['_input']>);
      const path = `/api/localtasks/item`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "purge": inp["purge"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskRemoveAction>['run']>>;
    },
    // action: localtask.reorder
    async reorder(input: z.input<InstanceType<typeof LocaltaskReorderAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskReorderAction>['_input']>);
      const path = `/api/localtasks/reorder`;
      const body = { "id": inp["id"], "beforeId": inp["beforeId"], "afterId": inp["afterId"], "before-id": inp["before-id"], "after-id": inp["after-id"], "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskReorderAction>['run']>>;
    },
    // action: localtask.search
    async search(input?: z.input<InstanceType<typeof LocaltaskSearchAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskSearchAction>['_input']>);
      let path = `/api/localtasks/search`;
      const q = new URLSearchParams();
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["q"] !== undefined) q.set("q", String(inp["q"]));
      if (inp["status"] !== undefined) q.set("status", String(inp["status"]));
      if (inp["sort"] !== undefined) q.set("sort", String(inp["sort"]));
      if (inp["limit"] !== undefined) q.set("limit", String(inp["limit"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskSearchAction>['run']>>;
    },
    // action: localtask.show
    async show(input: z.input<InstanceType<typeof LocaltaskShowAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskShowAction>['_input']>);
      let path = `/api/localtasks/item`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskShowAction>['run']>>;
    },
    // action: localtask.sync-queues
    async syncQueues() {
      const path = `/api/localtask/queues/sync`;
      return (await transport.request("POST", path, undefined)) as Awaited<ReturnType<InstanceType<typeof LocaltaskSyncQueuesAction>['run']>>;
    },
    // action: localtask.task.restore
    async restore(input: z.input<InstanceType<typeof LocaltaskTaskRestoreAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskTaskRestoreAction>['_input']>);
      const path = `/api/localtasks/tasks/restore`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskTaskRestoreAction>['run']>>;
    },
    // action: localtask.tasks
    async tasks(input?: z.input<InstanceType<typeof LocaltaskTasksAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskTasksAction>['_input']>);
      let path = `/api/localtasks/tasks`;
      const q = new URLSearchParams();
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["status"] !== undefined) q.set("status", String(inp["status"]));
      if (inp["q"] !== undefined) q.set("q", String(inp["q"]));
      if (inp["limit"] !== undefined) q.set("limit", String(inp["limit"]));
      if (inp["deleted"] !== undefined) q.set("deleted", String(inp["deleted"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskTasksAction>['run']>>;
    },
    // action: localtask.timegoal-log
    async timegoalLog(input: z.input<InstanceType<typeof LocaltaskTimegoalLogAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskTimegoalLogAction>['_input']>);
      let path = `/api/localtasks/timegoal-log`;
      const q = new URLSearchParams();
      if (inp["id"] !== undefined) q.set("id", String(inp["id"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["key"] !== undefined) q.set("key", String(inp["key"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof LocaltaskTimegoalLogAction>['run']>>;
    },
    // action: localtask.topic.add
    async topicAdd(input: z.input<InstanceType<typeof LocaltaskTopicAddAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskTopicAddAction>['_input']>);
      const path = `/api/localtasks/topic`;
      const body = { "cwd": inp["cwd"], "summary": inp["summary"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskTopicAddAction>['run']>>;
    },
    // action: localtask.topic.remove-many
    async topicRemoveMany(input?: z.input<InstanceType<typeof LocaltaskTopicRemoveManyAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskTopicRemoveManyAction>['_input']>);
      const path = `/api/localtasks/topics/remove`;
      const body = { "keys": inp["keys"], "cwds": inp["cwds"], "all": inp["all"], "force": inp["force"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskTopicRemoveManyAction>['run']>>;
    },
    // action: localtask.topic.remove
    async topicRemove(input?: z.input<InstanceType<typeof LocaltaskTopicRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskTopicRemoveAction>['_input']>);
      const path = `/api/localtasks/topic`;
      const body = { "cwd": inp["cwd"], "key": inp["key"], "force": inp["force"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskTopicRemoveAction>['run']>>;
    },
    // action: localtask.update
    async localtaskUpdate(input: z.input<InstanceType<typeof LocaltaskUpdateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskUpdateAction>['_input']>);
      const path = `/api/localtasks/item`;
      const body = { "id": inp["id"], "text": inp["text"], "cwd": inp["cwd"], "key": inp["key"], "duration": inp["duration"], "goal-prompt": inp["goal-prompt"], "goalPrompt": inp["goalPrompt"], "clear-goal": inp["clear-goal"], "clearGoal": inp["clearGoal"], "block-by": inp["block-by"], "blockBy": inp["blockBy"], "clear-block-by": inp["clear-block-by"], "clearBlockBy": inp["clearBlockBy"], "gate": inp["gate"], "project": inp["project"], "board": inp["board"], "promotePlan": inp["promotePlan"], "promote-plan": inp["promote-plan"], "fixedDraft": inp["fixedDraft"], "fixed-draft": inp["fixed-draft"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskUpdateAction>['run']>>;
    },
    // action: localtask.get
    async localtaskGet(input?: z.input<InstanceType<typeof LocaltaskGetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskGetAction>['_input']>);
      const path = `/api/localtasks/get`;
      const body = { "cwd": inp["cwd"], "timeout": inp["timeout"], "no-open": inp["no-open"], "param": inp["param"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskGetAction>['run']>>;
    },
    // action: localtask.preview
    async preview(input?: z.input<InstanceType<typeof LocaltaskPreviewAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof LocaltaskPreviewAction>['_input']>);
      const path = `/api/localtasks/preview`;
      const body = { "id": inp["id"], "cwd": inp["cwd"], "key": inp["key"], "text": inp["text"], "taskKey": inp["taskKey"], "repo": inp["repo"], "param": inp["param"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof LocaltaskPreviewAction>['run']>>;
    },
    // action: plugin.bind
    async pluginBind(input: z.input<InstanceType<typeof PluginBindAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginBindAction>['_input']>);
      const path = `/api/plugins/bind`;
      const body = { "id": inp["id"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginBindAction>['run']>>;
    },
    // action: plugin.candidates
    async candidates(input?: z.input<InstanceType<typeof PluginCandidatesAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginCandidatesAction>['_input']>);
      let path = `/api/plugins/candidates`;
      const q = new URLSearchParams();
      if (inp["pluginId"] !== undefined) q.set("pluginId", String(inp["pluginId"]));
      if (inp["q"] !== undefined) q.set("q", String(inp["q"]));
      if (inp["limit"] !== undefined) q.set("limit", String(inp["limit"]));
      if (inp["topic"] !== undefined) q.set("topic", String(inp["topic"]));
      if (inp["group"] !== undefined) q.set("group", String(inp["group"]));
      if (inp["repo"] !== undefined) q.set("repo", String(inp["repo"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginCandidatesAction>['run']>>;
    },
    // action: plugin.check
    async pluginCheck(input?: z.input<InstanceType<typeof PluginCheckAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginCheckAction>['_input']>);
      const path = `/api/plugins/check`;
      const body = { "force": inp["force"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginCheckAction>['run']>>;
    },
    // action: plugin.context
    async context(input?: z.input<InstanceType<typeof PluginContextAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginContextAction>['_input']>);
      let path = `/api/plugins/context`;
      const q = new URLSearchParams();
      if (inp["topicKey"] !== undefined) q.set("topicKey", String(inp["topicKey"]));
      if (inp["groupKey"] !== undefined) q.set("groupKey", String(inp["groupKey"]));
      if (inp["repoKey"] !== undefined) q.set("repoKey", String(inp["repoKey"]));
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginContextAction>['run']>>;
    },
    // action: plugin.entries
    async entries(input?: z.input<InstanceType<typeof PluginEntriesAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginEntriesAction>['_input']>);
      let path = `/api/pretask/entries`;
      const q = new URLSearchParams();
      if (inp["topic"] !== undefined) q.set("topic", String(inp["topic"]));
      if (inp["group"] !== undefined) q.set("group", String(inp["group"]));
      if (inp["repo"] !== undefined) q.set("repo", String(inp["repo"]));
      if (inp["all"] !== undefined) q.set("all", String(inp["all"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginEntriesAction>['run']>>;
    },
    // action: plugin.file
    async file(input: z.input<InstanceType<typeof PluginFileAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginFileAction>['_input']>);
      let path = `/api/plugins/file`;
      const q = new URLSearchParams();
      if (inp["repoKey"] !== undefined) q.set("repoKey", String(inp["repoKey"]));
      if (inp["path"] !== undefined) q.set("path", String(inp["path"]));
      if (inp["maxBytes"] !== undefined) q.set("maxBytes", String(inp["maxBytes"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginFileAction>['run']>>;
    },
    // action: plugin.gettask
    async gettask(input?: z.input<InstanceType<typeof PluginGetTaskAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginGetTaskAction>['_input']>);
      let path = `/api/plugins/gettask`;
      const q = new URLSearchParams();
      if (inp["topic"] !== undefined) q.set("topic", String(inp["topic"]));
      if (inp["group"] !== undefined) q.set("group", String(inp["group"]));
      if (inp["repo"] !== undefined) q.set("repo", String(inp["repo"]));
      if (inp["taskId"] !== undefined) q.set("taskId", String(inp["taskId"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginGetTaskAction>['run']>>;
    },
    // action: plugin.list
    async pluginList() {
      const path = `/api/plugins`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginListAction>['run']>>;
    },
    // action: plugin.remove
    async pluginRemove(input: z.input<InstanceType<typeof PluginRemoveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginRemoveAction>['_input']>);
      const path = `/api/plugins/remove`;
      const body = { "id": inp["id"], "purge": inp["purge"], "safe": inp["safe"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginRemoveAction>['run']>>;
    },
    // action: plugin.rpc
    async rpc(input: z.input<InstanceType<typeof PluginRpcAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginRpcAction>['_input']>);
      const path = `/api/plugins/rpc`;
      const body = { "pluginId": inp["pluginId"], "method": inp["method"], "params": inp["params"], "ctx": inp["ctx"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginRpcAction>['run']>>;
    },
    // action: plugin.set-default
    async setDefault(input: z.input<InstanceType<typeof PluginSetDefaultAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginSetDefaultAction>['_input']>);
      const path = `/api/plugins/default`;
      const body = { "scopeKey": inp["scopeKey"], "entryId": inp["entryId"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginSetDefaultAction>['run']>>;
    },
    // action: plugin.set-hook
    async setHook(input: z.input<InstanceType<typeof PluginSetHookAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginSetHookAction>['_input']>);
      const path = `/api/plugins/hook`;
      const body = { "id": inp["id"], "hook": inp["hook"], "visible": inp["visible"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginSetHookAction>['run']>>;
    },
    // action: plugin.set-state
    async setState(input: z.input<InstanceType<typeof PluginSetStateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginSetStateAction>['_input']>);
      const path = `/api/plugins/state`;
      const body = { "id": inp["id"], "enabled": inp["enabled"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginSetStateAction>['run']>>;
    },
    // action: plugin.set-visibility
    async setVisibility(input: z.input<InstanceType<typeof PluginSetVisibilityAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginSetVisibilityAction>['_input']>);
      const path = `/api/plugins/visibility`;
      const body = { "scopeKey": inp["scopeKey"], "entries": inp["entries"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginSetVisibilityAction>['run']>>;
    },
    // action: plugin.task-created
    async taskCreated(input: z.input<InstanceType<typeof PluginTaskCreatedAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginTaskCreatedAction>['_input']>);
      const path = `/api/plugins/task-created`;
      const body = { "draftKey": inp["draftKey"], "taskId": inp["taskId"], "taskText": inp["taskText"], "topic": inp["topic"], "group": inp["group"], "repo": inp["repo"], "cwd": inp["cwd"], "boardKey": inp["boardKey"], "projectKey": inp["projectKey"], "status": inp["status"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginTaskCreatedAction>['run']>>;
    },
    // action: plugin.toolbar
    async toolbar(input?: z.input<InstanceType<typeof PluginToolbarAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginToolbarAction>['_input']>);
      let path = `/api/plugins/toolbar`;
      const q = new URLSearchParams();
      if (inp["topic"] !== undefined) q.set("topic", String(inp["topic"]));
      if (inp["group"] !== undefined) q.set("group", String(inp["group"]));
      if (inp["repo"] !== undefined) q.set("repo", String(inp["repo"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginToolbarAction>['run']>>;
    },
    // action: plugin.tree
    async tree(input: z.input<InstanceType<typeof PluginTreeAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginTreeAction>['_input']>);
      let path = `/api/plugins/tree`;
      const q = new URLSearchParams();
      if (inp["repoKey"] !== undefined) q.set("repoKey", String(inp["repoKey"]));
      if (inp["path"] !== undefined) q.set("path", String(inp["path"]));
      if (inp["showHidden"] !== undefined) q.set("showHidden", String(inp["showHidden"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginTreeAction>['run']>>;
    },
    // action: plugin.update
    async pluginUpdate(input: z.input<InstanceType<typeof PluginUpdateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginUpdateAction>['_input']>);
      const path = `/api/plugins/update`;
      const body = { "id": inp["id"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PluginUpdateAction>['run']>>;
    },
    // action: plugin.visibility
    async visibility(input: z.input<InstanceType<typeof PluginVisibilityAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PluginVisibilityAction>['_input']>);
      let path = `/api/plugins/visibility`;
      const q = new URLSearchParams();
      if (inp["scopeKey"] !== undefined) q.set("scopeKey", String(inp["scopeKey"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PluginVisibilityAction>['run']>>;
    },
    // action: pretask.draft
    async draft(input: z.input<InstanceType<typeof PretaskDraftAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PretaskDraftAction>['_input']>);
      const path = `/api/pretask/draft`;
      const body = { "entryId": inp["entryId"], "topic": inp["topic"], "group": inp["group"], "repo": inp["repo"], "values": inp["values"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PretaskDraftAction>['run']>>;
    },
    // action: timegoal.check
    async timegoalCheck(input: z.input<InstanceType<typeof TimegoalCheckAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof TimegoalCheckAction>['_input']>);
      let path = `/api/timegoals/check`;
      const q = new URLSearchParams();
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["task"] !== undefined) q.set("task", String(inp["task"]));
      if (inp["summary"] !== undefined) q.set("summary", String(inp["summary"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof TimegoalCheckAction>['run']>>;
    },
    // action: timegoal.clear
    async clear(input: z.input<InstanceType<typeof TimegoalClearAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof TimegoalClearAction>['_input']>);
      const path = `/api/timegoals`;
      const body = { "cwd": inp["cwd"] };
      return (await transport.request("DELETE", path, body)) as Awaited<ReturnType<InstanceType<typeof TimegoalClearAction>['run']>>;
    },
    // action: timegoal.list
    async timegoalList() {
      const path = `/api/timegoals/all`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof TimegoalListAction>['run']>>;
    },
    // action: timegoal.log
    async log(input: z.input<InstanceType<typeof TimegoalLogAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof TimegoalLogAction>['_input']>);
      let path = `/api/timegoals/log`;
      const q = new URLSearchParams();
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof TimegoalLogAction>['run']>>;
    },
    // action: timegoal.prune
    async timegoalPrune() {
      const path = `/api/timegoals/prune`;
      return (await transport.request("POST", path, undefined)) as Awaited<ReturnType<InstanceType<typeof TimegoalPruneAction>['run']>>;
    },
    // action: timegoal.set
    async timegoalSet(input: z.input<InstanceType<typeof TimegoalSetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof TimegoalSetAction>['_input']>);
      const path = `/api/timegoals`;
      const body = { "cwd": inp["cwd"], "duration": inp["duration"], "prompt": inp["prompt"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof TimegoalSetAction>['run']>>;
    },
    // action: timegoal.show
    async timegoalShow(input?: z.input<InstanceType<typeof TimegoalShowAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof TimegoalShowAction>['_input']>);
      let path = `/api/timegoals`;
      const q = new URLSearchParams();
      if (inp["cwd"] !== undefined) q.set("cwd", String(inp["cwd"]));
      if (inp["task"] !== undefined) q.set("task", String(inp["task"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof TimegoalShowAction>['run']>>;
    },
    // action: timegoal.update
    async timegoalUpdate(input: z.input<InstanceType<typeof TimegoalUpdateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof TimegoalUpdateAction>['_input']>);
      const path = `/api/timegoals`;
      const body = { "cwd": inp["cwd"], "prompt": inp["prompt"], "duration": inp["duration"] };
      return (await transport.request("PATCH", path, body)) as Awaited<ReturnType<InstanceType<typeof TimegoalUpdateAction>['run']>>;
    },
    // action: file.content
    async content(input: z.input<InstanceType<typeof FileContentAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof FileContentAction>['_input']>);
      const path = `/api/file/content/${encodeURIComponent(String(inp["fileId"]))}`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof FileContentAction>['run']>>;
    },
    // action: file.get
    async fileGet(input: z.input<InstanceType<typeof FileGetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof FileGetAction>['_input']>);
      let path = `/api/file/item`;
      const q = new URLSearchParams();
      if (inp["fileId"] !== undefined) q.set("fileId", String(inp["fileId"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof FileGetAction>['run']>>;
    },
    // action: file.openPath
    async openPath(input: z.input<InstanceType<typeof FileOpenPathAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof FileOpenPathAction>['_input']>);
      const path = `/api/file/open-path`;
      const body = { "path": inp["path"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof FileOpenPathAction>['run']>>;
    },
    // action: file.orphans
    async fileOrphans() {
      const path = `/api/file/orphans`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof FileOrphansAction>['run']>>;
    },
    // action: file.prune
    async filePrune(input?: z.input<InstanceType<typeof FilePruneAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof FilePruneAction>['_input']>);
      const path = `/api/file/prune`;
      const body = { "dry-run": inp["dry-run"], "dryRun": inp["dryRun"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof FilePruneAction>['run']>>;
    },
    // action: file.upload
    async upload(input?: z.input<InstanceType<typeof FileUploadAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof FileUploadAction>['_input']>);
      const path = `/api/file`;
      const body = { "path": inp["path"], "content": inp["content"], "name": inp["name"], "contentType": inp["contentType"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof FileUploadAction>['run']>>;
    },
    // action: skill.get
    async skillGet(input?: z.input<InstanceType<typeof SkillGetAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof SkillGetAction>['_input']>);
      let path = `/api/bundled/content`;
      const q = new URLSearchParams();
      if (inp["name"] !== undefined) q.set("name", String(inp["name"]));
      if (inp["ref"] !== undefined) q.set("ref", String(inp["ref"]));
      if (inp["group"] !== undefined) q.set("group", String(inp["group"]));
      if (inp["to"] !== undefined) q.set("to", String(inp["to"]));
      const query = q.toString();
      if (query) path += path.includes('?') ? '&' + query : '?' + query;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof SkillGetAction>['run']>>;
    },
    // action: skill.groups
    async groups() {
      const path = `/api/bundled/groups`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof SkillGroupsAction>['run']>>;
    },
    // action: skill.install
    async install(input?: z.input<InstanceType<typeof SkillInstallAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof SkillInstallAction>['_input']>);
      const path = `/api/bundled/install`;
      const body = { "name": inp["name"], "group": inp["group"], "to": inp["to"], "force": inp["force"], "all": inp["all"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof SkillInstallAction>['run']>>;
    },
    // action: skill.list
    async skillList() {
      const path = `/api/bundled`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof SkillListAction>['run']>>;
    },
    // action: prompt.registry
    async registry() {
      const path = `/api/prompt/registry`;
      return (await transport.request("GET", path)) as Awaited<ReturnType<InstanceType<typeof PromptRegistryAction>['run']>>;
    },
    // action: prompt.template.activate
    async activate(input: z.input<InstanceType<typeof PromptTemplateActivateAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PromptTemplateActivateAction>['_input']>);
      const path = `/api/prompt/template/activate`;
      const body = { "segment": inp["segment"], "id": inp["id"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PromptTemplateActivateAction>['run']>>;
    },
    // action: prompt.template.delete
    async delete(input: z.input<InstanceType<typeof PromptTemplateDeleteAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PromptTemplateDeleteAction>['_input']>);
      const path = `/api/prompt/template/delete`;
      const body = { "segment": inp["segment"], "id": inp["id"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PromptTemplateDeleteAction>['run']>>;
    },
    // action: prompt.template.save
    async save(input: z.input<InstanceType<typeof PromptTemplateSaveAction>['_input']>) {
      const inp = input ?? ({} as z.input<InstanceType<typeof PromptTemplateSaveAction>['_input']>);
      const path = `/api/prompt/template/save`;
      const body = { "segment": inp["segment"], "id": inp["id"], "name": inp["name"], "text": inp["text"] };
      return (await transport.request("POST", path, body)) as Awaited<ReturnType<InstanceType<typeof PromptTemplateSaveAction>['run']>>;
    },
  };
}

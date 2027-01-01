// 任务行/主题的只读视图与队列内关系原语（#54）：normalizeTask（含 ready 徽标）、topicView、
// 跨队列依赖解析器（foreignResolver）、队列内关系清单（queueRelationsOf）与搬家（relocateTask）。
import { existsSync } from 'node:fs';
import { badInput, notFound } from '../../../core/errors.js';
import { sanitizeTaskGoal } from '../../goals/taskgoal.js';
import { normalizeBlockBy, isReadyToClaim } from '../dag.js';
import { topicKeyFor, resolveTaskKey } from '../paths.js';
import { parseStampMs, stampNow } from '../infra/store-io.js';
import { topics as topicsRepo, tasks as tasksRepo, links as linksRepo, db } from '../infra/repo/index.js';
import { isPending } from '../../../shared/task-status.js';
import { isLinkKind } from '../../../shared/links/kinds.js';
import { roundOfReopenCount } from '../../../core/db/task-round.js';
import { lineageTreeOf, renderLineageTree } from './lineage-tree.js';
import type { ChainTreeNode } from './lineage-tree.js';
import type { ReadyOpts } from '../../../core/workflow/readiness.js';
import type { TaskObject } from '../infra/repo/rows.js';
import type { ChainLinkNode, ChildLinkNode } from '../infra/repo/links.js';

// 谱系树的对外口径仍在 task-view 上（历史调用方从这里取），实现已拆到 lineage-tree.ts 压行数。
export type { ChainTreeNode };
export { renderLineageTree };

/** normalizeTask / topicView 的入参任务行（JSON 形态 → any）。 */
export type TaskInput = any;

/** normalizeTask 的出站形状（结构在函数体内逐字保留）。 */
export type NormalizedTask = ReturnType<typeof normalizeTask>;

/** relocateTask 的出站形状。 */
export interface RelocateResult {
  topic: any;
  task: TaskObject;
  oldId: number;
  newId: number;
}

/** 领取耗时（秒）：发布 → 被领取的时间差。由 createdAt / consumedAt 现算，不存会漂移的副本。
 *  只有真的被领走的才有值；还没被领的返回 null（由使用方按当前时间算）。 */
function pickupSecOf(t: TaskInput): number | null {
  // 不按 status 判：没被领过的行 consumedAt 本来就是空串，parseStampMs 会返回 NaN。
  // 拿 status 当闸门会变成第二个真值源（词表一改就失准）。
  if (!t) return null;
  const created = parseStampMs(t.createdAt);
  const consumed = parseStampMs(t.consumedAt);
  if (!Number.isFinite(created) || !Number.isFinite(consumed)) return null;
  return Math.max(0, Math.round((consumed - created) / 1000));
}

// 跨队列依赖引用（"topicKey:id"）是**绝对地址**——任务搬家后依然有效；
// 本地数字 id 是**队列内相对地址**——搬走就断了。队列内语义的判定全靠这条分界。
const isForeignDep = (d: unknown): boolean => typeof d === 'string' && d.includes(':');

/**
 * 队列内语义的关系清单（跨队列搬任务搬不动的那些）：
 *   - 自己的上游依赖（本地 id）
 *   - 自己是闸门（挡本队列后续任务）
 *   - 被本队列其他任务依赖（本地 id）
 * 外来引用（"topicKey:id"）是绝对的，搬家后依然成立，不算 blocker。
 */
export function queueRelationsOf(topic: any, task: TaskInput): string[] {
  const rel: string[] = [];
  const self = Number(task.id);
  const localDeps = (task.blockBy || []).filter((d: unknown) => !isForeignDep(d) && Number(d) > 0);
  if (localDeps.length) rel.push(`上游依赖 #${localDeps.map((d: unknown) => Number(d)).join(', #')}`);
  if (task.blocksFollowing) rel.push('它是闸门（挡住本队列后续任务）');
  const dependents = (topic.tasks || []).filter(
    (x: any) => x !== task && !x.deletedAt && (x.blockBy || []).some((d: unknown) => !isForeignDep(d) && Number(d) === self),
  );
  if (dependents.length) rel.push(`被 #${dependents.map((x: any) => x.id).join(', #')} 依赖`);
  return rel;
}

/**
 * 把任务行搬到目标主题（改归属项目 = 换队列）。同一主题 → 原样返回 null（不搬）。
 * **必须在调用方的事务里**（repo 方法嵌套进外层 tx 自动降级 SAVEPOINT）。
 *
 * 原地搬（v28 定案）：`advanceSeq` 整行换一对 (repo_topic_id, seq)，行主键不变——
 * 附件 / 正文块 / 目标 / 谱系边全部自动跟行走。**不派生、不写 task_links**：搬队列
 * 不是派生（同一件活儿换地址，不产生新的工作单元），谱系表只记「产生了新活儿」的边
 * （feedback / comment / fork）。ext_move_from 记来源审计；旧 seq 在源队列退役。
 *
 * 引用修复：本地 id 依赖在搬前已被守卫拒绝；跨队列引用（含指向旧地址的 "fromKey:oldSeq"）
 * 在搬完统改写到新地址，编排连线不断。
 */
export function relocateTask(fromTopic: any, seq: number | string, moveTo: any): RelocateResult | null {
  const toCwd = String(moveTo?.cwd || '').trim();
  if (!toCwd) return null;
  const toKey = topicKeyFor(toCwd);
  if (toKey === fromTopic.key) return null;
  const target = topicsRepo.ensureTopic(toKey, { cwd: toCwd, name: moveTo.name || '' });
  const oldSeq = Number(seq);
  const src = tasksRepo.getTaskRow(fromTopic.id, oldSeq);
  if (!src) return null;

  // 1. 原地换归属：新号在目标队列原子取号，rowid 不变
  const newSeq = tasksRepo.advanceSeq(src.row.id, target.id);

  // 2. 跨队列引用改写：指向旧地址的 "fromKey:oldSeq" → 新地址。
  //    #200 对抗审查：只取两列（不再把全部正文拖进内存）；子串命中后再按 blockBy 精确过滤
  for (const row of db().all('SELECT repo_topic_id FROM tasks WHERE ext LIKE :pat', {
    pat: '%' + fromTopic.key + ':' + oldSeq + '%',
  })) {
    for (const other of tasksRepo.listTaskRowsByTopic(Number(row.repo_topic_id))) {
      if (!Array.isArray(other.task.blockBy) || !other.task.blockBy.some((d: unknown) => String(d).includes(':'))) continue;
      const from = fromTopic.key + ':' + oldSeq;
      const to = toKey + ':' + newSeq;
      if (!other.task.blockBy.some((d: unknown) => String(d) === from)) continue;
      tasksRepo.updateTask(Number(row.repo_topic_id), other.task.id, {
        blockBy: other.task.blockBy.map((d: unknown) => (String(d) === from ? to : d)),
      });
    }
  }

  // 3. 审计 + 改组（#197：moveTo 带组就改组，否则组归属跟着行走——rowid 不变自动带上）。
  //    放在引用改写之后：moveFrom 里含旧地址，先写会让上面的 LIKE 扫描命中本行。
  tasksRepo.updateTask(target.id, newSeq, {
    moveFrom: { key: fromTopic.key, seq: oldSeq, at: stampNow() },
    ...(moveTo?.groupKey
      ? { groupTopicId: topicsRepo.ensureGroupTopic(String(moveTo.groupKey), String(moveTo.groupName || '')).id }
      : {}),
  });

  // 4. 队列顺序：源摘除、目标追加
  topicsRepo.mutateOrder(fromTopic.key, (order) => order.filter((x) => x !== oldSeq));
  topicsRepo.mutateOrder(toKey, (order) => {
    const list = [...order];
    const at = list.indexOf(newSeq);
    if (at >= 0) list.splice(at, 1);
    list.push(newSeq);
    return list;
  });

  topicsRepo.updateTopic(fromTopic.key, { bumpRevision: true });
  topicsRepo.updateTopic(toKey, { bumpRevision: true });
  return {
    topic: topicsRepo.getTopic(toKey),
    task: tasksRepo.getTaskRow(target.id, newSeq)!.task,
    oldId: oldSeq,
    newId: newSeq,
  };
}

/** 跨队列 blockBy 解析：按 topicKey 找任务（已删/迁出走 null → fail-open）。
 *  T03：直接查库（不喂 store 快照）—— 依赖判定永远看最新一行。 */
export function foreignResolver(): (topicKey: string, taskId: number | string) => any | null {
  return (topicKey, taskId) => {
    const topic = topicsRepo.getTopic(String(topicKey));
    if (!topic) return null;
    const task = (topic.tasks || []).find((x: any) => Number(x.id) === Number(taskId));
    if (!task || task.deletedAt || task.migratedTo) return null;
    return task;
  };
}

// 组任务标注（#85）：归属来自库内关联，由 TASK_SELECT 的 JOIN 带出
// （task.boardKey = topics.group_key）；没有 group_key → ''（= 纯仓库任务）。
// 正文 frontmatter 不再解析（迁移/提交时 `---` 头已剥掉）。
function boardMarkOf(t: TaskInput): string {
  return String((t as any).boardKey ?? '').trim();
}

export function normalizeTask(t: TaskInput, siblings?: any[] | null, readyOpts: ReadyOpts = {}): Record<string, any> {
  const blockBy = normalizeBlockBy(t.blockBy, t.id);
  const blocksFollowing = !!t.blocksFollowing;
  const base: Record<string, any> = {
    id: Number(t.id) || 0,
    // 全局行主键：面板拼 nxkv://task/<id> 与按行反查任务都用它（seq 只是队列内编号）
    rowId: Number((t as any).rowId) || 0,
    text: String(t.text ?? ''),
    // 状态词表：pending / claimed / done / cancelled（权威见 src/shared/task-status.js）。
    // **不认识的词原样透出**，不做「归一成 pending」的兜底 —— 兜底等于把没见过的状态
    // 变成可领取任务（agent 会把已完成的活儿再干一遍）。旧词（consumed/archived）
    // 在过渡期同样原样透出（导入路径统一走 import-json 的 mapLegacyStatus）。
    status: String(t.status ?? '') || 'pending',
    roundSummary: String(t.roundSummary ?? ''),
    createdAt: String(t.createdAt ?? ''),
    consumedAt: String(t.consumedAt ?? ''),
    // 领取耗时：从发布到被领取过了多久（秒）。还没被领的是 null。
    pickupSec: pickupSecOf(t),
    // 领取审计：这条**从哪个池**被领走（local/global）、**被谁**领走（领取方的目录）。
    claimedFrom: String(t.claimedFrom ?? ''),
    claimedBy: String(t.claimedBy ?? ''),
    claimedByName: String(t.claimedByName ?? ''),
    // 软删除标记：删除不再不可逆（可 restore 回来）。词汇与同仓 timegoal 对齐
    // （那边叫 archivedAt + 保留期 + purge）。
    deletedAt: String(t.deletedAt ?? ''),
    // 来源标记：云端清单迁入的任务带 'cloud'（面板据此渲染「来自云端」徽标）
    from: String(t.from ?? ''),
    // 组任务标注（#85）：面板创建写 board id，也可能有手写 key/name；'' = 纯项目任务。
    boardMark: boardMarkOf(t),
    // #197：归属关联透传（repo topic 必填 / group topic 可空），前端与交付上下文直接读
    repoTopicId: Number((t as any).repoTopicId ?? 0),
    groupTopicId: (t as any).groupTopicId != null ? Number((t as any).groupTopicId) : null,
    repoKey: String((t as any).repoKey ?? ''),
    boardKey: String((t as any).boardKey ?? ''),
    // 迁出标记：本机 → 云端迁移后原条目保留在此，作为 tombstone（可撤销/移除）。
    // 带 migratedTo 的任务**不再算待领取**（不会被派发给 agent，也不再进看板的
    // 待领取列）——它只是一条「去哪了」的记录。结构 {side:'cloud', topic, targetId, at}。
    migratedTo: t.migratedTo && typeof t.migratedTo === 'object' ? t.migratedTo : null,
    // 任务级 timegoal 声明（add --duration/--goal-prompt 落下来的）：
    // { duration: '2h'（人类写法原文）, prompt: '发布方附加要求' }。领取时刻起表
    // （起点 = consumedAt，goal 落 timegoals.json 的任务维度），交付文本里带 check 指令。
    timegoal: sanitizeTaskGoal(t.timegoal),
    // 完成标记（localtask done 写入）：带时间目标的任务未到点会被拒绝，写不进来。
    completedAt: String(t.completedAt ?? ''),
    // ─── 过渡别名（T03 之后删除）───────────────────────────────────────
    // 规范叫法是 doneAt + feedback；JSON 过渡期字段还是 completedAt / roundSummary，
    // 这里补上规范名让 API 使用方不必记两套名字。**写路径只有旧名**，别名只读。
    doneAt: String(t.completedAt ?? ''),
    feedback: String(t.roundSummary ?? ''),
    // 重开轨迹（#74）：就地重开，历史进 history[]（origin / reopen / comment 链节点）。
    //   forkOf / forkKind / supersededBy / archived* 是旧派生与归档残留字段，仅兼容旧数据；
    //   新反馈派生不再写 forkOf。
    // 被取代标记：派生模型里 = 取代本任务的新任务编号（数字）；迁移来的旧数据可能是对象
    supersededBy:
      typeof t.supersededBy === 'object' && t.supersededBy !== null
        ? t.supersededBy
        : t.supersededBy != null && t.supersededBy !== ''
          ? Number(t.supersededBy) || t.supersededBy
          : null,
    archivedAt: String(t.archivedAt ?? ''),
    archivedReason: String(t.archivedReason ?? ''),
    // 固定草稿态：plan 任务保存后保持草稿（不自动转 pending）
    fixedDraft: !!t.fixedDraft,
    reopenCount: Number(t.reopenCount) || 0,
    // 派生子任务数（#144）：>0 = 已有后续轮次/评论派生——反馈入口只在链尖显示
    childCount: Number(t.childCount) || 0,
    // 派生的「下一轮」数（#172）：feedback 边数（旧称 reopen）——>0 = 本条已被下一轮取代（不是链尖）。
    // 进程面板据此只留链尖；comment / feedback 边（旁支新活）不计入。
    childRoundCount: Number(t.childRoundCount) || 0,
    // 链上第几轮（#122 进程面板「楼数」）：根任务 = 1，派生 = 来源 + 1。库里存 round 列，
    // JSON 形态只带 reopenCount = round-1，这里换算回来供前端按楼搜索。
    round: roundOfReopenCount(t.reopenCount),
    // DAG / 闸门（#34）：blockBy=依赖 id；blocksFollowing=挡住数组其后所有 pending
    blockBy,
    blocksFollowing,
  };
  // ready：待领取且未被依赖/闸门挡住（面板徽标用）；给 siblings 才算得准
  // 跨队列依赖靠 readyOpts.resolveForeign（list/get 带 store 时传入）
  if (Array.isArray(siblings) && base.status === 'pending' && !base.deletedAt && !base.migratedTo) {
    base.ready = isReadyToClaim(t, siblings, readyOpts);
  } else if (base.status === 'pending' && !base.deletedAt && !base.migratedTo) {
    base.ready = blockBy.length === 0 && !blocksFollowing ? true : undefined;
  } else {
    base.ready = false;
  }
  return base;
}

// pending 的统一判据（**正判定**）：`status === 'pending'` 且未删除、未迁出。
// 迁出（tombstone）不算活——它不会被派发，也不该阻塞主题删除或挡住 prune。
//
// 权威实现在 src/shared/task-status.js，这里只做转发。**别再在这里写第二份判断**。
export { isPending };

// 主题的截止时刻（epoch ms）。优先用 waitingUntilMs（毫秒精度，新数据都有），
// 老数据没有这个字段时才回退解析 waitingUntil 字符串（秒级精度）。
export function deadlineMsOf(t: any): number {
  if (!t) return NaN;
  if (Number.isFinite(t.waitingUntilMs) && t.waitingUntilMs > 0) return t.waitingUntilMs;
  return parseStampMs(t.waitingUntil);
}

// 主题是否「真的有人在等」——**必须看截止时刻，不能只看 waiting 标志**。
//
// waiting 标志由 wait 进程写入、结束时复位；进程被强杀时 finally 不执行，标志会
// **永久残留**，面板就一直显示「等待中」。判据：waiting 为真**且**截止时刻还没过
// （已过 = 那个 wait 本来也该收尾了，此时的 waiting 是残留）。
export function isLiveWaiting(t: any, nowMs: number = Date.now()): boolean {
  if (!t || !t.waiting) return false;
  const until = deadlineMsOf(t);
  if (!Number.isFinite(until)) return false; // 没有截止时刻 = 脏数据，不算等待中
  return until > nowMs;
}

/** taskChain 的寻址入参。 */
export interface TaskChainInput {
  id?: number | string;
  cwd?: string;
  key?: string;
}

export function topicView(t: any, repoCtx: any = null, readyOpts: ReadyOpts = {}): Record<string, any> {
  const tasks = t.tasks.map((x: any) => normalizeTask(x, t.tasks, readyOpts));
  const live = isLiveWaiting(t);
  return {
    key: t.key,
    cwd: t.cwd || '',
    // 目录还在不在：临时目录被删 / 外接盘未挂载 / 测试残留都会让 cwd 失效。
    // UI 与 prune --missing-dir 都靠它判断「这条主题是幽灵还是真的」。
    cwdExists: !!t.cwd && existsSync(String(t.cwd)),
    name: String((repoCtx && repoCtx.name) || t.name || ''),
    summary: t.summary || '',
    // 提交方（add --summary）留下的补充说明：与 agent 的「当前现状」分开存，
    // 两个写入者不再抢同一个字段（否则面板上的现状会乱跳）。
    submitSummary: t.submitSummary || '',
    // 这个队列被哪些路径用过（队列按目录名识别，同名目录共用）
    cwds: Array.isArray(t.cwds) && t.cwds.length ? t.cwds.slice() : t.cwd ? [t.cwd] : [],
    // 仓库上下文（来自 repos 模块的本地登记）：目录对得上已登记仓库时带出仓库信息；
    // 对不上就是 null（没登记过的目录很正常，不该因此报错）。
    repo: repoCtx || null,
    // waiting 是**对外的真相**：僵尸标志在这里被抹平，面板才不会一直转圈
    waiting: live,
    // 残留标志单独透出，UI 可以说明"上次等待超时、进程已退出"而不是装作从没有过
    staleWaiting: !!t.waiting && !live,
    waitingUntil: t.waitingUntil || '',
    waitingUntilMs: Number(t.waitingUntilMs) || 0,
    waitingSince: t.waitingSince || '',
    cancelRequested: !!t.cancelRequested,
    // 手动登记的目录（面板「添加目录」）：空主题也不被 prune 清掉
    manual: !!t.manual,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    pending: tasks.filter(isPending).length,
    // 开/关两个计数分开给（Kanboard 的 nb_open_tasks / nb_closed_tasks）：
    // 「已领」与「已完成」是两个词，计数也分开（旧口径把两者算在一起）。
    claimed: tasks.filter((x: any) => x.status === 'claimed' && !x.deletedAt).length,
    done: tasks.filter((x: any) => x.status === 'done' && !x.deletedAt).length,
    // 软删除的条数（还在队列里，可恢复）
    deleted: tasks.filter((x: any) => !!x.deletedAt).length,
    total: tasks.length,
    tasks,
  };
}


// 链原语：
//   resolveForkRef —— 发布侧：裸数字（同主题）/'key:id'（跨主题）规范化 + 验证父任务存在
//   forkRow        —— 按引用取行（内部；软删/迁出不算存在）

function forkRow(ref: unknown): { topic: any; task: any } | null {
  const m = /^(.+):(\d+)$/.exec(String(ref || ''));
  if (!m) return null;
  const topic = topicsRepo.getTopic(m[1]!);
  if (!topic) return null;
    const task = (topic.tasks || []).find(
      (x: any) => Number(x.id) === Number(m![2]) && !x.deletedAt && !x.migratedTo,
    );
  return task ? { topic, task } : null;
}

/** 发布侧把 forkOf 引用规范化成 'key:id'。父任务不存在直接报错（链就是拿来查的，虚链没意义）。 */
export function resolveForkRef(raw: unknown, defaultKey?: string): string {
  const s = String(raw ?? '').trim();
  if (!s) throw badInput('forkOf 不能为空');
  const m = /^(.+):(\d+)$/.exec(s);
  const key = m ? m[1]! : String(defaultKey || '');
  const id = Number(m ? m[2] : s);
  if (!key) throw badInput(`forkOf 跨主题引用必须带主题: ${s}（'key:id'）`);
  if (!Number.isFinite(id) || id <= 0) {
    throw badInput(`forkOf 无法解析: ${s}（裸数字=同主题父任务编号，或 'key:id'=跨主题）`);
  }
  if (!forkRow(`${key}:${id}`)) {
    throw badInput(`forkOf 指向的任务不存在: ${key}:${id}`);
  }
  return `${key}:${id}`;
}

// 链条节点的人读视图：不吐正文全文（链上可能一长串），给首行节选。
function chainLite(topic: any, t: any): Record<string, any> {
  const firstLine =
    String(t.text ?? '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || '';
  return {
    key: topic.key,
    name: topic.name,
    id: Number(t.id) || 0,
    status: t.status,
    // 链上第几轮（#401 树行尾 Rxx 徽标 / 谱系图卡片）：根 = 1，反馈派生逐轮 +1
    round: roundOfReopenCount(t.reopenCount),
    // 原始边类型，**不翻译也不吞值**：fork / move 的节点也要原样带出，
    // 否则两个投影口径取值不同（链图显示裸串）。脏值仍被过滤，标签由渲染层查 LINK_LABEL。
    forkKind: isLinkKind(t.forkKind) ? String(t.forkKind) : '',
    forkOf: String(t.forkOf ?? ''),
    createdAt: String(t.createdAt ?? ''),
    excerpt: firstLine.replace(/^#+\s*/, '').slice(0, 100),
    // 评论锚（P3）：有锚的评论节点才带（面板给「定位」按钮用）
    anchor: t.anchor ?? undefined,
  };
}

/** taskChain 的出站形状。 */
export type TaskChainResult = Awaited<ReturnType<typeof taskChain>>;

/** chainBrief 的祖先条目（含正文原文，供 round 段整链内联）。 */
export interface ChainBriefNode {
  id: number;
  round: number;
  title: string;
  summary: string;
  text: string;
  /** 全局行主键：附件边按它挂，链上每轮查附件要用（跨主题的 seq 不可靠） */
  rowId: number;
}

/** 交付模板 chain[] 的元素 = 祖先条目去掉 title/round/rowId、附一句该轮附件摘要（避开内置 helper round：裸写 {{round}} 会被当函数调用出 NaN）。 */
export type ChainTextNode = Omit<ChainBriefNode, 'round' | 'title' | 'rowId'> & {
  turnNo: number;
  attachLine: string;
};

/**
 * 交付用的轮次上下文：整条祖先链都带正文原文（root → parent 正序，不含本轮），
 * root 另出完整谱系树（含旁支后代）+ 其缩进文本。祖先链一次递归查询已由 chainOf 拿到；
 * 每个祖先各读一次行取正文/summary（同一行两字段一次读齐）。
 * parent / root / rootText 供模板讲「直接来源 / 整棵任务树」——root 与 chain 首端同源，不是额外查询。
 * @returns 第 1 轮或读不到 → null
 */
export async function chainBrief({ id, cwd, key }: TaskChainInput = {}): Promise<{
  round: number;
  kind: string;
  parent: ChainBriefNode | null;
  root: ChainTreeNode | null;
  rootText: string;
  chain: ChainTextNode[];
} | null> {
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) return null;
  const k = resolveTaskKey({ key, cwd });
  const t = topicsRepo.getTopic(k);
  if (!t) return null;
  const self = (t.tasks || []).find((x: any) => Number(x.id) === want && !x.deletedAt && !x.migratedTo);
  if (!self) return null;
  const round = roundOfReopenCount(self.reopenCount);
  if (round <= 1) return null;
  const selfRow = tasksRepo.getTaskRow(t.id, want);
  if (!selfRow) return null;

  // 祖先：depth 1 = 直接父，depth 最大 = 根。一次递归查询，不循环。
  const { ancestors } = linksRepo.chainOf(selfRow.row.id);
  if (!ancestors.length) return null;
  const briefOf = (link: ChainLinkNode): ChainBriefNode | null => {
    const w = tasksRepo.getTaskRowById(link.id);
    if (!w) return null;
    const firstLine = String(w.task.text ?? '')
      .split('\n')
      .map((l: string) => l.trim())
      .find(Boolean) || '';
    return {
      id: Number(w.task.id),
      rowId: Number(w.row.id),
      round: roundOfReopenCount(w.task.reopenCount),
      title: firstLine.replace(/^#+\s*/, '').slice(0, 80),
      summary: String(w.task.roundSummary ?? '').trim(),
      text: String(w.task.text ?? '').trim(),
    };
  };
  // ancestors 按 depth 升序（1 = 直接父，末位 = 根）。每个祖先只读一次行：
  // nearToFar[0] 是 parent、末位是 root（保持原语义）；chain 反转成 root → parent 供正文整链内联。
  const nearToFar = ancestors.map((link) => briefOf(link));
  const parentBrief = nearToFar[0] ?? null;
  const ordered = nearToFar.filter((b): b is ChainBriefNode => !!b).reverse();
  // 每轮附一句附件摘要（#177）：历史轮的附件不在本轮 attach 段里，没有这行 agent 只能看到正文里的裸 fileId。
  let attachLines: string[] = [];
  try {
    // ops/attach 反向依赖 service，静态 import 会成环
    const { attachLinesOfRows } = await import('../ops/attach.js');
    attachLines = await attachLinesOfRows(ordered.map((b) => b.rowId));
  } catch {
    attachLines = []; // 附件是加分项：读不到不影响原文链
  }
  const chain: ChainTextNode[] = ordered.map((b, i) => ({
    id: b.id,
    turnNo: b.round,
    text: b.text,
    summary: b.summary,
    attachLine: attachLines[i] || '',
  }));

  // 整棵树：从 root（ancestors 末位）向下展开所有后代。childLinks 按 id 建索引，
  // 递归时同一节点只查一次子边（一父约束下一棵树每个节点恰好一条入边）。
  const rootLink = ancestors[ancestors.length - 1]!;
  const childIndex = new Map<number, ChildLinkNode[]>();
  const collect = (id: number): void => {
    if (childIndex.has(id)) return;
    const kids = linksRepo.childLinks(id);
    childIndex.set(id, kids);
    for (const c of kids) collect(Number(c.srcId));
  };
  collect(Number(rootLink.id));
  const root = lineageTreeOf(Number(rootLink.id), Number(selfRow.task.id), childIndex);

  return {
    round,
    // 直接来源边的类型，决定交付段用哪套文案；chainOf 已带出，零额外查询。
    kind: String(ancestors[0]?.type || ''),
    parent: parentBrief ? { ...parentBrief } : null,
    root,
    rootText: renderLineageTree(root),
    chain,
  };
}


/** 任务链查询（T04 派生模型）：链 = task_links（唯一来源），不再读 history[] / forkOf。 */
export async function taskChain({ id, cwd, key }: TaskChainInput = {}): Promise<Record<string, any>> {
  const k = resolveTaskKey({ key, cwd });
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  const t = topicsRepo.getTopic(k);
  if (!t) throw notFound('主题不存在: ' + k);
  const self = (t.tasks || []).find((x: any) => Number(x.id) === want && !x.deletedAt && !x.migratedTo);
  if (!self) throw notFound('任务不存在或已删除: #' + want);

  const selfRow = tasksRepo.getTaskRow(t.id, want)!;
  const { ancestors: ancestorLinks, descendants: descendantLinks } = linksRepo.chainOf(selfRow.row.id);

  // 节点 = 链上每一代任务（每轮一条，seq 做面板 key），从根排到叶；自己是"当前尖"
  // wrapper = getTaskRowById 的返回（{ row, task }）；row.topicId 是主题内部 id
  // 链边类型（feedback=反馈轮次 / comment=评论旁支）从**边**上取——旧 forkKind 字段多半是空的，
  // 空着的话面板每格都显示成「起点」（#172）。
  const nodeOf = (wrapper: any, linkType?: string): Record<string, any> => {
    // 归属主题只要 key/name（chainLite 不用别的）：装载整条队列会按节点数反复付全额，
    // 反馈链越长越慢（#413 的服务端主因）——取轻量身份，不装任务。
    const owner = topicsRepo.getTopicBriefById(wrapper.row.topicId);
    const lite = chainLite(owner || { key: k, name: t.name }, wrapper.task);
    return {
      ...lite,
      forkKind: linkType || lite.forkKind || '',
      at: String(wrapper.task.createdAt || ''),
      current: Number(wrapper.task.id) === Number(selfRow.task.id),
    };
  };
  const upNodes = ancestorLinks.map((l: ChainLinkNode) => nodeOf(tasksRepo.getTaskRowById(l.id), l.type));
  const downNodes = descendantLinks.map((l: ChainLinkNode) => nodeOf(tasksRepo.getTaskRowById(l.id), l.type));
  const selfNode = nodeOf(selfRow);
  // 根 → … → 自己 → … → 叶（自己是"当前尖"；查询哪条，哪条就是尖）
  const nodes = [...upNodes, selfNode, ...downNodes].map(
    (n) => ({ ...n, current: n.id === Number(selfRow.task.id) || n.current })
  );

  // 祖先/子任务清单（旧字段形状保留：面板兼容）
  const ancestors = upNodes.map((n) => ({ key: n.key, name: n.name, id: n.id, status: n.status, forkKind: n.forkKind || '', forkOf: '', createdAt: n.createdAt, excerpt: n.excerpt }));
  const children = downNodes.map((n) => ({ key: n.key, name: n.name, id: n.id, status: n.status, forkKind: n.forkKind || '', forkOf: '', createdAt: n.createdAt, excerpt: n.excerpt }));

  // #245/#385 树 = **整棵谱系**：root 在上、含全部旁支。旧形状「祖先路径 + 自己的后代子树」
  // 在看旁支任务时会藏掉兄弟分支（同一父下其他反馈轮 / 评论），显示的其实是路径不是树。
  // root = 祖先链末位（无祖先 = 自己）；seen 防环（脏数据可造环）；限深 64 与 chainOf 的
  // SQL 同口径，到顶截断并在节点标 truncated（前端 / CLI 据此提示）。
  const MAX_TREE_DEPTH = 64;
  const buildSubtree = (taskId: number, linkType: string, seen: Set<number>, depth: number): Record<string, any> => {
    const w = tasksRepo.getTaskRowById(taskId);
    seen.add(Number(taskId));
    // 到深顶不再下钻；节点行还在（missing 也继续挂子树，免得中间被清就把整段抹掉）
    const kids = depth >= MAX_TREE_DEPTH
      ? []
      : linksRepo
          .childLinks(taskId)
          .filter((c) => !seen.has(Number(c.srcId)))
          .map((c) => buildSubtree(Number(c.srcId), c.type, seen, depth + 1));
    if (!w) return { id: taskId, missing: true, forkKind: linkType, children: kids };
    return {
      ...nodeOf(w, linkType),
      children: kids,
      ...(depth >= MAX_TREE_DEPTH ? { truncated: true } : {}),
    };
  };
  const rootLink = ancestorLinks.at(-1);
  const tree: Record<string, any> = buildSubtree(
    Number(rootLink ? rootLink.id : selfRow.row.id),
    rootLink ? String(rootLink.type || '') : '',
    new Set<number>(),
    0,
  );

  return {
    status: 'ok',
    key: k,
    name: t.name,
    id: want,
    task: normalizeTask(self, t.tasks),
    nodes,
    tree,
    ancestors,
    children,
    // T04：轮次与派生来源（CLI localtask chain 输出用）
    round: roundOfReopenCount(self.reopenCount),
    derivedFrom: upNodes.length
      ? `${upNodes.at(-1)!.id} @ ${upNodes.at(-1)!.name}（${ancestorLinks.at(-1)?.type || 'feedback'}）`
      : null,
    childCount: children.length,
  };
}

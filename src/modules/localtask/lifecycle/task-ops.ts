// （#54 自 service.js 拆出）单条任务的查/增/改：getTask、addTask（waiter 唤醒链 +
// 投递与唤醒）、updateTask（正文/时间目标/DAG 依赖/改归属搬家）。
import { badInput, notFound } from '../../../core/errors.js';
import { sanitizeTaskGoal } from '../../goals/taskgoal.js';
import { normalizeBlockBy, isReadyToClaim } from '../dag.js';
import { MAX_TEXT, normalizeSummary, normalizeText, stampNow } from '../infra/store-io.js';
import { openLocaltaskStore as openStore, topics as topicsRepo, tasks as tasksRepo, links as linksRepo, txw as tx, db } from '../infra/repo/index.js';
import { normalizeCwd, resolveTaskKey, topicKeyFor } from '../paths.js';
import { topicKeyOf } from '../../../core/topic-key.js';
import { normalizeTask, foreignResolver, queueRelationsOf, relocateTask, resolveForkRef } from './task-view.js';
import { takeTopicWaiter } from '../waiters.js';
import { nextRound, roundOfReopenCount } from '../../../core/db/task-round.js';
import { presence as presenceRepo } from '../infra/repo/index.js';

/** 任务寻址入参（--cwd/--key + --id）。 */
export interface TaskAddress {
  cwd?: string;
  key?: string;
  id?: number | string;
}

/** getTask 的出站形状（normalizeTask 视图 + key）。 */
export type GetTaskResult = Record<string, any>;

/** addTask 的选项。 */
export interface AddTaskInput {
  cwd?: string;
  summary?: string;
  text?: string;
  global?: boolean;
  timegoal?: unknown;
  blockBy?: unknown;
  blocksFollowing?: boolean;
  forkOf?: unknown;
  forkKind?: unknown;
}

/** 唤醒元数据（事务提交后 resolve waiter）。 */
interface WakeMeta {
  summary: string;
  from: string;
  byKey?: string;
  byName?: string;
  wake: (task: any) => void;
}

/** updateTask 的 goal 编辑参数（面板编辑页 / CLI --duration/--goal-prompt/--clear-goal）。 */
export interface UpdateTaskGoalInput {
  duration?: string | null;
  prompt?: string | null;
  clear?: boolean;
}

/** updateTask 的选项。 */
export interface UpdateTaskInput extends TaskAddress {
  text?: string;
  goal?: UpdateTaskGoalInput;
  blockBy?: unknown;
  clearBlockBy?: boolean;
  blocksFollowing?: boolean;
  moveTo?: any;
}

export async function getTask({ cwd: rawCwd, key: rawKey, id }: TaskAddress = {}): Promise<GetTaskResult> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  const { cwd } = normalizeCwd(rawCwd);
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  openStore();
  const t = topicsRepo.getTopic(key);
  const task = t && t.tasks.find((x: any) => Number(x.id) === want);
  if (!task) {
    const { notFound } = await import('../../../core/errors.js');
    throw notFound(`主题「${t ? t.name : cwd}」里没有 #${want} 任务`);
  }
  // key 一并回带：附件标注按 (topic.key, seq) 查 task_attach，不必再反查队列。
  return { ...normalizeTask(task), key };
}

/**
 * 向某主题（工作目录）的队列回填任务（#190 起只有目录队列，没有全局共享池）。
 * 若本进程正有阻塞中的 get（--timeout）在等该主题 → 直接投递并唤醒；否则入队堆积。
 */
export async function addTask({
  cwd: rawCwd,
  summary: rawSummary,
  text,
  timegoal: rawGoal,
  blockBy: rawBlockBy,
  blocksFollowing = false,
  forkOf: rawForkOf,
  forkKind: rawForkKind,
  groupKey: rawGroupKey,
  repoKey: rawRepoKey,
  groupName: rawGroupName,
  status: rawStatus,
} = {} as any): Promise<Record<string, any>> {
  // #197：归属落两条 topic 关联——repo topic（编号/领取按它）+ group topic（组归属）。
  const groupKey = String(rawGroupKey ?? '');
  const repoKey = String(rawRepoKey ?? '');
  const groupName = String(rawGroupName ?? '');
  const status = rawStatus === undefined || rawStatus === null || rawStatus === '' ? 'pending' : String(rawStatus);
  if (status !== 'pending' && status !== 'plan') {
    throw badInput(`任务状态只能是 pending 或 plan（收到 ${status}）`);
  }
  if (status === 'plan' && (rawBlockBy !== undefined && rawBlockBy !== null && String(rawBlockBy).trim() !== '' || blocksFollowing)) {
    throw badInput('草稿态（plan）任务不支持 blockBy / 闸门——先转待领取再设依赖');
  }
  const body = status === 'plan' && !String(text ?? '').trim() ? '' : normalizeText(text);
  const summary = normalizeSummary(rawSummary, { optional: true });
  // 任务级 timegoal 声明（--duration/--goal-prompt 落下来的）：校验在 sanitizeTaskGoal
  // （时长写法错误在**发布时报**，不在领取时报）；只带了 --goal-prompt 没带 --duration → 报错。
  // 时长只在发布时显式给——没有全局默认（曾有的 defaultDuration 已删，旧 store 里残留值忽略）。
  let timegoal: Record<string, any> | null = null;
  if (rawGoal !== undefined && rawGoal !== null) {
    timegoal = sanitizeTaskGoal(rawGoal);
  }

  openStore();
  // #190：只有目录队列。rawCwd 缺省时由 normalizeCwd 落到当前进程工作目录。
  const { cwd, name } = normalizeCwd(rawCwd);
  // #197：编号与领取仍按仓库队列（key 由 cwd 派生，与改造前一致）；
  // 组归属单独挂 group topic（组本身也是一个 topic），两条关联同时写。
  const key = topicKeyOf(cwd, '');
  const t: { id: number; name: string; summary?: string } = topicsRepo.ensureTopic(key, { cwd, name, repoKey });
  const groupTopicId = groupKey ? topicsRepo.ensureGroupTopic(groupKey, groupName).id : null;
  const tView = topicsRepo.getTopic(key)!;

  // 编号只在插入的同一个事务里取（insertTask 用 UPDATE ... RETURNING）。
  // 这里读 next_seq 只作为「探针」：让 blockBy 去掉自引用、让 DAG 就绪判断有个 id。
  const provisionalId = tasksRepo.nextSeq(t.id);
  // 链路（#69）：forkOf = 「这条从哪派生」。裸数字 = 同主题父任务编号；
  // 'key:id' = 跨主题。规范化成 'key:id' 存储，父任务必须真实存在（发布时报错）。
  // forkKind 缺省按 comment（评论/随手派生）——feedback 有自己的写入口（task-lifecycle）。
  let forkOf: { ref: string } | null = null; // 解析结果 { key, seq } —— 插入后写链
  let forkKind = '';
  // 楼数（#122）：schema 语义（v1.sql tasks.round）「派生任务 = 来源任务的 round + 1」。
  // 以前 add --fork-of 不带 round、落盘默认 1——链上第二轮会显示「1楼」，与 feedback
  // 写入口（task-lifecycle：新 round = 父 round + 1）不一致。发布时按父任务算好。
  let forkRound: number | undefined;
  if (rawForkOf !== undefined && rawForkOf !== null && String(rawForkOf).trim() !== '') {
    const ref = resolveForkRef(rawForkOf, key);
    forkOf = { ref };
    // 只认显式给出的 feedback / fork（旧值 reopen 等同 feedback）；其余（含历史用法、
    // 脏值）一律按 comment —— 搬队列不是派生（v28 起原地换归属），不经本入口。
    forkKind = rawForkKind === 'reopen' ? 'feedback'
      : rawForkKind === 'feedback' || rawForkKind === 'fork' ? String(rawForkKind)
      : 'comment';
    const at = ref.lastIndexOf(':');
    const parent = topicsRepo.getTopic(ref.slice(0, at));
    const prow = parent && (parent.tasks || []).find((x: any) => Number(x.id) === Number(ref.slice(at + 1)));
    // 派生节点的 round 是「链上第几楼」（父楼 + 1），与「反馈第几轮」是同一列、
    // 同一含义 —— 所以这里用 nextRound，与 deriveFeedback 同一个函数。
    if (prow) forkRound = nextRound(roundOfReopenCount(prow.reopenCount));
  }
  const taskDraft = {
    // 不写 id：真实编号由 insertTask 在事务内分配，避免事务外读号撞车
    text: body,
    // #197：组队列（可空）——组归属的唯一来源
    groupTopicId,
    status,
    timegoal,
    round: forkRound,
    blockBy: normalizeBlockBy(rawBlockBy, provisionalId),
    blocksFollowing: !!blocksFollowing,
    forkOf,
    forkKind,
    // 本地时区戳：与 claimed_at / done_at / feedback 的 createdAt 同一口径
    // （toISOString 是 UTC 墙上时间，会被 parseStampMs 当成本地时间——新任务看起来老了 8 小时）
    createdAt: stampNow(),
  };

  // 唤醒分两步：先在事务里完成「插入 + 领取标记 + 等待态清理」，提交后才 resolve
  // ——保证 wait 返回时数据必然一致（沿用旧本地路径的顺序）。
  // DAG：被挡住的新任务**不能**直接塞给 waiter——否则闸门/依赖形同虚设。
  let delivered = false;
  let task: any = null;
  let wakeMeta: WakeMeta | null = null;
  const readyOpts = { resolveForeign: foreignResolver() };
  const probe = normalizeTask({ ...taskDraft, id: provisionalId }, tView.tasks, readyOpts);
  // plan 是草稿：不进队列、不唤醒 waiter（即使 isReadyToClaim 未来放宽也必须显式挡住）。
  const canDeliver = status === 'pending' && isReadyToClaim(probe, tView.tasks, readyOpts);

  if (canDeliver) {
    const waiter = takeTopicWaiter(key);
    if (waiter) {
      wakeMeta = { summary: tView.summary || '', from: 'local', byKey: key, byName: tView.name, wake: waiter.resolve };
      delivered = true;
    }
  }

  tx(() => {
    const inserted = tasksRepo.insertTask(t.id, taskDraft);
    task = inserted.task;
    // 派生链：forkOf → addLink(src=新, dst=父)（T04：链 = task_links，不再存 ext_fork_of）
    // forkOf.ref = '父主题key:父seq'——父可能在别的主题，按 key 定位
    if (forkOf) {
      const at = forkOf.ref.lastIndexOf(':');
      const parentTopicKey = forkOf.ref.slice(0, at);
      const parentSeq = Number(forkOf.ref.slice(at + 1));
      const parentTopic = topicsRepo.getTopic(parentTopicKey)!;
      const parentRow = tasksRepo.getTaskRow(parentTopic.id, parentSeq)!;
      linksRepo.addLink({
        srcId: Number(
          (db().get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', {
            t: t.id,
            s: inserted.id,
          }) || {}).id
        ),
        dstId: parentRow.row.id,
        type: forkKind,
        atMs: Date.now(),
      });
    }
    // 队列顺序：追加到尾（JSON 数组 push 的等价物）
    topicsRepo.mutateOrder(key, (order) => {
      const list = [...order];
      const at = list.indexOf(inserted.id);
      if (at >= 0) list.splice(at, 1);
      list.push(inserted.id);
      return list;
    });
    // 提交方的补充说明写**自己的字段**（submitSummary），不再覆盖 summary。
    // summary 是「agent 当前现状」（由 setWaiting 写）——两个写入者抢同一个字段时，
    // 面板上"当前现状"一会儿是 agent 的、一会儿是提交者的，看着像乱跳。
    if (summary) topicsRepo.updateTopic(key, { submitSummary: summary });
    if (delivered && wakeMeta) {
      // 领取标记（带守卫的 UPDATE：pending ∧ 未删除 才会命中）
      const claimed = tasksRepo.claimTask(t.id, inserted.id, {
        summary: wakeMeta.summary,
        from: wakeMeta.from,
        byKey: wakeMeta.byKey,
        byName: wakeMeta.byName,
      });
      task = claimed || task;
      // 直接投递路径顺带清等待态（旧代码 t.waiting=false / waitingUntil=''）
      presenceRepo.setPresence(key, { waiting: false, untilMs: 0, sinceMs: 0, cancelRequested: false });
    }
    topicsRepo.updateTopic(key, { bumpRevision: true });
    return true;
  });
  if (wakeMeta && wakeMeta.wake) wakeMeta.wake(normalizeTask(task));

  // DAG 单一写路径：闸门/依赖经 Mutator 投影（fail-open，不挡入队）；plan 草稿不参与 DAG。
  if (status === 'pending' && (task.blocksFollowing || (task.blockBy && task.blockBy.length))) {
    try {
      const { syncNewTaskDag } = await import('../infra/writes.js');
      await syncNewTaskDag(key, task);
    } catch {
      /* ignore */
    }
  }

  return {
    status: 'ok',
    key,
    cwd,
    name: t.name,
    summary: t.summary,
    // key 一并回带：附件标注按 (topic.key, seq) 查 task_attach（与 getTask 同一口径）。
    task: { ...normalizeTask(task), key },
    delivered,
    queued: !delivered,
  };
}

// 编辑任务内容 + 时间目标声明。
//
// goal 参数（面板编辑页 / CLI --duration/--goal-prompt/--clear-goal 落下来的）：
//   { duration?: string, prompt?: string, clear?: boolean }
// 语义与发布端对齐——时长只在**未领取**时可改（领取即计时，起表后声明就是既成事实；
// 要调先 feedback 派生下一轮再对新任务设——派生不继承时间目标，见 #279）；pending 还没起表
//（ensureTaskGoal 在领取时刻才调），改声明不碰 timegoals.json；clear 与 duration 互斥不猜。
export async function updateTask({
  cwd: rawCwd,
  key: rawKey,
  id,
  text,
  goal,
  blockBy,
  clearBlockBy = false,
  blocksFollowing,
  moveTo,
  fixedDraft,
  promotePlan,
} = {} as any): Promise<Record<string, any>> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  const { cwd } = normalizeCwd(rawCwd);
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  const body = String(text ?? '').trim();
  const hasGoalInput = goal && (goal.clear || goal.duration != null || goal.prompt != null);
  const hasDagInput = clearBlockBy || blockBy !== undefined || blocksFollowing !== undefined;
  const hasFixedDraft = fixedDraft !== undefined;
  if (!body && !hasGoalInput && !hasDagInput && !moveTo && !hasFixedDraft && !promotePlan) {
    throw badInput('--text 不能为空（改时间目标 / blockBy / 闸门 / 搬队列 / 固定草稿 / 转待领取时才可省）');
  }
  if (body && body.length > MAX_TEXT) throw badInput(`任务内容过长（≤${MAX_TEXT} 字）`);
  if (hasGoalInput && goal.clear && goal.duration != null) {
    throw badInput('--clear-goal 与 --duration 不能同时给（清除就清除，不猜意图）');
  }

  openStore();
  const t = topicsRepo.getTopic(key);
  const task = t && t.tasks.find((x: any) => Number(x.id) === want);
  if (!task) {
    const { notFound } = await import('../../../core/errors.js');
    throw notFound(`主题「${t ? t.name : cwd}」里没有 #${want} 任务`);
  }
  let goalChanged: string | null = null; // 'set' | 'cleared' | null（render 与前端提示用）
  // DAG 边可在 pending 时改；已领取后改依赖不改变「已被领走」的事实，但闸门标记仍影响后面。
  // 先落依赖再搬家：--clear-block-by 可以把依赖先解除，随后搬家守卫就按解除后的口径放行。
  if (hasDagInput) {
    if (task.deletedAt) throw badInput(`#${want} 已删除，依赖/闸门不可改`);
    tx(() => {
      const patch: Record<string, any> = {};
      if (clearBlockBy) patch.blockBy = [];
      else if (blockBy !== undefined) patch.blockBy = normalizeBlockBy(blockBy, want);
      if (blocksFollowing !== undefined) patch.blocksFollowing = !!blocksFollowing;
      tasksRepo.updateTask(t!.id, want, patch);
      return true;
    });
  }
  // 归属变更 → 换队列（归属决定落点，与派任务同一口径）。moveTo 由编排层解析给出。
  // 同一次落盘：搬完再改正文/时间目标，中间任何一步抛错都不落盘。
  // 两种触发、两套口径：
  //   ① 正文里 project 字段变了（明确改归属）→ 搬不动（已领取 / 队列内依赖闸门）就
  //      报错说明，绝不静默吞——吞了就是「改了没生效」这个 bug 本身；
  //   ② 归属没变但队列对不上（历史脏数据自愈）→ 能搬就搬（自愈），搬不动原地保留，
  //      绝不拦普通文案编辑；全局池的任务不搞自愈（别在普通编辑时把共享池搬空）。
  let host: any = t;
  let hostTask: any = task;
  let moved = false;
  let movedFrom: Record<string, any> | null = null;
  // 正文 / 时间目标与搬家**同一个事务**：中间任何一步抛错都不落盘（旧行为注释保留）。
  tx(() => {
    if (moveTo) {
      const toKey = topicKeyFor(String(moveTo.cwd || ''));
      if (toKey && toKey !== key) {
        // #197：归属不再从正文读——moveTo 给了就是显式改归属（用户意图），
        // 搬不动（已领取 / 队列内依赖）必须报错，绝不静默吞。
        const explicitChange = true;
        const rel = queueRelationsOf(t, task);
        // 正判定：#190 起草稿态 plan 与待领取 pending 都能改归属（两者都还没「领取落点」）；
        // 已领取 / 已完成的落点在领取时定下，要改先 feedback。
        const movable = (task.status === 'pending' || task.status === 'plan') && !rel.length;
        if (explicitChange && !movable) {
          if (task.status !== 'pending' && task.status !== 'plan') {
            throw badInput(
              `#${want} 已领取或已完成——这种任务不能改归属项目（落点是提交/领取时定下的，要改先 feedback）`,
            );
          }
          throw badInput(
            `#${want} 在本队列里有${rel.join('、')}——依赖/闸门是队列内语义，改归属项目会跨队列断链；` +
              '请先解除这些关系（编排面板可清），再改归属项目',
          );
        }
        // 搬家必须与后面的正文/目标写入同事务：搬到一半再抛错，就是「任务凭空消失」。
        if (movable) {
          const movedTo = relocateTask(t, want, moveTo);
          if (movedTo) {
            host = movedTo.topic;
            hostTask = movedTo.task;
            moved = true;
            movedFrom = { key, name: t!.name, id: want };
          }
        }
      }
    }
    if (body) {
      // #197：正文只存 markdown——归属在关联里，不需要 preserveFrontmatter
      tasksRepo.updateTask(host.id, hostTask.id, { text: body });
    }
    if (hasGoalInput) {
      const live = topicsRepo.getTopic(host.key)!.tasks.find((x: any) => Number(x.id) === Number(hostTask.id))!;
      if (live.deletedAt) throw badInput(`#${want} 已删除，时间目标声明不可改`);
      if (live.migratedTo) throw badInput(`#${want} 已迁出，时间目标声明不可改`);
      // 任务 #87：**附加要求支持动态编辑**——领取后仍可改 prompt（下一轮 check / 交付即生效）；
      // 时长与清除仍锁定（领取即计时，起表后声明是既成事实，要调先 feedback）。
      const locked = live.status !== 'pending' && live.status !== 'plan';
      if (goal.clear) {
        if (locked) throw badInput(`#${want} 已领取或已完成，时间目标不可清除——要调整先 feedback 派生下一轮，再对派生的新任务用 --duration 重设（附加要求可直接改）`);
        tasksRepo.updateTask(host.id, live.id, { timegoal: null });
        goalChanged = 'cleared';
      } else if (goal.duration != null) {
        if (locked) throw badInput(`#${want} 已领取或已完成，时长不可改——要调整先 feedback 派生下一轮，再对派生的新任务用 --duration 重设（附加要求可直接改）`);
        // 只改时长没带 prompt → 保留原附加要求；带了（含空串）→ 以传入为准
        const prev = sanitizeTaskGoal(live.timegoal);
        const prompt = goal.prompt != null ? String(goal.prompt).trim() : prev ? prev.prompt : '';
        tasksRepo.updateTask(host.id, live.id, {
          timegoal: sanitizeTaskGoal({ duration: goal.duration, prompt }),
        });
        goalChanged = 'set';
      } else {
        // prompt-only：pending / 已领取都放行（动态编辑）
        const prev = sanitizeTaskGoal(live.timegoal);
        if (!prev) {
          throw badInput(`#${want} 还没有时间目标，附加要求无处挂载（先用 --duration 设目标）`);
        }
        const prompt = String(goal.prompt ?? '').trim();
        tasksRepo.updateTask(host.id, live.id, {
          timegoal: sanitizeTaskGoal({ duration: prev.duration, prompt }),
        });
        goalChanged = 'set';
      }
    }
    if (hasFixedDraft) {
      tasksRepo.updateTask(host.id, hostTask.id, { fixedDraft: !!fixedDraft });
    }
    // 搬家动了两个队列，源/目标都要顶 revision（引擎在途快照对两个都可能过期）
    topicsRepo.updateTopic(host.key, { bumpRevision: true });
    if (host.key !== key) topicsRepo.updateTopic(key, { bumpRevision: true });
    return true;
  });
  if (hasDagInput) {
    try {
      const { syncTaskDagUpdate } = await import('../infra/writes.js');
      await syncTaskDagUpdate(host.key, Number(hostTask.id), { blockBy, clearBlockBy, blocksFollowing });
    } catch {
      /* fail-open */
    }
  }
  // 搬家/编辑后的最新视图（host.tasks 需要重读 —— 上面写的是行，不是视图对象）
  const hostView = topicsRepo.getTopic(host.key)!;
  const liveTask = hostView.tasks.find((x: any) => Number(x.id) === Number(hostTask.id)) || hostTask;
  return {
    status: 'ok',
    key: host.key,
    cwd: hostView.cwd || cwd,
    name: hostView.name,
    goalChanged,
    task: { ...normalizeTask(liveTask, hostView.tasks), key: host.key },
    moved,
    movedFrom,
  };
}

/**
 * 克隆任务（#70）：以现任务为模板快速复制一条新任务——**只复制正文内容**。
 *
 * 与派生（feedback 反馈 / 评论 forkOf）刻意划清界限：
 *   - 不写 forkOf / forkKind——克隆没有「从哪来」的语义，就是拿内容当模板开新活；
 *   - 不继承 timegoal / blockBy / blocksFollowing——约束跟着活走，克隆是新的一件；
 *   - 源任务一个字不动（不归档、不改状态）——clone 之后两条并存。
 * 落点：同主题。正文带 frontmatter 时走 addTask 既有口径
 * （归属 fail-open、落点跟项目队列）。
 */
/** 源任务的组归属 → addTask 的 groupKey/groupName（#281：fork/clone 保留组归属）。
 *  没有组归属（groupTopicId 空 / 组 topic 不存在）返回 null——纯仓库任务照旧。 */
function groupCarryOf(src: any): { groupKey: string; groupName: string } | null {
  const gid = Number(src?.groupTopicId ?? 0);
  if (!gid) return null;
  const g = topicsRepo.getTopicById(gid);
  if (!g || !g.key || !String(g.key).startsWith('group:')) return null;
  return { groupKey: String(g.key).slice('group:'.length), groupName: String(g.name || '') };
}

export async function cloneTask({ cwd: rawCwd, key: rawKey, id }: TaskAddress = {}): Promise<Record<string, any>> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  openStore();
  const t = topicsRepo.getTopic(key);
  if (!t) throw notFound('主题不存在: ' + key);
  const src = (t.tasks || []).find((x: any) => Number(x.id) === want && !x.deletedAt && !x.migratedTo);
  if (!src) throw notFound('任务不存在或已删除: #' + want);
  const carry = groupCarryOf(src);
  const res = await addTask({
    text: src.text,
    cwd: t.cwd || rawCwd,
    ...(carry ? { groupKey: carry.groupKey, groupName: carry.groupName } : {}),
  });
  return { ...res, cloned: true, from: { key, id: want } };
}

/**
 * Fork 任务（#67）：克隆的「原文复制」+ 派生链的「从哪来」。
 *
 * 与 clone 的差别只有一处：把新任务挂到源任务下面（task_links，type=**fork**，#177）。
 * 这样源任务已有的评论/反馈链在新任务的任务链弹窗里仍然可见；正文仍是逐字复制，
 * 源任务不动、不进取代链。fork 是链上的**四类节点之一**（评论 / 反馈 / 重开 / 分支），
 * 与 comment 分开记——「复制一份另起分支」不是「一条批注」。
 */
export async function forkTask({ cwd: rawCwd, key: rawKey, id }: TaskAddress = {}): Promise<Record<string, any>> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  openStore();
  const t = topicsRepo.getTopic(key);
  if (!t) throw notFound('主题不存在: ' + key);
  const src = (t.tasks || []).find((x: any) => Number(x.id) === want && !x.deletedAt && !x.migratedTo);
  if (!src) throw notFound('任务不存在或已删除: #' + want);
  const carry = groupCarryOf(src);
  const res = await addTask({
    text: src.text,
    cwd: t.cwd || rawCwd,
    ...(carry ? { groupKey: carry.groupKey, groupName: carry.groupName } : {}),
    // 跨主题也拼成 'key:id'，父任务定位与 feedback 派生同一条链路
    forkOf: `${key}:${want}`,
    forkKind: 'fork',
  });
  return { ...res, forked: true, from: { key, id: want } };
}

/**
 * #126：在 `pending ↔ plan` 之间切换一条任务的状态。
 *
 * plan 是**不进队列的临时草稿**：脑子里的想法照样写成任务存进库，但因为不是 pending，
 * 所有 `status='pending'` 的取任务路径（get / wait / 全局池 / 闸门扫描）天然看不到它。
 * 只允许双向切换 pending↔plan，其余状态（claimed/done/cancelled）不许直接转，
 * 免得把正在跑或已定格的活悄悄改掉。
 */
export async function setPlanStatus({
  cwd: rawCwd,
  key: rawKey,
  id,
  to,
  fixed,
} = {} as any): Promise<Record<string, any>> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  if (to !== undefined && to !== null && to !== '' && to !== 'plan' && to !== 'pending') {
    throw badInput('--to 只能是 plan 或 pending');
  }
  if (fixed === true && to === 'pending') {
    throw badInput('固定草稿态（fixed=true）不能同时转为待领取');
  }

  openStore();
  const t = topicsRepo.getTopic(key);
  const task = t && (t.tasks || []).find((x: any) => Number(x.id) === want && !x.deletedAt && !x.migratedTo);
  if (!task) throw notFound(`主题「${t ? t.name : key}」里没有 #${want} 任务`);
  const from = String(task.status || 'pending');
  const fromFixed = !!task.fixedDraft;
  // 只给 fixed:false = 只取消固定，状态不动；固定开 = 隐含转 plan。
  const target = fixed === true ? 'plan' : to ? String(to) : (fixed === false ? from : 'plan');
  if (target !== 'plan' && target !== 'pending') {
    throw badInput(`#${want} 现在是 ${from}，不能设置固定草稿态`);
  }
  if (target === 'plan' && from !== 'pending' && from !== 'plan') {
    throw badInput(`只有待领取 / 草稿任务能设置固定草稿态（#${want} 现在是 ${from}）`);
  }
  if (target === 'pending' && from !== 'plan' && from !== 'pending') {
    throw badInput(`只有草稿能转回待领取（#${want} 现在是 ${from}）`);
  }
  const fixedPatch = fixed === undefined ? (target === 'pending' ? false : undefined) : !!fixed;
  const updated = tasksRepo.switchPlanStatus(t!.id, want, target as 'plan' | 'pending', {
    ...(fixedPatch !== undefined ? { fixedDraft: fixedPatch } : {}),
  });
  if (!updated) throw notFound(`任务不存在: #${want}`);
  const changed = target !== from;
  const fixedChanged = fixedPatch !== undefined && fromFixed !== !!fixedPatch;
  if (changed || fixedChanged) topicsRepo.updateTopic(key, { bumpRevision: true });
  return {
    status: 'ok',
    changed,
    fixedChanged,
    id: want,
    key,
    name: t!.name,
    from,
    to: target,
    fixedDraft: !!updated.fixedDraft,
    task: updated,
  };
}

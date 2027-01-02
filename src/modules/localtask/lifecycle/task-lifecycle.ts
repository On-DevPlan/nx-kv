// 队列出口的任务生命周期：claimFirstPending（D-first 领取，跳过被依赖/闸门挡住的
// pending）、completeTask（完成门禁：timegoal 未到点返回 blocked 业务值而不是抛错）。
// 反馈派生（feedbackTask）在 `lifecycle/feedback.ts`（见 `deriveFeedback`）——
// 「领走一条任务」和「用户提意见派生新任务」是两件事。
import { badInput, notFound } from '../../../core/errors.js';
import { formatDuration, renderInstruction } from '../../../core/instruction-template.js';
import { activeTemplateOf } from '../../promptplug/index.js';
import { taskGoalTemplateCtx } from '../../promptplug/plugins/goal-prompt.js';
import { findFirstReadyPending } from '../dag.js';
import { resolveTaskKey } from '../paths.js';
import { normalizeSummary } from '../infra/store-io.js';
import { normalizeTask, foreignResolver, isPending } from './task-view.js';
import {
  openLocaltaskStore as openStore,
  topics as topicsRepo,
  tasks as tasksRepo,
  txw as tx,
} from '../infra/repo/index.js';
import { deriveFeedback } from './feedback.js';

/**
 * 「未到点就想 done」的拦截提示（#90）：模板是 timecheck-ondone 插件类的内置正文
 * （与其余系统段同一套 Handlebars 引擎与 ctx）。渲染失败退回 ''，调用方仍用内置 hint，
 * 门禁本身的业务结果不受模板影响。
 */
async function renderDoneGuard({ taskId, taskText, goalKey, st }: { taskId: number; taskText: string; goalKey: string; st: any }): Promise<string> {
  try {
    const tpl = activeTemplateOf('timecheck-ondone');
    const goal = st.goal || {};
    const ctx = taskGoalTemplateCtx({
      taskId,
      taskText: taskText || '',
      goalKey,
      durationSec: Number(goal.durationSec) || 0,
      extra: '',
      startedAt: goal.startedAt,
      deadline: goal.deadline,
      nowMs: Date.now(),
    });
    // 只在这一条路径上置真：正常交付渲染时没有这个变量，timecheck-ondone 段整段省略
    ctx.goal.blocked = true;
    // prompt-plug-hook（done 阶段）：插件返回的 rt 进模板运行时变量域；失败/缺席 → {}。
    try {
      const { doneHookEvent, invokePromptPlugHook } = await import('../../goals/prompt-hook.js');
      ctx.rt = (await invokePromptPlugHook(doneHookEvent({ taskId, taskText, goalKey, state: st }))).rt;
    } catch {
      ctx.rt = {};
    }
    return String(renderInstruction(tpl, ctx) || '').trim();
  } catch {
    return '';
  }
}

// 任务级 goal 门禁的唯一入口：completeTask（agent done）与 closeTasks（面板收口）共用同一份判定。
// 动态 import——claim/wait.ts 静态引用本模块，这里走动态避免环。
const loadGoals = () => import('../../goals/taskgoal.js');

export async function taskGoalStateOf(key: string, taskId: number): Promise<Record<string, any>> {
  const { taskGoalState } = await loadGoals();
  return taskGoalState({ topicKey: key, taskId });
}

export async function recordTaskCheckOf(key: string, taskId: number, summary: string): Promise<Record<string, any>> {
  const { recordTaskCheck } = await loadGoals();
  return recordTaskCheck({ topicKey: key, taskId, summary });
}

/** 派生一条反馈任务（用户的修改反馈 / 重做 / 划选评论）。 */
export async function feedbackTask(params: any = {}): Promise<Record<string, any>> {
  return deriveFeedback(params);
}

/** claimFirstPending 的领取方身份（wait 传入，用于记领取审计）。 */
export interface ClaimedBy {
  key?: string;
  name?: string;
  cwd?: string;
}

// 取走该主题第一条 pending；没有则返回 null。roundSummary 显式指定本轮完成总结，
// 缺省回落到主题当前 summary（等待中即本轮现状）。
// by = 领取方身份 {key,name,cwd}（wait 传入），用于记领取审计。
export async function claimFirstPending(key: string, roundSummary?: string, by?: ClaimedBy | null): Promise<Record<string, any> | null> {
  openStore();
  const t = topicsRepo.getTopic(key);
  if (!t) return null;
  // D-first：跳过被 blockBy / 闸门挡住的 pending，按队列序取第一条**可领**的
  // 跨队列依赖经 resolveForeign 认 completedAt（直接查库，永远最新）
  const task = findFirstReadyPending(t.tasks || [], { resolveForeign: foreignResolver() });
  if (!task || !isPending(task)) return null;
  // 领取 = 带守卫的单条 UPDATE（pending ∧ 未删除）：两个进程抢同一条时，
  // changes=0 的一方拿 null —— 「不重复领取」是结构性保证。
  const claimed = tx(() =>
    tasksRepo.claimTask(t.id, task.id, {
      summary: roundSummary || t.summary || '',
      from: 'local',
      byKey: by?.key,
      byName: by?.name,
    })
  );
  if (!claimed) return null; // 被并发抢先：调用方按「没有可领」处理（下轮重试）
  // **不动等待态** —— wait 轮询期间 waiting 仍为真（agent 还阻塞着），
  // 清等待是 wait 自己收尾的事（clearWaiting）。
  tx(() => {
    topicsRepo.updateTopic(key, { bumpRevision: true });
    return true;
  });
  return normalizeTask(claimed);
}
// ─── 标记完成（任务工具的完成门禁）────────────────────────────────────
// 「完成」= agent 认为本轮工作收尾。带时间目标的任务在这里被**门禁**：时间未到 →
// 拒绝标记完成，返回 blocked 业务结果而不是抛错——agent 要据此行动（派 sub agent
// 重新提需求，或等到点）；抛错会把这条指令埋进错误堆里。到点 → 放行并自动记录
// 最终 check（「结束必须 check」的记录器语义，落 timegoal 日志）。
export async function completeTask({ cwd: rawCwd, key: rawKey, id, summary: rawSummary } = {} as any): Promise<Record<string, any>> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  const want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  const summary = normalizeSummary(rawSummary); // 完成总结必填（记为该任务的终态）
  openStore();
  const t = topicsRepo.getTopic(key);
  if (!t) throw notFound('主题不存在: ' + key);
  const task = t.tasks.find((x: any) => Number(x.id) === want);
  if (!task || task.deletedAt) throw notFound('任务不存在或已删除: #' + want);
  // 「已完成」的幂等分支必须排在领取判定**之前**：done 行的 status 已经不是 claimed，
  // 先判 claimed 会把它误报成「还没领取」。
  if (task.status === 'done' || task.completedAt) {
    return {
      status: 'ok',
      already: true,
      id: want,
      key,
      doneAt: task.completedAt || '',
      feedback: task.roundSummary || '',
      completedAt: task.completedAt,
      task: normalizeTask(task),
    };
  }
  if (task.status !== 'claimed') {
    return {
      status: 'blocked',
      reason: 'not_claimed',
      id: want,
      key,
      name: t.name,
      hint: '任务还没被领取——先 get 领取，干完再标完成',
    };
  }
  let goal: Record<string, any> | null = null;
  if (task.timegoal) {
    const st = await taskGoalStateOf(key, want);
    if (st.hasGoal && !st.reached) {
      // timecheck-ondone 提示模板取不到就退回内置 hint，不挡业务结果。
      const guard = await renderDoneGuard({
        taskId: want,
        taskText: task.text,
        goalKey: st.key,
        st,
      });
      return {
        status: 'blocked',
        reason: 'goal_not_reached',
        id: want,
        key,
        name: t.name,
        deadline: st.goal.deadline,
        durationSec: st.goal.durationSec,
        remainingSec: st.remainingSec,
        remainingHuman: formatDuration(st.remainingSec),
        hint: '时间未到，不能标记完成——请派出 sub agent 重新提出新的需求；到点后（timegoal check 返回 reached:true）再来标完成',
        guard,
      };
    }
    if (st.hasGoal) {
      // #92：done 只携带 summary——日志最终一条 = 完成总结（progress 是伪概念）
      const rec = await recordTaskCheckOf(key, want, summary);
      goal = { recorded: rec.recorded, reached: true, checkedAt: rec.checkedAt };
    } else {
      // goal 已被保留期清理（任务拖了 7 天以上才标完成）→ 放行 + 说明：
      // 门禁防的是「提前收工」，时间早已远超要求的不拦。
      goal = { recorded: false, reason: 'goal_expired' };
    }
  }
  // 完成 = 带守卫的单条 UPDATE（claimed ∧ 未删除 → done），反馈与时刻同事务写入。
  // status 是唯一的状态真值（词表见 src/shared/task-status.js），completedAt /
  // roundSummary 只是"何时/结论"的载体。
  const doneAtMs = Date.now();
  const okDone = tx(() => {
    const changed = tasksRepo.completeTask(t.id, want, { feedback: summary, atMs: doneAtMs });
    if (changed) topicsRepo.updateTopic(key, { bumpRevision: true });
    return changed;
  });
  if (!okDone) {
    // 并发窗口：刚好被别人完成 / 被删除 —— 按 already 口径返回当前行（幂等语义）
    const fresh = topicsRepo.getTopic(key)!.tasks.find((x: any) => Number(x.id) === want);
    return {
      status: 'ok',
      already: true,
      id: want,
      key,
      doneAt: fresh ? fresh.completedAt : '',
      feedback: fresh ? fresh.roundSummary : '',
      completedAt: fresh ? fresh.completedAt : '',
      task: fresh ? normalizeTask(fresh) : normalizeTask(task),
    };
  }
  // 单一写路径：完成 → Mutator 标 success + 调度一轮（fail-open）
  try {
    const { markTaskSuccess } = await import('../infra/writes.js');
    await markTaskSuccess(key, want);
  } catch {
    try {
      const { refreshTopicAfterComplete } = await import('../infra/engine.js');
      await refreshTopicAfterComplete(key);
    } catch {
      /* ignore */
    }
  }
  const doneView = topicsRepo.getTopic(key)!.tasks.find((x: any) => Number(x.id) === want) || task;
  return {
    status: 'ok',
    completed: true,
    id: want,
    key,
    name: t.name,
    // 词表统一后的规范字段名（completedAt / roundSummary 仍随视图返回）
    doneAt: doneView.completedAt,
    feedback: doneView.roundSummary || '',
    completedAt: doneView.completedAt,
    goal,
    task: normalizeTask(doneView),
  };
}

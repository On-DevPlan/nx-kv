// timegoal 任务级 store——`localtask add --duration` 的「领取起算」目标落点。
//
// 落库形态：**goals + goal_checks 表**（task_id 外键；删任务连 goal 与流水级联消失，
// 见 localtask/repo/goals.js）。任务级 goal 与**单条任务**一对一；
// 起点 = **领取时刻**（localtask 领取路径调 startTaskGoal 时传入 consumedAt）。
//
// goal_checks 行的 summary 存当轮总结（纯文本；旧库 JSON 编码在读取侧兼容，见 goals.js）。
import { badInput } from '../../../core/errors.js';
import { tx } from '../../../core/db/index.js';
import { db as ltDb } from '../../localtask/infra/repo/open.js';
import { nowMs } from '../../../core/db/time.js';
import * as goalsRepo from '../../localtask/infra/repo/goals.js';
import {
  customGoalPromptOf,
  renderCustomGoalPrompt,
  taskGoalTemplateCtx,
} from '../../promptplug/plugins/goal-prompt.js';
import type { GoalCheckRecord } from '../../promptplug/plugins/goal-prompt.js';
import { compose } from '../../promptplug/compose.js';
import { buildPlugins } from '../../promptplug/factory.js';
import { checkHookEvent, invokePromptPlugHook } from '../prompt-hook.js';
import {
  clampDuration,
  durationLabel,
  evalTimegoal,
  normalizeLogField,
  stampNow,
  stampOf,
} from './timegoal-core-store.js';

export function taskGoalKey(topicKey: unknown, taskId: unknown): string {
  return `task:${topicKey}:${taskId}`;
}

export function isTaskGoalKey(key: unknown): boolean {
  return String(key || '').startsWith('task:');
}

/** 解析 task:<topicKey>:<seq> → { topicKey, seq }；不合法返回 null。 */
function parseTaskGoalKey(rawKey: unknown): { topicKey: string; seq: number } | null {
  const m = /^task:(.+):(\d+)$/.exec(String(rawKey || ''));
  return m ? { topicKey: m?.[1] ?? '', seq: Number(m?.[2]) } : null;
}

/** goals 行 + join 信息 → 旧 goalView 形状（key 由 taskGoalKey 拼回）。 */
export function goalRowToView(row: any, { withPrompt = true }: { withPrompt?: boolean } = {}): any | null {
  if (!row) return null;
  const archived = String(row.state || '') === 'archived';
  const view: any = {
    key: taskGoalKey(row.topic_key, row.task_seq),
    taskId: Number(row.task_id),
    topicKey: String(row.topic_key || ''),
    cwd: String(row.topic_cwd || ''),
    name: String(row.topic_name || ''),
    durationSec: Number(row.duration_sec) || 0,
    startedAt: stampOf(row.started_at),
    deadline: stampOf(row.deadline),
    archived,
    archivedAt: archived ? stampOf(row.updated_at) : '',
    purged: false,
    purgedAt: '',
    totalChecks: 0,
    logCount: 0,
  };
  if (withPrompt) {
    view.prompt = String(row.prompt || '');
  } else if (row.prompt) {
    const p = String(row.prompt);
    view.promptPreview = p.length > 120 ? p.slice(0, 120) + '…' : p;
  }
  return view;
}

/** goals 行（未 join）→ evalTimegoal 可吃的 goal 视图（startedAt/deadline 为本地戳）。 */
export function goalRowToGoal(row: any): any | null {
  if (!row) return null;
  return {
    startedAt: stampOf(row.started_at),
    deadline: stampOf(row.deadline),
    durationSec: Number(row.duration_sec) || 0,
  };
}

export interface StartTaskGoalParams {
  topicKey?: unknown;
  taskId?: unknown;
  cwd?: unknown;
  name?: unknown;
  durationSec?: unknown;
  prompt?: unknown;
  /** 计时起点（epoch ms）；缺省 = 现在。localtask 领取时传 consumedAt。 */
  startedAtMs?: number;
}

/**
 * 领取时刻建任务级 goal。幂等：已存在直接返回 exists（防重复领取重复起表）。
 */
export async function startTaskGoal({ topicKey, taskId: seq, cwd, name, durationSec, prompt = '', startedAtMs }: StartTaskGoalParams = {}): Promise<Record<string, any>> {
  if (!topicKey || seq === undefined || seq === null) {
    throw badInput('startTaskGoal 需要 topicKey 与 taskId');
  }
  const dur = clampDuration(Number(durationSec));
  const at = Number(startedAtMs) || nowMs();
  return tx(
    (conn) => {
      const taskRow = conn.get(
        'SELECT t.id, tp.cwd AS topic_cwd, tp.name AS topic_name FROM tasks t JOIN topics tp ON tp.id = t.repo_topic_id WHERE tp.key = :k AND t.seq = :s AND t.deleted_at IS NULL',
        { k: String(topicKey), s: Number(seq) }
      );
      if (!taskRow) throw badInput(`找不到任务 task:${topicKey}:${seq}（goal 无处挂载）`);
      const { id, existed } = goalsRepo.insertGoal(conn, {
        taskId: Number(taskRow.id),
        durationSec: dur,
        startedAtMs: at,
        deadlineMs: at + dur * 1000,
        prompt: String(prompt || '').trim(),
        atMs: at,
      });
      const row = goalsRepo.getGoalById(id, conn);
      const view = goalRowToView(
        {
          ...row,
          task_seq: Number(seq),
          topic_key: String(topicKey),
          topic_cwd: String(cwd || taskRow.topic_cwd || ''),
          topic_name: String(name || taskRow.topic_name || `任务 #${seq}`),
        },
        { withPrompt: true }
      );
      return { status: existed ? 'exists' : 'ok', goal: view };
    },
    { db: ltDb(), mode: 'IMMEDIATE' }
  );
}

export interface TaskGoalStateParams {
  topicKey?: unknown;
  taskId?: unknown;
}

/** 任务级 goal 状态（完成门禁的查询口）：hasGoal/reached/remaining/overtime + goal 视图。 */
export async function taskGoalState({ topicKey, taskId: seq }: TaskGoalStateParams = {}): Promise<Record<string, any>> {
  if (!topicKey || seq === undefined || seq === null) return { hasGoal: false };
  // 经守卫后 topicKey/seq 恒为真值（unknown 的字面量收窄仍不可赋给 string/number，就地断言）
  const key = taskGoalKey(topicKey, seq);
  const row = goalsRepo.getGoalRowByTaskKey(topicKey as string, seq as number, ltDb());
  if (!row) return { hasGoal: false, key };
  const r = evalTimegoal(goalRowToGoal(row), nowMs());
  // evalTimegoal 恒带 hasGoal（row 存在时为 true），不必前置再写一遍
  return { key, goal: goalRowToView(row), ...r };
}

/** 任务维度的查询（show --task 用）：按 goal key 直查。 */
export async function showGoalByKey(rawKey: unknown): Promise<Record<string, any>> {
  const key = String(rawKey || '').trim();
  if (!key) throw badInput('请给 --cwd <工作目录> 或 --task <任务goal key>');
  const parsed = parseTaskGoalKey(key);
  if (!parsed) return { hasGoal: false, key };
  const row = goalsRepo.getGoalRowByTaskKey(parsed.topicKey, parsed.seq, ltDb());
  if (!row) return { hasGoal: false, key };
  const r = evalTimegoal(goalRowToGoal(row), nowMs());
  return {
    hasGoal: true,
    key,
    name: String(row.topic_name || ''),
    cwd: String(row.topic_cwd || ''),
    goal: goalRowToView(row),
    reached: r.reached,
    remainingSec: r.remainingSec,
    elapsedSec: r.elapsedSec,
    overtimeSec: r.overtimeSec,
  };
}

export interface CheckGoalByKeyOptions {
  summary?: unknown;
}

/** 任务维度的最终 check（完成动作自动记录一条日志——「结束必须 check」的记录器语义）。 */
export async function checkGoalByKey(rawKey: unknown, { summary: rawSummary }: CheckGoalByKeyOptions = {}): Promise<Record<string, any>> {
  const key = String(rawKey || '').trim();
  if (!key) throw badInput('请给 --cwd <工作目录> 或 --task <任务goal key>');
  const summary = normalizeLogField(rawSummary, 'summary', 2000);
  const parsed = parseTaskGoalKey(key);
  if (!parsed) throw badInput('goal key 不合法（应为 task:<topicKey>:<seq>）: ' + key);
  const payload = await tx(
    (conn) => {
      const row = goalsRepo.getGoalRowByTaskKey(parsed.topicKey, parsed.seq, conn);
      if (!row) {
        return {
          hasGoal: false,
          reached: false,
          elapsedSec: 0,
          remainingSec: 0,
          overtimeSec: 0,
          prompt: '',
          summary,
          key,
          name: key,
          cwd: '',
          now: stampNow(new Date(nowMs())),
        };
      }
      return applyGoalCheck(conn, row, parsed, summary);
    },
    { db: ltDb(), mode: 'IMMEDIATE' }
  );
  // #161：CLI 的「本轮提示词」与 get 交付**同源**——走 promptplug check 链
  // （timecheck-oncheck 段模板）实时渲染；设置页编辑该段模板后立即生效。
  // 自定义 prompt 作为 goal.check 进 seed（timecheck-oncheck 段的 if 分支输出）。
  if (payload && payload.hasGoal !== false && payload.goal) {
    // prompt-plug-hook：插件按 ctx 决策路由，返回的 rt 进模板运行时变量域（失败/缺席 → {}）。
    payload.rt = (await invokePromptPlugHook(checkHookEvent(payload))).rt;
    payload.promptRendered = await renderGoalChainPrompt(payload);
  }
  return payload;
}

/**
 * check 链渲染（#161）：timecheck-oncheck 段模板按当下 ctx 合并渲染。
 * 链渲染失败（段模板被改坏等）返回空串——旧出厂正文兜底已删除，不吞错也不回退。
 */
async function renderGoalChainPrompt(payload: Record<string, any>): Promise<string> {
  const seed = {
    task: payload.task || null,
    goal: { ...(payload.goal || {}), check: payload.promptRendered || '', statusLine: '' },
    rt: payload.rt && typeof payload.rt === 'object' ? payload.rt : {},
  };
  try {
    return (await compose({ plugins: buildPlugins('check'), group: 'check', seed })).trim();
  } catch {
    return '';
  }
}

/**
 * 某任务 goal 的**已有**检查流水（旧→新；#161）：喂给模板变量域
 * （goal.checks / goal.sinceLastCheckSec）。没起表 → 空数组。
 */
export function checkHistoryOfTask(taskId: unknown): GoalCheckRecord[] {
  try {
    const row = goalsRepo.getGoalByTask(Number(taskId), ltDb());
    if (!row) return [];
    return (goalsRepo.listChecks(Number(row.id), ltDb()) || []).map((c: any) => ({
      atMs: Number(c.at),
      elapsedSec: Number(c.elapsed_sec) || 0,
      remainingSec: Number(c.remaining_sec) || 0,
      overtimeSec: Number(c.overtime_sec) || 0,
      reached: Number(c.reached) === 1,
      summary: String(c.summary || ''),
    }));
  } catch {
    return []; // 历史读不到不拖垮交付
  }
}

/** 任务级 check 的共同实现：写一条 goal_checks 流水 + 组装返回（summary 由 normalizeLogField 归一为 string）。 */
function applyGoalCheck(conn: any, row: any, parsed: { topicKey: string; seq: number }, summary: string): Record<string, any> {
  const at = nowMs();
  const goal = goalRowToGoal(row);
  const result = evalTimegoal(goal, at);
  // 归档惰性：check 是写路径，到点归档顺手落库
  if (result.reached && String(row.state || '') !== 'archived') {
    goalsRepo.archiveGoal(conn, Number(row.id), at);
    row.state = 'archived';
    row.updated_at = at;
  }
  // #161：本轮**之前**的检查流水（append 之前查 = 天然不含本次）——进模板变量域
  // （goal.checks 列表 + goal.sinceLastCheckSec），供「检查太频繁 → 严重警告」分支。
  const history = (goalsRepo.listChecks(Number(row.id), conn) || []).map((c: any) => ({
    atMs: Number(c.at),
    elapsedSec: Number(c.elapsed_sec) || 0,
    remainingSec: Number(c.remaining_sec) || 0,
    overtimeSec: Number(c.overtime_sec) || 0,
    reached: Number(c.reached) === 1,
    summary: String(c.summary || ''),
  }));
  goalsRepo.appendCheck(conn, {
    goalId: Number(row.id),
    atMs: at,
    elapsedSec: result.elapsedSec,
    remainingSec: result.remainingSec,
    overtimeSec: result.overtimeSec,
    reached: result.reached,
    summary,
  });
  const totalChecks = goalsRepo.countChecks(Number(row.id), conn);
  // 每轮 check 同源渲染（任务 #87）：读任务**当下**的原文与附加要求，用与交付时同一套 ctx 重渲，
  // 占位符里的时间/任务永远是最新的；附加要求领取后动态改，下一轮 check 即生效。
  const taskRow = conn.get('SELECT id, seq, round, body, ext FROM tasks WHERE id = :id', {
    id: Number(row.task_id),
  });
  let extra = '';
  if (taskRow && taskRow.ext) {
    try {
      const decl = JSON.parse(String(taskRow.ext)).ext_timegoal;
      extra = String((decl && decl.prompt) || '');
    } catch {
      /* 声明损坏就当没有附加要求 */
    }
  }
  const taskSeq = Number(taskRow && taskRow.seq) || Number(parsed.seq);
  const goalKey = taskGoalKey(parsed.topicKey, taskSeq);
  const checkedAt = stampOf(at);
  const ctx = taskGoalTemplateCtx({
    taskId: taskSeq,
    taskText: taskRow ? taskRow.text : '',
    goalKey,
    durationSec: row.duration_sec,
    extra,
    startedAt: row.started_at,
    deadline: row.deadline,
    nowMs: at,
    check: { summary, at: checkedAt, count: totalChecks },
    history,
  });
  // #161：出厂正文已搬进 timecheck-oncheck 段模板——goals.prompt 只存用户自定义；
  // 自定义的实时渲染先算好（会作为 goal.check 进链渲染的 seed）。
  const promptTemplate = customGoalPromptOf(row.prompt);
  return {
    ...result,
    prompt: promptTemplate, // 自定义模板原文（占位符保留；未自定义 = ''）
    promptRendered: renderCustomGoalPrompt(ctx, promptTemplate), // 自定义部分的实时渲染
    task: { id: taskSeq, ...(taskRow && taskRow.round !== undefined ? { round: Number(taskRow.round) } : {}), text: String((taskRow && taskRow.body) || '') },
    goal: ctx.goal,
    topicKey: parsed.topicKey,
    summary,
    checkedAt,
    startedAt: goal.startedAt,
    deadline: goal.deadline,
    now: stampNow(new Date(at)),
    key: goalKey,
    name: String(row.topic_name || ''),
    cwd: String(row.topic_cwd || ''),
    logCount: totalChecks,
    totalChecks,
    archived: String(row.state || '') === 'archived',
    purged: false,
  };
}

export interface RecordTaskCheckParams {
  topicKey?: unknown;
  taskId?: unknown;
  summary?: unknown;
}

export async function recordTaskCheck({ topicKey, taskId: seq, summary }: RecordTaskCheckParams = {}): Promise<Record<string, any>> {
  const sum = normalizeLogField(summary, 'summary', 2000);
  if (!topicKey || seq === undefined || seq === null) return { recorded: false, reason: 'no_goal' };
  return tx(
    (conn) => {
      const row = goalsRepo.getGoalRowByTaskKey(topicKey as string, seq as number, conn);
      if (!row) return { recorded: false, reason: 'no_goal' };
      const payload = applyGoalCheck(conn, row, { topicKey: String(topicKey), seq: Number(seq) }, sum);
      return { recorded: true, reached: payload.reached, checkedAt: payload.checkedAt };
    },
    { db: ltDb(), mode: 'IMMEDIATE' }
  );
}

export interface GetTaskGoalLogParams {
  topicKey?: unknown;
  taskId?: unknown;
}

/**
 * 任务维度的 check 流水：面板「查看每轮 check」与 CLI `localtask timegoal-log` 共用；
 * 与队列级 getTimegoalLog 不同——任务级记录落在 goal_checks 行，逐轮读。
 */
export async function getTaskGoalLog({ topicKey, taskId: seq }: GetTaskGoalLogParams = {}): Promise<Record<string, any>> {
  const key = taskGoalKey(topicKey, seq);
  if (!topicKey || seq === undefined || seq === null) {
    return { hasGoal: false, key, seq: Number(seq) || 0, count: 0, entries: [] };
  }
  const row = goalsRepo.getGoalRowByTaskKey(topicKey as string, seq as number, ltDb());
  if (!row) return { hasGoal: false, key, seq: Number(seq) || 0, count: 0, entries: [] };
  const checks = goalsRepo.listChecks(Number(row.id), ltDb());
  const view = goalRowToView(row);
  return {
    hasGoal: true,
    key,
    seq: Number(seq) || 0,
    name: String(row.topic_name || ''),
    cwd: String(row.topic_cwd || ''),
    durationSec: Number(view.durationSec) || 0,
    duration: durationLabel(view.durationSec),
    startedAt: view.startedAt,
    deadline: view.deadline,
    archived: view.archived,
    count: checks.length,
    totalChecks: checks.length,
    entries: checks.map((c: any) => {
      let summary = '';
      let progress = '';
      try {
        const v: unknown = JSON.parse(String(c.summary || '{}'));
        // 旧库的 summary 列存过 JSON `{summary, progress}` 编码——progress 参数
        // 已废（不再写入），但历史行原样读出，web check 标签仍可显示
        if (v && typeof v === 'object') {
          const rec = v as Record<string, unknown>;
          summary = String(rec.summary || '');
          progress = String(rec.progress || '');
        } else {
          summary = String(c.summary || '');
        }
      } catch {
        summary = String(c.summary || '');
      }
      return {
        checkedAt: stampOf(c.at),
        elapsedSec: Number(c.elapsed_sec) || 0,
        remainingSec: Number(c.remaining_sec) || 0,
        overtimeSec: Number(c.overtime_sec) || 0,
        reached: !!c.reached,
        summary,
        progress,
      };
    }),
  };
}

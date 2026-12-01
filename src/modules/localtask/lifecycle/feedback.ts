// 反馈派生（重开 / 评论）：一次「用户提意见 → 新任务」的完整编排。
//
// 从 lifecycle/task-lifecycle.ts 搬出来（只搬不改）：领取与完成是队列语义，
// 反馈派生是**领域语义**，两者混在一个文件里时，谁改反馈都要翻过 claim/complete。
// 现在这个文件就是反馈域的全部服务端行为，task-lifecycle.ts 只留一行转发。
//
// **T04 派生模型**：重开 = 派生一条新任务，不再就地改写旧行。
//
//   · 旧任务定格：done 保持 done；claimed/pending → cancelled + ext_superseded_by
//     （旧的执行历史不该被抹掉——它记录的是"那一轮实际发生了什么"）
//   · 新任务：round = 旧.round + 1；正文 = **标题行（原题 + 反馈第 N 轮）+ 本轮反馈**，
//     历史不复制（见下面 newText 段）。状态 pending，立即可领
//   · task_links(src=新, dst=旧, type=reopen|comment) 是链的唯一来源（history[] 下线）
//   · 落点：默认同主题；带 moveTo 就直接落在目标主题（派生不需要先建后搬）
//
// 对比旧就地重开：同号继续的口径改为"新号接着做"——对外编号不漂移（每个 round
// 一个编号），验收/评论闭环挂在 task_links 上。
//
// 两个反馈行为的差异收在 shared/feedback/kinds.ts 的特性表里；本文件是它们**唯一的
// 服务端实现**。`fork`（分支）不在这里，也不在反馈词汇里——它是 `localtask add --fork-of`
// 的派生边，属于提交任务一侧，没有反馈正文、没有父任务处置，不该从这条 action 进。
import { badInput, notFound } from '../../../core/errors.js';
import { basename } from 'node:path';
import { resolveTaskKey, topicKeyFor } from '../paths.js';
import { normalizeText, stampNow } from '../infra/store-io.js';
import { normalizeTask } from './task-view.js';
import {
  openLocaltaskStore as openStore,
  topics as topicsRepo,
  tasks as tasksRepo,
  links as linksRepo,
  txw as tx,
} from '../infra/repo/index.js';
import {
  FEEDBACK_HEADING,
  PLAIN_FEEDBACK_HEADING,
  appendFeedback,
  feedbackRoundBody,
} from '../../../shared/feedback/text.js';
import { docTitleFromMd } from '../../../shared/doc-title.js';
import { parseFeedbackKind } from '../../../shared/feedback/kinds.js';
import { nextRound, roundOfReopenCount } from '../../../core/db/task-round.js';

/** supersederRef 的出站形状（取代者的绝对地址）。 */
interface SupersederRef {
  key: string;
  seq: number;
}

/**
 * 任务标题（反馈轮标题的「原题」）：正文首行 `# 标题` 优先（`docTitleFromMd` 口径），
 * 否则退到首个非空行——与面板 `titleFromMd` 的「首行也行」口径对齐。
 * 已带的「反馈第 N 轮」后缀由 `feedbackRoundTitle` 负责剥，这里不重复处理。
 */
function titleOfBody(text: unknown): string {
  const raw = String(text ?? '');
  const h1 = docTitleFromMd(raw);
  if (h1) return h1;
  return String(raw.split('\n').map((l) => l.trim()).find(Boolean) || '').replace(/^#+\s*/, '');
}

/**
 * 解析 supersededBy：本地是数字（同主题 seq），跨队列搬家后写的是 "key:seq"。
 * 主题 key 本身不含 ':'（见 core/topic-key.js），所以最后一个 ':' 就是分隔符。
 */
function supersederRef(raw: unknown, sameKey: string): SupersederRef | null {
  if (raw == null || raw === '' || typeof raw === 'object') return null;
  const s = String(raw);
  const at = s.lastIndexOf(':');
  if (at > 0) {
    const seq = Number(s.slice(at + 1));
    if (!Number.isFinite(seq) || seq <= 0) return null;
    return { key: s.slice(0, at), seq };
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? { key: sameKey, seq: n } : null;
}

/**
 * 派生一条反馈任务（验收反馈 / 重做 / 划选评论）。
 *
 * 唯一写入口：CLI `localtask reopen`、`POST /api/localtasks/reopen`、
 * 任务页面板、划选评论都走这里，差别只在 `kind`（见 shared/feedback/kinds.ts）。
 */
export async function deriveFeedback({
  cwd: rawCwd,
  key: rawKey,
  id,
  text,
  moveTo,
  kind: rawKind,
  quote,
  feedback,
  feedbackHeading,
  feedbackBold,
  attachments: _attachments,
} = {} as any): Promise<Record<string, any>> {
  const key = resolveTaskKey({ key: rawKey, cwd: rawCwd });
  let want = Number(id);
  if (!Number.isFinite(want) || want <= 0) throw badInput('缺少参数 --id <任务编号>');
  openStore();
  const t = topicsRepo.getTopic(key);
  if (!t) throw notFound('主题不存在: ' + key);
  let curTopic = t;
  let task = t.tasks.find((x: any) => Number(x.id) === want);
  if (!task || task.deletedAt) throw notFound('任务不存在或已删除: #' + want);
  const kind = parseFeedbackKind(rawKind);
  // cancelled 的两种形态：
  //   · 被 superseded（ext_superseded_by 指着链尖）→ **顺着链走到当前尖**，从尖派生
  //     （二次评论/继续重开是正常流程——反馈落在最新一代上，而不是让死记录复活）
  //   · 手动作废（无 superseder）→ 拒绝（要继续请新建任务）
  {
    // 顺链走尖：被取代就跳到取代者，直到没有后继。跨队列的取代者存成 "key:seq"，
    // 所以游标要带着 topic 一起走 —— 只按原主题查会解析到同号的另一条任务。
    let cur = want;
    let guard = 0;
    for (;;) {
      const row = tasksRepo.getTaskRow(curTopic.id, cur);
      if (!row || row.task.status !== 'cancelled' || row.task.supersededBy == null) break;
      const next = supersederRef(row.task.supersededBy, curTopic.key);
      if (!next || (next.key === curTopic.key && next.seq === cur) || guard++ > 32) break;
      const nextTopic = next.key === curTopic.key ? curTopic : topicsRepo.getTopic(next.key);
      if (!nextTopic) throw notFound('取代者所在主题不存在: ' + next.key);
      const nextTask = nextTopic.tasks.find((x: any) => Number(x.id) === next.seq);
      if (!nextTask) throw notFound('链尖任务不存在: #' + next.seq);
      curTopic = nextTopic;
      cur = next.seq;
      task = nextTask;
    }
    if (task.status === 'cancelled') {
      throw badInput(`#${task.id} 已取消（明确作废）——不能再重开；要继续做请新建任务`);
    }
    want = cur;
  }
  const srcKey = curTopic.key;

  // 父轮次号（= 库里那一行的 round）：既是新任务的 round-1，也是本轮 callout 的编号。
  // 别再靠正文里数 callout 反推——正文现在只留当前轮，数不出来（见下面 compact）。
  const parentRound = roundOfReopenCount(task.reopenCount);

  const before = {
    status: task.status,
    consumedAt: task.consumedAt || '',
    completedAt: task.completedAt || '',
    roundSummary: task.roundSummary || '',
  };

  const body = String(text ?? '').trim();
  const fb = String(feedback ?? '').trim();

  // ── 新任务正文：显式 text 整篇替换；否则「标题行 + 本轮反馈」。
  //
  // 反馈不带 text 时，正文**整篇重建**，不是在旧正文上追加：
  //
  //   # <原任务标题> 反馈第 N 轮
  //
  //   <本轮反馈正文>
  //
  // 判据：反馈域只编排上下文，不产生新活。原始需求、历轮完成总结都在库里各有归属
  // （原始任务行、各轮 `tasks.feedback`、边的 `note`），正文再抄一份就是第 N 份副本；
  // 累积式正文还会让交付侧的 reorderRoundsForDelivery 再压一遍（同一件事做两遍，
  // 第二遍靠正则猜段）。现在正文只写「这一轮改什么」，历史靠交付侧 rounds 段指引自查。
  //
  // 评论 / 「反馈修改」无轮次语义，仍走追加（评论是并行旁支，正文该带着父任务上下文）。
  let newText = task.text;
  if (body) {
    // #197：正文无 frontmatter——直接换 markdown，归属在关联里
    newText = normalizeText(body);
  } else if (fb) {
    const heading = String(feedbackHeading ?? '').trim()
      || (kind === 'comment' ? PLAIN_FEEDBACK_HEADING : FEEDBACK_HEADING);
    const useBold = typeof feedbackBold === 'boolean' ? feedbackBold : kind !== 'comment';
    if (heading === FEEDBACK_HEADING) {
      newText = feedbackRoundBody({
        title: titleOfBody(task.text),
        round: nextRound(parentRound),
        quote,
        feedback: fb,
      });
    } else {
      newText = appendFeedback({
        base: task.text,
        heading,
        quote,
        feedback: fb,
        bold: useBold,
      });
    }
  }

  // ── 落点：默认同主题（链尖所在主题）；带 moveTo 就直接派生到目标主题
  let hostKey = srcKey;
  let moved = false;
  let movedFrom: Record<string, any> | null = null;
  if (moveTo && moveTo.cwd) {
    const toKey = topicKeyFor(String(moveTo.cwd));
    if (toKey !== srcKey) {
      hostKey = toKey;
      moved = true;
      movedFrom = { key: srcKey, name: curTopic.name, id: want };
    }
  }

  const parentRowId = tasksRepo.getTaskRow(curTopic.id, want)!.row.id;
  const created = tx((conn) => {
    // 1. 派生新任务：round = 旧.round + 1，状态 pending 立即可领
    const hostTopic = topicsRepo.ensureTopic(hostKey, {
      cwd: hostKey === srcKey ? curTopic.cwd : String(moveTo.cwd),
      name: hostKey === srcKey ? curTopic.name : basename(String(moveTo.cwd)),
    });
    const inserted = tasksRepo.insertTask(hostTopic.id, {
      text: newText,
      status: 'pending',
      round: nextRound(parentRound), // 父轮次 → 下一轮
      fromSrc: task.from || '',
      timegoal: task.timegoal || null, // 时间目标声明跟着活走（再次领取重新计时）
      // 依赖/闸门跟着活走：同队列时本地 seq 仍然有效；跨队列只带 "key:seq" 绝对引用
      blockBy:
        hostKey === srcKey
          ? task.blockBy || []
          : (task.blockBy || []).filter((d: unknown) => String(d).includes(':')),
      blocksFollowing: !!task.blocksFollowing,
      createdAt: stampNow(),
    });
    // 2. 链：src=新, dst=旧（task_links 是链的唯一来源）
    linksRepo.addLink({
      srcId: Number(
        (conn.get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', {
          t: hostTopic.id,
          s: inserted.id,
        }) || {}).id
      ),
      dstId: parentRowId,
      type: kind,
      note: fb,
      atMs: Date.now(),
    });
    // 3. 旧任务定格（#172/#177 原则收口）：
    //    - done 保持 done（终态，上一轮的交付事实不因重开而消失）；
    //    - **评论（comment）一律不取消**：评论是**并行旁支**——在同一个任务上评论两次
    //      得到两个并行的子节点（各自独立、都活着），原任务也继续活着；
    //    - reopen / feedback（改需求返工）→ cancelled + superseded 标记（取代语义）。
    if (task.status === 'done' || kind === 'comment') {
      // done 终态与评论旁支：保持原状
    } else {
      // supersededBy 必须带上绝对地址：搬到别的队列后，光写目标队列的 seq 会被
      // 顺链逻辑按源主题解析到一条完全无关的任务上。
      tasksRepo.tombstoneAsCancelled(curTopic.id, want, {
        supersededBy: hostKey === srcKey ? inserted.id : `${hostKey}:${inserted.id}`,
      });
    }
    topicsRepo.updateTopic(srcKey, { bumpRevision: true });
    if (hostKey !== srcKey) topicsRepo.updateTopic(hostKey, { bumpRevision: true });
    // 队列顺序：新任务追加到尾（JSON 时代 push 的等价物）
    topicsRepo.mutateOrder(hostKey, (order) => {
      const list = [...order];
      const at = list.indexOf(inserted.id);
      if (at >= 0) list.splice(at, 1);
      list.push(inserted.id);
      return list;
    });
    return inserted;
  });

  const hostView = topicsRepo.getTopic(hostKey)!;
  const live = hostView.tasks.find((x: any) => Number(x.id) === created.id) || null;
  return {
    status: 'ok',
    reopened: true,
    forked: false,
    id: created.id,
    parentId: want,
    key: hostView.key,
    name: hostView.name,
    before,
    kind,
    moved,
    movedFrom,
    task: live ? normalizeTask(live, hostView.tasks) : normalizeTask(created.task),
  };
}

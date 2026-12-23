// 反馈派生（重开 / 评论）：一次「用户提意见 → 新任务」的完整编排。
//
// **T04 派生模型**：重开 = 派生一条新任务，不再就地改写旧行。
//   · 旧任务定格：由模型的 parentAction 决定（feedback=取代，comment=保留，done 恒保留）
//     （旧的执行历史不该被抹掉——它记录的是"那一轮实际发生了什么"）
//   · 新任务：round = 父.round + 模型的 roundDelta；正文由模型的 buildBody 给出
//     （feedback 只有「标题 + 本轮反馈」两块，comment 追加到父正文）。状态 pending，立即可领
//   · task_links(src=新, dst=旧, type=feedback|comment) 是链的唯一来源（history[] 下线）
//   · 落点：默认同主题；带 moveTo 就直接落在目标主题（派生不需要先建后搬）
//
// **行为差异在模型里，不在这个文件里**：每种边类型是 `shared/links/` 下的一个子类，
// 本文件只做「定位任务 → 取模型 → 执行 plan（正文 / 轮次 / 父处置）→ 单事务落盘」。
// 要改某种反馈的行为，改它的类；要加一种派生边，写一个子类并注册。
// `fork`（分支）不属于反馈域——它是 `localtask add --fork-of` 的派生边。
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
import { EXT, jsonText, parseExt } from '../infra/repo/rows.js';
import {
  modelOf,
  parseFeedbackKind,
} from '../../../shared/links/kinds.js';
import { docTitleFromMd } from '../../../shared/doc-title.js';
import { roundOfReopenCount } from '../../../core/db/task-round.js';
import { linkAttachment, upsertFileAttachment } from '../../../core/attachmentdb.js';
import { localResolve } from '../../../core/localatt.js';

/** supersederRef 的出站形状（取代者的绝对地址）。 */
interface SupersederRef {
  key: string;
  seq: number;
}

/** 本轮随附附件 → 落库所需字段；资源行是否存在留给事务内判定（事务里不能 await）。 */
interface PreparedAttachment {
  id: string;
  name: string;
  localPath: string;
  mime: string;
  size: number;
  isImage: boolean;
}

/**
 * 契约里的附件只有 id + 展示字段，真实文件名 / 落盘路径在本机附件仓。
 * 台账读失败不该让整个派生失败：拿不到就按空路径落一行（清单里仍可见）。
 */
async function prepareAttachments(list: unknown): Promise<PreparedAttachment[]> {
  const { looksLikeFileId } = await import('../../../shared/attach.js');
  // CLI 走数组参数时只能是 JSON 串（逗号切分会毁掉对象），与 HTTP 的数组统一在这里收口
  let raw = list;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [];
    }
  }
  const out: PreparedAttachment[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw) ? raw : []) {
    const id = String((item as any)?.id ?? '').trim();
    if (!id || seen.has(id) || !looksLikeFileId(id)) continue;
    seen.add(id);
    let name = String((item as any)?.name ?? '').trim();
    let localPath = '';
    let mime = '';
    let size = 0;
    try {
      const hit = await localResolve(id);
      if (hit) {
        name = name || hit.name;
        localPath = hit.path;
        mime = hit.contentType || '';
        size = Number(hit.size) || 0;
      }
    } catch {
      /* 仓不可读 → 只记 id */
    }
    out.push({ id, name: name || id, localPath, mime, size, isImage: /^image\//i.test(mime) });
  }
  return out;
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
 * 唯一写入口：CLI `localtask feedback`、`POST /api/localtasks/feedback`、
 * 任务页面板、划选评论都走这里，差别只在 `kind`（见 shared/links/kinds.ts）。
 */
export async function deriveFeedback({
  cwd: rawCwd,
  key: rawKey,
  id,
  text,
  moveTo,
  kind: rawKind,
  quote,
  anchor,
  feedback,
  feedbackHeading,
  feedbackBold,
  attachments,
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

  // ── 派生计划：正文 / 轮次 / 父任务处置，三件事由模型一次给出 ──
  //
  // kind 只决定「取哪个模型」，差异是行为，写在类里（见 shared/links/）：
  // AcceptFeedback 整篇重建正文并取代父任务；CommentFeedback 追加段落并保留父任务。
  //
  // 正文口径（feedback）：`# <原题> 反馈第 N 轮` + 本轮反馈，历史不复制——
  // 原始需求在父任务行、历轮总结在各自行的 `tasks.feedback`、历轮正文在各自行。
  const model = modelOf(kind);
  const plan = model.plan({
    parent: {
      text: String(task.text ?? ''),
      round: parentRound,
      status: String(task.status ?? ''),
      roundSummary: String(task.roundSummary ?? ''),
    },
    title: titleOfBody(task.text),
    explicitText: body,
    feedback: fb,
    quote,
    heading: feedbackHeading,
    bold: feedbackBold,
  });
  // 显式 text 走 normalize（#197：正文无 frontmatter，归属在关联里）；
  // 反馈路径保留模型给出的尾换行（与既有正文口径一致，别在这里二次裁剪）。
  const newText = body ? normalizeText(plan.text) : plan.text;

  // 事务外先把本机仓的路径查好（事务里不能 await）
  const preparedAtts = await prepareAttachments(attachments);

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

  const parentRow = tasksRepo.getTaskRow(curTopic.id, want)!.row;
  const parentRowId = Number(parentRow.id);
  // 组归属跟着活走（#197，与 relocateTask 同一条规则）：moveTo 带组就用新组，
  // 否则继承父任务的组。组里的任务派生（feedback / comment）不带组归属的话，
  // 派生出来的那条在组页面里看不见——「组评论不生效」就是这个漏项。
  const groupTopicId =
    moveTo && moveTo.groupKey
      ? topicsRepo.ensureGroupTopic(String(moveTo.groupKey), String(moveTo.groupName || '')).id
      : Number(parentRow.groupTopicId ?? 0) || null;
  const created = tx((conn) => {
    // 1. 派生新任务：round = 旧.round + 1，状态 pending 立即可领
    const hostTopic = topicsRepo.ensureTopic(hostKey, {
      cwd: hostKey === srcKey ? curTopic.cwd : String(moveTo.cwd),
      name: hostKey === srcKey ? curTopic.name : basename(String(moveTo.cwd)),
    });
    const inserted = tasksRepo.insertTask(hostTopic.id, {
      text: newText,
      status: 'pending',
      round: plan.round, // 由模型的 roundDelta 决定（反馈 +1；搬队列这条不走本函数）
      fromSrc: task.from || '',
      // 时间目标不派生（#279）：子任务是新一轮，父任务的时限约束不跟过来；
      // 需要时限就在子任务 pending 期用 localtask update --duration 重设。
      timegoal: null,
      groupTopicId, // 组归属跟着活走（moveTo 带组则换组，否则继承父任务）
      // 依赖/闸门跟着活走：同队列时本地 seq 仍然有效；跨队列只带 "key:seq" 绝对引用
      blockBy:
        hostKey === srcKey
          ? task.blockBy || []
          : (task.blockBy || []).filter((d: unknown) => String(d).includes(':')),
      blocksFollowing: !!task.blocksFollowing,
      createdAt: stampNow(),
    });
    // 评论锚（P3）：划选评论把「锚在父正文哪一块」记进 ext.ext_anchor——
    // 面板「定位」跳转的依据（blockId + range + quote）；引文 quote 仍留在
    // 派生正文里供人读，锚是机器可解析的旁路指针，正文真相不变。
    if (anchor && typeof anchor === 'object') {
      const fresh = conn.get('SELECT ext FROM tasks WHERE id = :id', { id: inserted.rowId });
      conn.run('UPDATE tasks SET ext = :ext WHERE id = :id', {
        ext: jsonText({ ...parseExt(fresh?.ext), [EXT.ANCHOR]: anchor }),
        id: inserted.rowId,
      });
    }
    // 2. 附件跟着活走（#177）：父任务的全部边先继承（role / position / note 原样——doc 绑定
    //    降成 inline 的话下一轮提示词就不再带文档全文），本轮新增的挂附件区（role=attach，
    //    不进正文）。同 id 只留一条件（继承来的那条，role 不被降级）。
    const carried = new Set<string>();
    let parentEdges: any[] = [];
    try {
      parentEdges = conn.all(
        'SELECT attachment_id, role, position, note FROM task_attach WHERE task_id = :id ORDER BY position',
        { id: parentRowId }
      );
    } catch {
      parentEdges = []; // 附件是附加物：读不到不阻断派生
    }
    for (const r of parentEdges) {
      const attId = String(r.attachment_id || '');
      if (!attId) continue;
      try {
        linkAttachment(conn, {
          host: 'task',
          hostId: inserted.rowId,
          attachmentId: attId,
          role: r.role,
          position: Number(r.position) || 0,
          note: String(r.note ?? ''),
        });
        carried.add(attId);
      } catch {
        /* 单条脏边跳过，其余照挂 */
      }
    }
    for (const a of preparedAtts) {
      if (carried.has(a.id)) continue;
      try {
        if (!conn.get('SELECT id FROM attachments WHERE id = :id', { id: a.id })) {
          upsertFileAttachment(conn, {
            id: a.id,
            name: a.name,
            localPath: a.localPath,
            mime: a.mime,
            size: a.size,
            storage: a.localPath ? 'local' : '',
            meta: { isImage: a.isImage },
          });
        }
        linkAttachment(conn, { host: 'task', hostId: inserted.rowId, attachmentId: a.id, role: 'attach' });
      } catch {
        /* 单个附件失败不影响其余附件与派生 */
      }
    }
    // 3. 链：src=新, dst=旧（task_links 是链的唯一来源）
    //
    // 边不存正文：反馈正文在子任务正文里、轮次在 tasks.round 里、总结在父行
    // tasks.feedback 里——边上那份是第三份副本，还会与正文漂移。
    linksRepo.addLink({
      srcId: Number(
        (conn.get('SELECT id FROM tasks WHERE repo_topic_id = :t AND seq = :s', {
          t: hostTopic.id,
          s: inserted.id,
        }) || {}).id
      ),
      dstId: parentRowId,
      type: plan.linkType,
      atMs: Date.now(),
    });
    // 4. 旧任务定格：**由模型的 parentAction 决定**，不再按 kind 写分支。
    //    - supersede（feedback）：未完成的父任务作废并标取代者；done 由 plan 改成 keep
    //    - keep（comment）：并行旁支，父任务继续活着（同一任务可评论多次）
    if (plan.parentAction === 'supersede') {
      // supersededBy 必须带上绝对地址：搬到别的队列后，光写目标队列的 seq 会被
      // 顺链逻辑按源主题解析到一条完全无关的任务上。
      tasksRepo.tombstoneAsCancelled(curTopic.id, want, {
        supersededBy: hostKey === srcKey ? inserted.id : `${hostKey}:${inserted.id}`,
      });
    }
    topicsRepo.updateTopic(srcKey, { bumpRevision: true });
    if (hostKey !== srcKey) topicsRepo.updateTopic(hostKey, { bumpRevision: true });
    // 队列顺序：新任务追加到尾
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
    feedback: true,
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

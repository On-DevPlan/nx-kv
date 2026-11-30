#!/usr/bin/env node
// 反馈正文一次性迁移：旧形态（历史前置 + 轮次 callout）→ 信封形态（本轮在前 + 父任务引用）。
//
// 用法：
//   node --import tsx scripts/migrate-feedback-body.mjs           # 只看会改什么（dry-run）
//   node --import tsx scripts/migrate-feedback-body.mjs --apply   # 真正写库
//
// 前置：先跑 `nx-kv db backup`（或手工复制 SQLite 文件）。迁移只改 tasks.body，
// 不动 task_links / round / roundSummary——链结构不重建，只把正文压回"本轮内容"。
//
// 改写规则（逐条任务）：
//   1. 正文里存在旧轮次段（callout 或 `## 上一轮完成总结`）才处理；
//   2. 取**最后一轮**的反馈作本轮内容（没有反馈就用它的完成总结）；
//   3. 标题 = 本轮内容首句（与 composeFeedbackText 同一口径）；
//   4. 父任务取 task_links 的来源边，引用行写父任务号 + 本条 round + 边类型；
//   5. 没有来源边的任务**跳过**——剥掉历史就找不回来了，留给人工判断。
import { openLocaltaskStore, topics as topicsRepo, tasks as tasksRepo, links as linksRepo } from '../src/modules/localtask/infra/repo/index.js';
import { hasLegacyRounds, parseLegacyRounds } from '../src/shared/feedback/legacy.js';
import { feedbackRefLine, firstLineOf } from '../src/shared/feedback/envelope.js';

const APPLY = process.argv.includes('--apply');
const SHOW = 8;

const oneLine = (s, n = 100) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** 旧口径把反馈**逐行加粗**（每行套一层 `**`）；新正文不再加粗，迁移时剥掉。 */
const debold = (s) =>
  String(s || '')
    .split('\n')
    .map((line) => {
      let out = line;
      // 兼容 `****x****`（用户自己写的粗体被再包一层）
      while (/^\s*\*\*(.+)\*\*\s*$/.test(out)) out = out.replace(/^\s*\*\*(.+)\*\*\s*$/, '$1');
      return out;
    })
    .join('\n')
    .trim();

openLocaltaskStore();

let scanned = 0;
let legacy = 0;
let rewritten = 0;
const skipped = [];
const samples = [];

for (const topic of topicsRepo.listTopics()) {
  const rows = tasksRepo.listTaskRowsByTopic(topic.id);
  for (const { row, task } of rows) {
    scanned += 1;
    const body = String(task.text || '');
    if (!hasLegacyRounds(body)) continue;
    legacy += 1;

    const rounds = parseLegacyRounds(body);
    if (!rounds.length) {
      skipped.push({ key: topic.key, id: task.id, why: '识别到旧段但拆不出轮次' });
      continue;
    }
    const parent = linksRepo.parentLink(row.id);
    if (!parent) {
      skipped.push({ key: topic.key, id: task.id, why: '没有来源边，剥掉历史不可恢复' });
      continue;
    }
    const parentRow = tasksRepo.getTaskRowById(Number(parent.dst_id));
    if (!parentRow) {
      skipped.push({ key: topic.key, id: task.id, why: '来源任务已不存在' });
      continue;
    }

    const last = rounds[rounds.length - 1];
    const content = debold(last.feedback || last.ack || '');
    const title = firstLineOf(content) || firstLineOf(body) || `任务 #${task.id}`;
    // 旧 add 路径没继承 round（历史 bug：链上任务 round 全是 1），<=1 时干脆不写，
    // 交付展开就退回「父任务 round + 1」，不会写出「第 0 轮」这种错标。
    const round = Number(row.round) > 1 ? Number(row.round) : 0;
    const ref = feedbackRefLine({
      task: String(parentRow.task.id),
      round,
      kind: parent.type === 'comment' ? 'comment' : 'reopen',
    });
    const next = `${[`# ${title}`, content, ref].filter(Boolean).join('\n\n')}\n`;
    if (next === `${body.trimEnd()}\n`) continue;

    rewritten += 1;
    if (samples.length < SHOW) {
      samples.push({ key: topic.key, id: task.id, rounds: rounds.length, before: oneLine(body), after: oneLine(next) });
    }
    if (APPLY) tasksRepo.updateTask(topic.id, task.id, { text: next });
  }
}

console.log(`迁移${APPLY ? '（已写库）' : '（dry-run，加 --apply 才写）'}`);
console.log(`  扫描任务 ${scanned}，旧形态 ${legacy}，改写 ${rewritten}，跳过 ${skipped.length}`);
if (skipped.length) {
  console.log('  跳过明细（前 10 条）：');
  for (const s of skipped.slice(0, 10)) console.log(`    - ${s.key} #${s.id}：${s.why}`);
}
if (samples.length) {
  console.log('  样例：');
  for (const s of samples) {
    console.log(`    · ${s.key} #${s.id}（原 ${s.rounds} 轮）`);
    console.log(`      旧：${s.before}`);
    console.log(`      新：${s.after}`);
  }
}

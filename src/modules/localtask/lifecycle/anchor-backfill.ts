// 评论锚回填：给**没有 ext_anchor 的存量划选评论**补一次锚（P3 上线前创建的旧评论）。
//
// 口径（与 submitCommentInPlace 的造锚路径同源）：
//   · 引文来源：评论正文里的引用块——`> 锚定：` / `> 锚定自「…」：` 标记行之后的 `>` 行，
//     每个非空行当一条独立候选引文（旧评论一条可能引多段，ext_anchor 单锚，取第一条命中的）；
//   · 解析：resolveAnchor 引文兜底路径（全文 indexOf + 上下文打分），命中才写——
//     漂移 / 父正文空 / 无引文一律跳过并计数（宁可少标，不标错）；
//   · 父任务缺块索引（v26 建表无回填，存量正文首存前没有索引行）时先补建索引再解析，
//     否则引文兜底拿不到 blockId，锚永远造不出来——这正是旧评论无锚的第二根因；
//   · 幂等：已有锚的评论跳过；serve 每次启动跑一次，回填完即空转。
import { getDb } from '../../../core/db/index.js';
import { tx } from '../../../core/db/tx.js';
import { listBodyBlocks, replaceBodyBlocks } from '../../../core/attachmentdb/blocks.js';
import {
  liveBodyBlocks,
  reconcileBlocks,
  resolveAnchor,
  makeAnchor,
} from '../../../shared/blocks/index.js';
import { EXT, parseExt, jsonText } from '../infra/repo/rows.js';

/** 回填结果（CLI / 日志共用）。 */
export interface AnchorBackfillResult {
  /** 无锚的存量划选评论数 */
  scanned: number;
  /** 已补写锚的评论（含父索引补建） */
  anchored: number;
  /** 正文里没有「锚定」引用块 */
  noQuote: number;
  /** 引文在父正文里找不到（正文已被改） */
  drifted: number;
  /** 父任务正文为空 */
  noBody: number;
  /** 明细（key#评论 → 父任务）——seq 跨主题会撞号，key 才是唯一坐标 */
  details: Array<{ key: string; comment: number; parent: number; state: 'anchored' | 'no-quote' | 'drifted' | 'no-body' }>;
}

/** 「锚定：/ 锚定自「…」：」标记行（旧评论引文的开始）。 */
const ANCHOR_MARKER = /^\s*>\s*(?:锚定自「[^」]*」|锚定)\s*[：:]\s*$/;

/** 从评论正文提取候选引文：标记行之后的连续 `>` 行，剥前缀取非空行。 */
export function extractQuoteLines(body: unknown): string[] {
  const out: string[] = [];
  const lines = String(body ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!ANCHOR_MARKER.test(line)) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const raw = lines[j] ?? '';
      if (!/^\s*>/.test(raw)) break;
      const t = raw.replace(/^\s*>\s?/, '').trim();
      if (t) out.push(t);
    }
  }
  return out;
}

/** 回填主体：扫描 → 逐条补锚 → 返回报告。幂等（有锚即跳过）。 */
export function backfillCommentAnchors(): AnchorBackfillResult {
  const db = getDb();
  const rows: any[] = db.all(
    `SELECT t.id AS cid, t.seq AS cseq, t.ext AS cext, t.body AS cbody,
            p.id AS pid, p.seq AS pseq, p.body AS pbody, tp.key AS tkey
       FROM tasks t
       JOIN task_links l ON l.src_id = t.id AND l.type = 'comment'
       JOIN tasks p ON p.id = l.dst_id
       JOIN topics tp ON tp.id = t.repo_topic_id
      -- 只扫划选评论：普通评论本来就没有引文块，扫了只会每次启动都记「无引文」
      WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL
        AND t.body LIKE '%锚定%'`,
  );

  const result: AnchorBackfillResult = { scanned: 0, anchored: 0, noQuote: 0, drifted: 0, noBody: 0, details: [] };
  for (const r of rows || []) {
    // 已有锚（含并发已补）跳过——幂等闸门
    if (parseExt(r.cext)[EXT.ANCHOR]) continue;
    result.scanned++;
    const state = (s: AnchorBackfillResult['details'][number]['state']) => {
      result.details.push({ key: String(r.tkey || ''), comment: Number(r.cseq), parent: Number(r.pseq), state: s });
      return s;
    };
    const quotes = extractQuoteLines(r.cbody);
    if (!quotes.length) {
      result.noQuote++;
      state('no-quote');
      continue;
    }
    const parentBody = String(r.pbody ?? '');
    if (!parentBody.trim()) {
      result.noBody++;
      state('no-body');
      continue;
    }
    const texts = liveBodyBlocks(parentBody);
    let indexRows = listBodyBlocks(db, 'task', String(r.pid));
    // 父任务缺索引（v26 前的存量正文首存前无行）→ 先按当前正文发号补建，否则锚拿不到 blockId
    let indexMissing = false;
    let minted: ReturnType<typeof reconcileBlocks> = [];
    if (!indexRows.length) {
      indexMissing = true;
      minted = reconcileBlocks([], texts);
      indexRows = minted;
    }
    let anchor: ReturnType<typeof makeAnchor> | null = null;
    for (const q of quotes) {
      const hit = resolveAnchor({ quote: { exact: q } }, indexRows, texts);
      if (hit.blockId && hit.seq != null && hit.range) {
        anchor = makeAnchor({
          blockId: hit.blockId,
          text: String(texts[hit.seq] ?? ''),
          start: hit.range.start,
          end: hit.range.end,
          target: { kind: 'task', id: String(r.pid) },
        });
        break; // 单锚容量：第一条命中的引文（其余引文人读仍在正文里）
      }
    }
    if (!anchor) {
      result.drifted++;
      state('drifted');
      continue;
    }
    tx(
      (conn) => {
        // 事务内复核：评论仍活着、仍无锚（并发派生/删除时不重复写）
        const cur: any = conn.get('SELECT ext, deleted_at FROM tasks WHERE id = :id', { id: Number(r.cid) });
        if (!cur || cur.deleted_at != null || parseExt(cur.ext)[EXT.ANCHOR]) return;
        conn.run('UPDATE tasks SET ext = :ext WHERE id = :id', {
          ext: jsonText({ ...parseExt(cur.ext), [EXT.ANCHOR]: anchor }),
          id: Number(r.cid),
        });
        // 补建的父索引同事务落盘（派生物，整体替换幂等）
        if (indexMissing) replaceBodyBlocks(conn, 'task', String(r.pid), minted);
        result.anchored++;
        state('anchored');
      },
      { mode: 'IMMEDIATE' },
    );
  }
  return result;
}

/** serve 启动例行的锚回填：延迟跑一次（回填完后续启动空转）。失败不影响面板。 */
export function startAnchorBackfillOnce({ delayMs = 10 * 1000 }: { delayMs?: number } = {}): void {
  const timer = setTimeout(() => {
    try {
      const r = backfillCommentAnchors();
      if (r.scanned > 0) {
        const skipped = [
          r.drifted ? `漂移 ${r.drifted}` : '',
          r.noQuote ? `无引文 ${r.noQuote}` : '',
          r.noBody ? `父正文空 ${r.noBody}` : '',
        ].filter(Boolean).join('，');
        console.log(
          `[评论锚] 回填：无锚评论 ${r.scanned} 条 → 补锚 ${r.anchored}` +
            (skipped ? `，跳过（${skipped}）` : ''),
        );
      }
    } catch (e) {
      console.error('[评论锚] 回填失败: ' + String((e as Error)?.message || e));
    }
  }, delayMs);
  timer.unref?.();
}

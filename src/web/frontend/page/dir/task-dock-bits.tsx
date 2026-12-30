// 任务编辑页 dock 里 check / 反馈两块内容（#383 起评论 / 反馈编辑页也装同一份）。
//
// 抽出来的唯一目的就是「同一套 mdw-* 类名与文案只有一处」：两个宿主的差别只是
// 反馈块要不要给动作按钮——评论 / 反馈编辑页已经在写反馈，再点「反馈」会叠开
// 第二个编辑页把当前草稿顶掉。
import type { MouseEvent, RefObject } from 'react';
import { useLocalPathOpener } from '../../components/md/local-path-link.js';
import { fmtSec } from './task-utils.js';
import type { ChainApiItem, GoalLogState } from './task-utils.js';
import type { LocalTask } from '../../types.js';

/** 时间目标逐轮 check 记录（任务页 / 评论页 dock 的 check tab）。 */
export function GoalLogBody({ goalLog }: { goalLog: GoalLogState }) {
  return (
    <div className="mdw-dock-check">
      {goalLog.busy && !goalLog.data ? <div className="mdw-dock-empty">读取中…</div> : null}
      {goalLog.error ? <div className="mdw-dock-empty">读取失败：{goalLog.error}</div> : null}
      {goalLog.data ? (
        <>
          <div className="mdw-dock-meta mono">
            {`时间目标 ${goalLog.data.duration || '—'}`}
            {goalLog.data.startedAt ? ` · 开始 ${goalLog.data.startedAt}` : ''}
            {goalLog.data.deadline ? ` · 截止 ${goalLog.data.deadline}` : ' · 尚未开始计时'}
            {goalLog.data.archived ? ' · 已归档' : ''}
            {` · ${goalLog.data.count || 0} 轮`}
          </div>
          {(goalLog.data.count || 0) > 0 ? (
            <div className="mdw-goal-log">
              {goalLog.data.entries.map((e, i) => (
                <div key={`${e.checkedAt}-${i}`} className="mdw-goal-log-row">
                  <div className="mdw-goal-log-head mono">
                    R{i + 1} · {e.checkedAt} · {e.reached ? '已到点' : '未到点'} · 已用{' '}
                    {fmtSec(e.elapsedSec)} · 剩余 {fmtSec(e.remainingSec)}
                  </div>
                  {e.summary ? <div className="mdw-goal-log-body">{e.summary}</div> : null}
                  {e.progress ? <div className="mdw-goal-log-prog">{e.progress}</div> : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="mdw-dock-empty">还没有 check 记录</div>
          )}
        </>
      ) : null}
    </div>
  );
}

export interface TaskReviewBodyProps {
  taskRow: LocalTask | null;
  /** roundSummary 渲染后的 HTML（调用方按正文同一套 md 渲染） */
  ackHtml: string;
  /** 链上还有派生子任务 → 收起反馈入口，只留「去最新一轮」 */
  isChainTip?: boolean;
  latestChild?: ChainApiItem | null;
  openFeedback?: (() => void) | null;
  openLatestRound?: (() => void) | null;
  reviewBarRef?: RefObject<HTMLDivElement | null>;
  /** false = 只读展示完成总结（评论 / 反馈编辑页：不给会叠开编辑页的动作） */
  actions?: boolean;
}

/** 完成总结 + 反馈入口（任务页 dock 的 feedback tab）。 */
export function TaskReviewBody({
  taskRow,
  ackHtml,
  isChainTip = true,
  latestChild = null,
  openFeedback = null,
  openLatestRound = null,
  reviewBarRef,
  actions = true,
}: TaskReviewBodyProps) {
  const openLocalPath = useLocalPathOpener();
  const onReviewClick = (e: MouseEvent<HTMLDivElement>) => {
    const hit = (e.target as HTMLElement | null)?.closest?.('[data-local-path]');
    const target = hit?.getAttribute('data-local-path');
    if (target) void openLocalPath(target);
  };
  if (!taskRow?.completedAt) return <div className="mdw-dock-empty">还没有完成总结</div>;
  return (
    <div className="mdw-review" ref={reviewBarRef}>
      <div className="mdw-review-main">
        <span className="mdw-review-badge">已完成 · 等你看结果</span>
        <span className="mdw-review-at mono">{taskRow.completedAt}</span>
        {taskRow.roundSummary ? (
          /* #283：全文常驻显示（超高时块内滚动，无展开/收起按钮） */
          <div
            className="mdw-review-sum"
            title="agent 做完后的总结"
            onClick={onReviewClick}
            dangerouslySetInnerHTML={{ __html: ackHtml }}
          />
        ) : null}
      </div>
      {actions ? (
        <div className="mdw-review-acts">
          {/* #245：每个任务节点都支持反馈——在旧轮次上反馈是任务链树的正常分叉（链的真相是树，taskChain.tree）。 */}
          {openFeedback ? (
            <button type="button" className="ghost" onClick={openFeedback} title="新开任务携带反馈（原任务不变）">
              反馈
            </button>
          ) : null}
          {(!isChainTip && latestChild && openLatestRound) ? (
            <button type="button" className="ghost" onClick={openLatestRound}>
              去最新一轮 #{latestChild.id}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
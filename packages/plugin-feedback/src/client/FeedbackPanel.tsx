// 任务页底部 dock 的「反馈」面板（插件侧实现）。
//
// 只做三件事：收集文字 → `api.submitFeedback`（宿主走 localtask.reopen）→ 跳到派生出的新任务。
// 正文拼装（标题取首句 / 父任务引用块 / 轮次号）全在服务端，插件不复制这套规则——
// 这也是它当初从宿主搬出来时唯一不能搬的东西。
import { useCallback, useRef, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

export default function FeedbackPanel({ api }: { api: PluginClientApi }) {
  // 任务从创建起就是真实实体：直接按任务号提交。
  const taskId = String(api.ctx.location?.taskId || '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // api 会随任务行刷新重建（useMemo 依赖 ctx/app），提交回调只读它的最新引用。
  const apiRef = useRef(api);
  apiRef.current = api;

  const submit = useCallback(async () => {
    const body = text.trim();
    if (!body) {
      apiRef.current.toast('写一下要改的地方');
      return;
    }
    if (!taskId) {
      apiRef.current.toast('先选中一条任务再反馈');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiRef.current.submitFeedback({ taskId, feedback: body });
      setText('');
      if (!res.id) {
        apiRef.current.toast('反馈已提交，但未拿到新任务编号');
        return;
      }
      apiRef.current.toast(`已反馈 #${taskId} → 新任务 #${res.id}`);
      apiRef.current.openTask({
        task: res.id,
        ...(res.key ? { key: res.key } : {}),
        name: `#${res.id}（反馈）`,
      });
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setBusy(false);
    }
  }, [taskId, text]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className="fbk-panel">
      <div className="fbk-head">
        <span className="fbk-tag">反馈</span>
        <span className="fbk-target">{taskId ? `#${taskId}` : '未选中任务'}</span>
        <span className="fbk-hint">
          提交后新开一条任务携带这条意见；已完成的任务保持原样，未完成的任务会被新任务取代。
        </span>
      </div>
      <textarea
        className="fbk-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="写下要改的地方…（Ctrl / ⌘ + Enter 提交）"
        aria-label="反馈内容"
        spellCheck={false}
      />
      {error ? <div className="fbk-err">{error}</div> : null}
      <div className="fbk-foot">
        <span className="fbk-tip">正文由服务端拼装：首句作标题，末尾附父任务引用块</span>
        <button type="button" className="fbk-submit" disabled={busy || !text.trim()} onClick={() => void submit()}>
          {busy ? '提交中…' : '提交反馈'}
        </button>
      </div>
    </div>
  );
}

// 「引用原文」面板（主区右侧并排）：评论引用的是**正文里的哪一段**，就在原文里把那一段
// 标出来给人看，而不是只把整条任务打开让人自己找。
//
// 数据两条 GET：块索引（持久块 ID）+ 任务正文（块文本）；解析走 resolveAnchor 的三级降级：
//   anchored（块 ID 命中）→ re-anchored（按引文重找块）→ drifted（原文已改，只能显示引文）。
// 面板本身无状态落盘：config 里带 anchorJson/quote，重开面板结果一致。
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { liveBodyBlocks } from '../../modules/md/md-parse.js';
import { resolveAnchor } from '../../../../shared/blocks/index.js';
import type { BlockAnchor, ResolvedAnchor } from '../../../../shared/blocks/index.js';
import { getTaskBlocks, getTaskItem } from './api.js';
import { queueAnchorJump } from '../dir/task-anchor.js';

interface QuotePanelProps {
  /** 原文所在队列（组锚定页也是成员队列的 key） */
  dirKey?: string;
  /** 原文任务编号（主题内 seq） */
  task?: string | number;
  /** 评论锚（JSON 字符串：config 要能序列化、也要能参与页签去重） */
  anchorJson?: string;
  /** 兜底引文（无锚 / 漂移时显示当时引用的文字） */
  quote?: string;
}

interface QuoteState {
  loading: boolean;
  error?: string;
  /** 原文队列 key（组页打开时 dirKey 可能是 boardId，以接口回包为准） */
  key?: string;
  title?: string;
  seq?: number | null;
  anchorState?: ResolvedAnchor['state'];
  before?: string;
  block?: string;
  after?: string;
  range?: { start: number; end: number } | null;
}

const STATE_LAB: Record<string, string> = {
  anchored: '已定位原文段落',
  're-anchored': '按引文重新定位',
  drifted: '锚点已漂移：原文已改',
};

function parseAnchor(json?: string): BlockAnchor | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' ? (v as BlockAnchor) : null;
  } catch {
    return null;
  }
}

/** 正文第一行当标题（与任务页同一口径）。 */
function titleOf(body: string): string {
  const line = String(body || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  return line.replace(/^#+\s*/, '').slice(0, 80);
}

export default function QuotePanel({ dirKey, task, anchorJson, quote = '' }: QuotePanelProps) {
  const app = useApp();
  const srcId = Number(task) || 0;
  const anchor = useMemo(() => parseAnchor(anchorJson), [anchorJson]);
  const [st, setSt] = useState<QuoteState>({ loading: true });

  useEffect(() => {
    if (!srcId) {
      setSt({ loading: false, error: '没有可显示的原文' });
      return undefined;
    }
    let dead = false;
    setSt({ loading: true });
    const q = `key=${encodeURIComponent(dirKey || '')}&id=${srcId}`;
    Promise.all([getTaskBlocks(q), getTaskItem(q)])
      .then(([blk, item]) => {
        if (dead) return;
        const body = String(item?.text ?? '');
        const texts = liveBodyBlocks(body);
        // 有锚用锚；没有锚就拿引文兜底（旧评论只有引用块）
        const hit = resolveAnchor(anchor || { quote: { exact: quote } }, blk?.blocks || [], texts);
        const seq = hit.seq;
        setSt({
          loading: false,
          key: String(blk?.key || dirKey || item?.key || ''),
          title: titleOf(body),
          seq,
          anchorState: hit.state,
          before: seq != null ? String(texts[seq - 1] ?? '') : '',
          block: seq != null ? String(texts[seq] ?? '') : '',
          after: seq != null ? String(texts[seq + 1] ?? '') : '',
          range: hit.range,
        });
      })
      .catch((e) => {
        if (!dead) setSt({ loading: false, error: String((e as Error).message || e) });
      });
    return () => {
      dead = true;
    };
  }, [srcId, dirKey, anchor, quote]);

  const openSource = (locate: boolean) => {
    if (!app.openPage) return;
    app.openPage({ dirKey: st.key || dirKey || '', task: String(srcId), name: `原文 #${srcId}` });
    // 目标页挂载后自己滚到那一段：队列按 rowId（锚的 target）或 key+seq 对上
    if (locate && anchor) {
      queueAnchorJump({ rowId: anchor.target?.id, key: st.key || dirKey || '', task: srcId }, anchor);
    }
  };

  const block = st.block;
  const range = st.range;

  return (
    <div className="qte">
      <div className="qte-head">
        <span className="qte-tag">引用原文</span>
        <span className="qte-title">
          <span className="mono">#{srcId}</span>
          {st.title ? ` · ${st.title}` : ''}
        </span>
        <span className="grow" />
        {block != null && anchor ? (
          <button type="button" className="btn ghost sm" onClick={() => openSource(true)}>
            在原文中定位
          </button>
        ) : null}
        <button type="button" className="btn sm" onClick={() => openSource(false)} disabled={!srcId}>
          打开原文
        </button>
      </div>

      {st.loading ? <div className="pad muted">载入中…</div> : null}
      {!st.loading && st.error ? <div className="pad muted">原文读取失败：{st.error}</div> : null}

      {!st.loading && !st.error && block != null ? (
        <div className="qte-doc">
          {st.before ? <div className="qte-ctx">{st.before}</div> : null}
          <div className="qte-block">
            {range && range.end > range.start ? (
              <>
                {block.slice(0, range.start)}
                <mark>{block.slice(range.start, range.end)}</mark>
                {block.slice(range.end)}
              </>
            ) : (
              <mark>{block}</mark>
            )}
          </div>
          {st.after ? <div className="qte-ctx">{st.after}</div> : null}
        </div>
      ) : null}

      {!st.loading && !st.error && block == null ? (
        <div className="qte-miss">
          {quote.trim() ? '原文已改动，定位不到原段落——下面是当时引用的文字。' : '这条评论没有引用原文。'}
          {quote.trim() ? <div className="qte-quote">{quote}</div> : null}
        </div>
      ) : null}

      {!st.loading && !st.error && st.anchorState ? (
        <div className="qte-foot">
          <span className={`qte-chip${st.anchorState === 'drifted' ? ' is-drifted' : ''}`}>
            {STATE_LAB[st.anchorState] || st.anchorState}
          </span>
        </div>
      ) : null}
    </div>
  );
}
// 文档列入口（DocsEntry，#383）：拆成三个各司其职的按钮，整块不再代理点击。
//   ① 主篇 chip（绿点 +「主篇」+ 标题）= 按钮，点了直接打开主篇正文；
//      无主篇 / 主篇只占位没正文 → 虚线 CTA「＋ 写项目介绍」：有占位进补正文，没主篇真的新建（createRef
//      对 owner 还没有主篇的仓库会直接绑成 position=0 主篇）并立即打开编辑。
//   ② 右侧「查看全部 N 篇 →」/ 弱化「文档列表 →」= 按钮，打开右侧栏「文档列表」（onOpen）。
//   N = 可读篇数：主篇有正文（exists）才算 1，再加补充篇——和右栏列表里能读到的篇数一致。
// 仓库表、参考仓库区块、参考面板三处复用；props 里带 repoKey / repoName 供新建主篇。
import { useRef, useState } from 'react';
import { useApp } from '../../app-context.jsx';
import { useToast } from '../../components/toast/index.jsx';
import { BindTag } from '../../components/bindings/bind-tags.js';
import { useWikiNav } from '../doc/use-wiki-nav.js';
import { createDoc } from '../../refs/ops.js';
import { Icon } from '../../components/icons.jsx';
import { IconPlus } from './icons.jsx';
import type { RepoDocs } from './repo-table.js';

/** DocsEntry 入参。 */
export interface DocsEntryProps {
  docs?: RepoDocs | null;
  /** 仓库 key：新建主篇时绑定到它（新 ref 自动成为 position=0 主篇） */
  repoKey?: string;
  /** 仓库名：新建主篇的默认首行标题 */
  repoName?: string;
  /** 打开右侧栏「文档列表」 */
  onOpen: () => void;
}

export function DocsEntry({ docs, repoKey, repoName, onOpen }: DocsEntryProps) {
  const app = useApp();
  const toast = useToast();
  const { openByDocId } = useWikiNav();
  const [busy, setBusy] = useState(false);
  // 在途守卫：连点「写项目介绍」只发一次新建请求
  const busyRef = useRef(false);

  const main = docs && docs.main;
  const links = (docs && docs.links) || [];
  const readable = !!(main && main.exists);
  const total = (readable ? 1 : 0) + links.length;
  const extra = repoKey ? { repoKey } : {};
  const mainId = main ? main.docId || (main.refId ? 'ref:' + main.refId : '') : '';
  const mainName = main ? main.title || main.desc || repoName || '主篇' : '';
  const mainTip = main
    ? [main.title, main.summary && `摘要：${main.summary}`].filter(Boolean).join('\n') || mainName
    : '';
  const listTip = `右栏「文档列表」：主篇 ${readable ? 1 : 0} 篇 · 补充 ${links.length} 篇`;

  const openMain = () => {
    if (mainId) void openByDocId(mainId, null, extra);
  };

  /** 虚线 CTA：主篇已占位（正文为空）→ 进去补正文；没有主篇 → 新建并直接进编辑。 */
  const writeMain = () => {
    if (busyRef.current) return;
    if (mainId) {
      openMain();
      return;
    }
    if (!repoKey) {
      onOpen();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    createDoc({ owner: 'repo', repo: repoKey, title: repoName || '项目介绍' })
      .then((refId) => {
        void app.refreshRepos?.();
        void openByDocId('ref:' + refId, null, extra);
      })
      .catch((e: unknown) => toast(String((e as Error).message || e)))
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  };

  return (
    <div className="rp-dc">
      {readable ? (
        <button
          type="button"
          className="rp-dc-main"
          title={'打开主篇正文' + (mainTip ? '\n' + mainTip : '')}
          onClick={openMain}
        >
          <BindTag t={{ id: 'main', label: mainName, kind: 'repo', main: true, title: mainTip || mainName }} />
          <span className="rp-dc-go"><Icon name="jump" size={11} /></span>
        </button>
      ) : (
        <button
          type="button"
          className="rp-dc-write"
          disabled={busy}
          title={mainId ? '主篇已占位、正文为空——点这里进去补正文' : '新建主篇并直接进入编辑（正文首行 # 作标题，绑定为 position=0 主篇）'}
          onClick={writeMain}
        >
          <IconPlus size={12} />
          {busy ? '新建中…' : '写项目介绍'}
        </button>
      )}
      {total > 0 ? (
        <button type="button" className="rp-dc-all" title={listTip} onClick={onOpen}>
          查看全部 <b>{total}</b> 篇 <span className="rp-dc-ar" aria-hidden="true">→</span>
        </button>
      ) : (
        <button type="button" className="rp-dc-all is-muted" title={listTip} onClick={onOpen}>
          文档列表 <span className="rp-dc-ar" aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}

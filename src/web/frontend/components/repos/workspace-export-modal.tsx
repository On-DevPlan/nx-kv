// 组 → VSCode 工作区导出弹窗（#212）。
//
// 组（= 分支）本身就对应一份「一起打开」的仓库集合：组成员的本地路径直接进
// .code-workspace 的 folders；参考仓库是只读参考，默认一起带，但由用户勾选
// （有些人只想看自己的仓库）。文件在浏览器端生成下载，不往本机磁盘写东西。
import { useState } from 'react';
import { useToast } from '../../components/toast/index.jsx';
import { Button } from '../../components/button/index.js';
import { Modal } from '../../components/popup/index.js';
import { boardWorkspace } from '../../page/repos/api.js';
import type { BoardRecord } from '../../page/repos/repo-table.js';

export interface WorkspaceExportModalProps {
  board: BoardRecord;
  onClose: () => void;
}

export default function WorkspaceExportModal({ board, onClose }: WorkspaceExportModalProps) {
  const toast = useToast();
  const [includeRefs, setIncludeRefs] = useState(true);
  const [busy, setBusy] = useState(false);

  const memberCount = (board.repos || []).length;

  const download = async () => {
    setBusy(true);
    try {
      const r = await boardWorkspace(board.id, includeRefs);
      // 浏览器直接下载：内容就是 API 返回的全文（与 CLI 打印的逐字一致）
      const blob = new Blob([r.content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = r.fileName;
      a.click();
      URL.revokeObjectURL(url);
      const refs = r.refFolders.length;
      const skipped = r.missing.length;
      toast(
        `已导出「${board.name}」：${r.folders.length} 个仓库`
        + (refs ? ` + ${refs} 个参考仓库` : '')
        + (skipped ? `（跳过 ${skipped} 个占位成员）` : ''),
      );
      onClose();
    } catch (e) {
      toast(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`导出 VSCode 工作区 · ${board.name}`} onClose={busy ? null : onClose} size="md">
      <div className="rp-gl">
        <div className="rp-gl-note">
          {'把组成员的本地路径写进 .code-workspace（多根工作区），浏览器直接下载；'
            + '占位成员（本机没有登记）不会进工作区。CLI 等价：nx-kv board workspace ' + board.id + ' > x.code-workspace'}
        </div>
        <label className="rp-ws-check">
          <input
            type="checkbox"
            checked={includeRefs}
            onChange={(e) => setIncludeRefs(e.target.checked)}
          />
          <span>把参考仓库也一并导出（组级绑定 + 成员各自绑定的参考仓库，按路径去重）</span>
        </label>
        <div className="rp-gl-note">组成员 {memberCount} 个；导出后可用 VSCode「打开工作区」一键带起这一组。</div>
        <div className="rp-gl-acts">
          <span className="spacer" />
          <Button variant="secondary" disabled={busy} onClick={onClose}>取消</Button>
          <Button variant="primary" disabled={busy} onClick={() => void download()}>导出并下载</Button>
        </div>
      </div>
    </Modal>
  );
}

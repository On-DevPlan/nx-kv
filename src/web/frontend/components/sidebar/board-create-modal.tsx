// 侧栏「＋」菜单的新建看板弹窗（名称 + 初始描述）。
// 从 index.tsx 拆出来，给侧栏主文件守住行数门禁。
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { Modal } from '../popup/index.jsx';
import { useGuard, useToast } from '../toast/index.jsx';

export interface BoardCreateModalProps {
  onClose: () => void;
  /** 建好后刷新（看板清单 + 本机队列） */
  onCreated?: () => void | Promise<void>;
}

export default function BoardCreateModal({ onClose, onCreated }: BoardCreateModalProps) {
  const toast = useToast();
  const guard = useGuard();
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const save = () => guard(async () => {
    if (inFlight.current || !name.trim()) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await api('/api/boards', { method: 'POST', body: { name: name.trim(), desc: desc.trim() } });
      toast('已新建看板 ' + name.trim());
      await onCreated?.();
      onClose();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  });

  return (
    <Modal title="新建看板（项目组）" onClose={onClose} busy={busy}>
      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="sb-board-name">名称</label>
          <input
            id="sb-board-name"
            autoFocus
            value={name}
            spellCheck="false"
            placeholder="看板名，如 前端 / nx 家族"
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label htmlFor="sb-board-desc">初始描述</label>
          <textarea
            id="sb-board-desc"
            rows={3}
            spellCheck="false"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </div>
        <div className="form-acts">
          <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>取消</button>
          <button type="button" className="btn" disabled={!name.trim() || busy} onClick={save}>新建看板</button>
        </div>
      </div>
    </Modal>
  );
}

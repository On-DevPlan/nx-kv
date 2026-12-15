// 设置面板（浮动）：左侧 tab 导航 + 右侧内容区。
//
// 为什么是浮动面板：设置是「临时开一块、看完就关」的东西，长期占工作区不合适；
// 齿轮按钮（侧边栏头部 / 窄轨）打开它，重复点只聚焦已开的那块。
//
// 分区（tab）竖排在面板左侧——设置项一多，堆成一根长列就得上下滚；
// 竖排导航把「有哪几类设置」摊开在一眼可见的位置，点哪看哪（只响应点击，
// 不随鼠标悬浮切换——避免路过就把正在编辑的页切走）。
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { getSettings, saveSettings, getOrphans, purgeOrphans } from './api.js';
import { useApp } from '../../app-context.jsx';
import { useToast } from '../../components/toast/index.jsx';
import { useDialog } from '../../components/popup/index.jsx';
import { Icon } from '../../components/icons.jsx';
import { Button } from '../../components/button/index.jsx';
import PromptTemplatesSection from './prompt-templates-section.jsx';
import PluginsSection from './plugins-section.jsx';
import './style.css';

/** 一个设置分区 = 左侧导航的一项 = tab。 */
interface SettingsSection {
  id: string;
  label: string;
  icon: string;
}

// 偏好与工作区合并（#376）：两栏各只剩一条目，分开只多一次导航——
// 「怎么显示面板」（侧栏默认收起）与「回到初始布局」同属面板外观与行为，归进一个分区。
const SECTIONS: SettingsSection[] = [
  { id: 'pref', label: '偏好', icon: 'sidebar' },
  { id: 'storage', label: '本机存储', icon: 'archive' },
  { id: 'docsCleanup', label: '文档清理', icon: 'archive' },
  { id: 'prompts', label: '提示词模板', icon: 'flow' },
  { id: 'plugins', label: '插件', icon: 'flow' },
];

/** 孤儿清单的一行（/api/docs/orphans 的响应形状）。 */
interface OrphanRowView {
  refId: string;
  desc: string;
  origin: string;
  locator: string;
  unboundAt: number | null;
  remainingDays: number;
  due: boolean;
  hasBody: boolean;
  bodyBytes: number;
}

/** 清理留痕的一行。 */
interface OrphanLogView {
  refId: string;
  desc: string;
  deletedAt: number;
  ttlDays: number;
  reason: string;
}

interface OrphanData {
  ttlDays: number;
  total: number;
  due: number;
  dueEmpty: number;
  dueWithBody: number;
  dueSoon: number;
  untimed: number;
  orphans: OrphanRowView[];
  recentDeletions: OrphanLogView[];
  eligible?: string[];
  deleted?: OrphanLogView[];
}

/** 毫秒 → 本地「YYYY-MM-DD HH:mm」；空值给破折号。 */
function fmtAt(ms?: number | null): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function SettingsPanel() {
  const app = useApp();
  const toast = useToast();
  const { dialog, node: dialogNode } = useDialog();
  const prefs = app.prefs;
  const patchPrefs = app.patchPrefs || (() => {});

  const [tab, setTab] = useState('pref');
  // 浮窗内部回流交给 workspace/open.ts 的 scheduleFloatReflow（#282）：
  // 必须在入场弹性动画（transform:scale 0.34s）落定后回流——动画期间 flexlayout 量到的是
  // 被 scale 扭曲的矩形，早回流（rAF）反而二次烘焙出「内容只占弹窗六成」。这里不再自行回流。
  // /api/setting 的响应（外部数据边界）：字段按后端 schema 读
  const [cfg, setCfg] = useState<Record<string, any> | null>(null);
  const [busy, setBusy] = useState(false);
  // 孤儿文档清单（/api/docs/orphans）：失绑时间 / 剩余天数 / 是否有正文
  const [orphans, setOrphans] = useState<OrphanData | null>(null);
  const [orphanBusy, setOrphanBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setCfg(await getSettings());
    } catch (e) {
      toast('读取设置失败：' + ((e as Error).message || e));
    }
  }, [toast]);

  const loadOrphans = useCallback(async () => {
    try {
      setOrphans((await getOrphans()) as OrphanData);
    } catch (e) {
      toast('读取孤儿文档失败：' + ((e as Error).message || e));
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (tab === 'docsCleanup') void loadOrphans();
  }, [tab, loadOrphans]);

  const guard = (fn: () => Promise<unknown>) => fn().catch((e: Error) => toast(String(e.message || e)));

  // 预演 / 立即清理：立即清理前必须确认；有正文的到期孤儿后端不会删
  const runOrphanGc = (apply: boolean) =>
    guard(async () => {
      if (apply) {
        const ok = await dialog({
          title: '立即清理孤儿文档',
          message: '软删所有「到期 + 没有正文」的孤儿文档；有正文的只列清单，不会自动删。继续？',
          okText: '清理',
        });
        if (!ok) return;
      }
      setOrphanBusy(true);
      try {
        const r = (await purgeOrphans({ apply })) as OrphanData;
        setOrphans(r);
        toast(
          apply
            ? `已清理 ${r.deleted?.length ?? 0} 篇孤儿文档`
            : `预演：将清理 ${r.eligible?.length ?? 0} 篇孤儿文档（未删除）`
        );
      } finally {
        setOrphanBusy(false);
      }
    });

  const saveSetting = (patch: Record<string, unknown>) =>
    guard(async () => {
      setBusy(true);
      try {
        setCfg(await saveSettings(patch));
        toast('已保存');
      } finally {
        setBusy(false);
      }
    });

  // ─── 各分区内容 ──────────────────────────────────────────────────────
  const bodies: Record<string, ReactNode> = {
    pref: (
      <>
        <div className="setp-row">
          <span>侧边栏默认收起</span>
          <button
            className={'toggle' + (prefs?.defaultFolded ? ' on' : '')}
            onClick={() => patchPrefs({ defaultFolded: !prefs?.defaultFolded })}
          >
            <span className="dot" />
            {prefs?.defaultFolded ? '开' : '关'}
          </button>
        </div>
        <div className="setp-note">
          只影响下次打开面板时的初始状态；当前侧栏的收起/展开随时可点侧栏头部按钮切换，不受此开关影响。
        </div>
        <div className="setp-row">
          <span>布局</span>
          <Button
            variant="secondary"
            onClick={async () => {
              const ok = await dialog({
                title: '重置为初始两栏',
                message: '丢掉存下来的布局，回到初始的两栏（目录 + 开始）？',
                okText: '重置',
              });
              if (!ok) return;
              if (app.shell) app.shell.resetLayout();
            }}
          >
            重置为初始两栏
          </Button>
        </div>
        <div className="setp-row">
          <span>快捷键</span>
          <span className="setp-keys">
            <kbd>Ctrl/⌘</kbd>
            <kbd>,</kbd>
            <span className="setp-keys-what">打开或聚焦本设置</span>
            <kbd>Ctrl/⌘</kbd>
            <kbd>S</kbd>
            <span className="setp-keys-what">保存当前面板</span>
          </span>
        </div>
        <div className="setp-row">
          <span>界面缩放</span>
          <span className="setp-note">用浏览器缩放（Ctrl+滚轮，或 Ctrl+加号/减号）整体放大，面板按视口自适应</span>
        </div>
      </>
    ),

    storage: (
      <>
        <div className="setp-row">
          <span>参考仓库存储根</span>
          <span className="setp-input">
            <input
              value={cfg ? cfg.gitRepoRoot || '' : ''}
              placeholder="（未设置 —— clone 参考仓库前先设）"
              onChange={(e) => setCfg((c) => ({ ...(c || {}), gitRepoRoot: e.target.value }))}
            />
            <Button variant="secondary" disabled={!cfg || busy} onClick={() => cfg && saveSetting({ gitRepoRoot: cfg.gitRepoRoot })}>
              保存
            </Button>
          </span>
        </div>
        <div className="setp-row">
          <span>开发仓库克隆根</span>
          <span className="setp-input">
            <input
              value={cfg ? cfg.gitDevRoot || '' : ''}
              placeholder="（未设置 —— 导入布局时只登记不克隆）"
              onChange={(e) => setCfg((c) => ({ ...(c || {}), gitDevRoot: e.target.value }))}
            />
            <Button variant="secondary" disabled={!cfg || busy} onClick={() => cfg && saveSetting({ gitDevRoot: cfg.gitDevRoot })}>
              保存
            </Button>
          </span>
        </div>
      </>
    ),

    docsCleanup: (
      <>
        <div className="setp-row">
          <span>孤儿保留天数</span>
          <span className="setp-input">
            <input
              type="number"
              min={1}
              max={3650}
              value={cfg ? cfg.orphanTtlDays ?? 3 : 3}
              onChange={(e) =>
                setCfg((c) => ({ ...(c || {}), orphanTtlDays: Number(e.target.value) }))
              }
            />
            <Button
              variant="secondary"
              disabled={!cfg || busy}
              onClick={() => cfg && saveSetting({ orphanTtlDays: cfg.orphanTtlDays })}
            >
              保存
            </Button>
          </span>
        </div>
        <div className="setp-note">
          孤儿 = 没有任何 ref_bindings 归属的 ref。到期后软删（ref_bodies 保留）；有正文的到期孤儿不自动删，需人工处置。
        </div>
        <div className="setp-row">
          <span>
            {orphans
              ? `孤儿 ${orphans.total} 篇 · 到期 ${orphans.due}（空壳 ${orphans.dueEmpty} / 有正文 ${orphans.dueWithBody}）` +
                (orphans.dueSoon ? ` · 24h 内到期 ${orphans.dueSoon}` : '') +
                (orphans.untimed ? ` · 未计时 ${orphans.untimed}` : '')
              : '孤儿清单：读取中…'}
          </span>
          <span className="setp-gc-actions">
            <Button variant="secondary" onClick={() => void loadOrphans()}>刷新</Button>
            <Button variant="secondary" disabled={orphanBusy} onClick={() => void runOrphanGc(false)}>预演清理</Button>
            <Button variant="secondary" disabled={orphanBusy} onClick={() => void runOrphanGc(true)}>立即清理</Button>
          </span>
        </div>
        <div className="setp-gc-list">
          {(orphans?.orphans || []).map((o) => (
            <div key={o.refId} className={'setp-gc-item' + (o.due ? ' is-due' : '')}>
              <div className="setp-gc-main">
                <b>{o.desc || o.refId}</b>
                <span className={'setp-badge' + (o.hasBody ? ' soft' : '')}>
                  {o.hasBody ? `有正文 ${o.bodyBytes}B` : '空壳'}
                </span>
                {o.due && <span className="setp-badge is-due">已到期</span>}
              </div>
              <div className="setp-gc-meta">
                <code>{o.refId}</code>
                <span>失绑 {fmtAt(o.unboundAt)}</span>
                <span>{o.unboundAt ? `剩余 ${o.remainingDays} 天` : '未计时（维护时起算）'}</span>
                {o.origin === 'external' && o.locator && <span className="setp-gc-path">{o.locator}</span>}
              </div>
            </div>
          ))}
          {orphans && orphans.orphans.length === 0 && <div className="setp-note">（当前没有孤儿文档）</div>}
          {!orphans && <div className="setp-note">（点「刷新」读取）</div>}
        </div>
        {(orphans?.recentDeletions || []).length > 0 && (
          <>
            <div className="setp-h">最近清理</div>
            <div className="setp-gc-list">
              {(orphans?.recentDeletions || []).map((r) => (
                <div key={r.refId + '@' + r.deletedAt} className="setp-gc-log">
                  {fmtAt(r.deletedAt)} · <code>{r.refId}</code> · {r.reason} · TTL {r.ttlDays} 天
                  {r.desc ? ` · ${r.desc}` : ''}
                </div>
              ))}
            </div>
          </>
        )}
      </>
    ),

    prompts: (
      <PromptTemplatesSection />
    ),

    plugins: (
      <PluginsSection />
    ),
  };

  return (
    <div className="setp">
      <nav className="setp-nav" aria-label="设置分区">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            className={'setp-navitem' + (tab === s.id ? ' on' : '')}
            aria-current={tab === s.id}
            onClick={() => setTab(s.id)}
          >
            <Icon name={s.icon} size={14} />
            <span>{s.label}</span>
          </button>
        ))}
      </nav>
      <div className="setp-body">
        <div className="setp-h">{SECTIONS.find((s) => s.id === tab)?.label}</div>
        {bodies[tab]}
      </div>
      {dialogNode}
    </div>
  );
}

// 设置 → 插件：内置 / 外部清单 + 全局开关 + 更新来源检查 / 更新 / 卸载 + 打开插件自管理页。
// 插件自管理页由插件 client bundle 注册在左下角 sfoot，这里只做导航。
import { useApp } from '../../app-context.jsx';
import { Button } from '../../components/button/index.jsx';
import { Icon } from '../../components/icons.jsx';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useToast, useGuard } from '../../components/toast/index.jsx';
import { useDialog } from '../../components/popup/index.jsx';
import { usePlugins } from '../../modules/pretask/use-plugins.js';
import { pluginUiOf, usePluginUiVersion } from '../../plugin-host/registry.js';
import { refreshPluginUi, type HostPluginHook, type HostPluginSummary } from '../../plugin-host/loader.js';
import { bindPluginSource, checkPlugins, removePlugin, setPluginHook, updatePlugin } from './api.js';
import '../../plugin-host/style.css';

/**
 * 更新通道 → 标签文案。外部插件只按「它跟随什么更新」标：npm / git；
 * 两者都确定不了的如实标「来源不明」（具体发现来源在标签的 title 里）。
 */
const CHANNEL_LABEL: Record<string, string> = {
  npm: 'npm',
  git: 'git',
  unknown: '来源不明',
};

/** 本地版本 vs 远端版本的对齐文案（判定在后端，前端只渲染）。 */
const REMOTE_LABEL: Record<string, string> = {
  aligned: '已对齐',
  outdated: '落后于远端',
  ahead: '本地领先',
  unknown: '未检查',
};

/** git 通道没有版本可比：本机 HEAD 与远端分支 tip 不一致只说明「不一样」，方向要 pull 才知道。 */
const GIT_STATE_LABEL: Record<string, string> = {
  aligned: '已对齐',
  outdated: '与远端不一致',
  unknown: '未检查',
};

/** hook 点位类型 → 人话（设置页逐项开关的标签）。 */
const HOOK_KIND_LABEL: Record<string, string> = {
  sidebar: '左下角设置页',
  dock: '编辑页 dock',
  toolbar: '工具栏动作',
  pretask: '新建页入口',
};

const HOOK_SCOPE_LABEL: Record<string, string> = {
  topic: '主题页',
  task: '任务页',
};

/** 合并服务端声明的钩子（dock / toolbar）与前端注册的侧栏条目，按 key 去重。 */
function hooksOfPlugin(plugin: HostPluginSummary): HostPluginHook[] {
  const out: HostPluginHook[] = [...(plugin.hooks || [])];
  const seen = new Set(out.map((h) => h.key));
  for (const entry of pluginUiOf(plugin.id)?.sidebar || []) {
    const key = `sidebar:${entry.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, kind: 'sidebar', label: entry.label });
  }
  return out;
}

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

function shortUrl(url: string): string {
  return String(url || '').replace(/^https?:\/\//, '').replace(/\.git$/i, '');
}

/** 插件自带图标：<img> 直出包内 SVG；加载失败落回通用「编排」图标。 */
function PluginIcon({ url }: { url?: string }): ReactNode {
  const [broken, setBroken] = useState(false);
  if (!url || broken) return <Icon name="flow" size={14} />;
  return (
    <img
      className="plugin-set-icon"
      src={url}
      alt=""
      width={14}
      height={14}
      onError={() => setBroken(true)}
    />
  );
}

/** 外部插件的更新来源行：按通道渲染 npm 版本对齐 / git 提交对齐 / 来源不明的下一步。 */
function RemoteLine({ plugin }: { plugin: HostPluginSummary }): ReactNode {
  const channel = plugin.channel || 'unknown';
  if (channel === 'unknown') {
    return (
      <div className="plugin-set-remote is-unknown">
        来源不明，无法自动更新{plugin.originHint ? `：${plugin.originHint}` : ''}
      </div>
    );
  }
  const state = plugin.remoteState || 'unknown';
  if (channel === 'git') {
    return (
      <div className="plugin-set-remote" title={plugin.gitUrl || ''}>
        git: {shortUrl(plugin.gitUrl || '')}
        {plugin.gitBranch ? ` · ${plugin.gitBranch}` : ''}
        {` · 本机 ${plugin.localRev || '?'}`}
        {plugin.remoteRev ? ` · 远端 ${plugin.remoteRev}` : ''}
        <span className={`plugin-set-state is-${state}`}>{GIT_STATE_LABEL[state] || state}</span>
      </div>
    );
  }
  if (!plugin.npmPackage) {
    return <div className="plugin-set-remote">未登记 npm 来源（点「检查更新」查 npm）</div>;
  }
  return (
    <div className="plugin-set-remote">
      npm: {plugin.npmPackage}
      {plugin.remoteVersion ? (
        <>
          {' · '}远端 v{plugin.remoteVersion}
          <span className={`plugin-set-state is-${state}`}>{REMOTE_LABEL[state] || state}</span>
        </>
      ) : (
        ' · 远端版本未知'
      )}
    </div>
  );
}

export default function PluginsSection() {
  const app = useApp();
  const toast = useToast();
  const guard = useGuard();
  const { dialog, node: dialogNode } = useDialog();
  const { plugins, loading, error, refetch, setEnabled } = usePlugins();
  usePluginUiVersion();

  const [checking, setChecking] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [hookBusy, setHookBusy] = useState('');
  const autoChecked = useRef(false);
  const hasExternal = plugins.some((p) => p.external);

  const runCheck = useCallback(async (force: boolean) => {
    setChecking(true);
    try {
      const rows = await checkPlugins(force);
      await refetch();
      const failed = rows.filter((r) => r.error).length;
      const unknown = rows.filter((r) => r.channel === 'unknown').length;
      toast(
        failed
          ? `已检查 ${rows.length} 个外部插件，${failed} 个没查到来源`
          : unknown
            ? `已检查 ${rows.length} 个外部插件，其中 ${unknown} 个来源不明、无法自动更新`
            : `已检查 ${rows.length} 个外部插件的 npm / git 来源`,
      );
    } catch (e) {
      toast(`检查失败：${msgOf(e)}`);
    } finally {
      setChecking(false);
    }
  }, [refetch, toast]);

  // 首次进来且有外部插件：自动查一次来源（吃后端 5 分钟缓存），否则远端状态永远停在「未检查」。
  useEffect(() => {
    if (loading || autoChecked.current || !hasExternal) return;
    autoChecked.current = true;
    void runCheck(false);
  }, [loading, hasExternal, runCheck]);

  const openManage = (pluginId: string) => {
    const first = pluginUiOf(pluginId)?.sidebar?.[0];
    if (!first) {
      toast('这个插件还没有注册管理页');
      return;
    }
    app.onNavigate?.(`#/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(first.page)}`);
  };

  // 逐个 hook UI 点位开关：只影响该点位显示；写后端记录后刷新清单与已加载的插件 UI。
  const toggleHook = async (plugin: HostPluginSummary, hook: HostPluginHook) => {
    if (hookBusy) return;
    const hidden = (plugin.hiddenHooks || []).includes(hook.key);
    setHookBusy(hook.key);
    try {
      await setPluginHook(plugin.id, hook.key, hidden);
      await refetch();
      try {
        await refreshPluginUi();
      } catch {
        /* 点位开关已保存；UI 刷新失败下次进入页面会重新同步 */
      }
    } catch (e) {
      toast(`hook 开关失败：${msgOf(e)}`);
    } finally {
      setHookBusy('');
    }
  };

  const onUpdate = (plugin: HostPluginSummary) =>
    guard(async () => {
      const isGit = plugin.channel === 'git';
      const ok = await dialog({
        title: `更新「${plugin.name}」`,
        message: isGit
          ? `从 git 远端 ${plugin.gitUrl || ''} 拉取 ${plugin.gitBranch || '当前分支'} 的最新提交（本机 ${plugin.localRev || '?'} → 远端 ${plugin.remoteRev || '?'}）并重新构建？目录里有未提交的改动时会拒绝。更新后要重启 nx-kv serve 才生效。`
          : `从 npm 拉取 ${plugin.npmPackage} 的最新版（本机 v${plugin.version || '?'} → 远端 v${plugin.remoteVersion || '?'}）重装？更新后要重启 nx-kv serve 才生效。`,
        okText: '更新',
      });
      if (!ok) return;
      setBusyId(plugin.id);
      try {
        const r = await updatePlugin(plugin.id);
        await refetch();
        toast(
          r?.channel === 'git'
            ? `已更新到 ${r?.to || '?'}（git），重启 nx-kv serve 后生效`
            : `已更新到 v${r?.to || '?'}，重启 nx-kv serve 后生效`,
        );
      } catch (e) {
        toast(`更新失败：${msgOf(e)}`);
      } finally {
        setBusyId('');
      }
    });

  const onRemove = (plugin: HostPluginSummary) =>
    guard(async () => {
      const ok = await dialog({
        title: `卸载「${plugin.name}」`,
        message: `注销外部插件 ${plugin.npmPackage || plugin.id} 的登记，并删除 nx-kv 插件安装根内的目录（根外目录只注销）。内置插件不受影响。`,
        okText: '卸载',
        danger: true,
      });
      if (!ok) return;
      setBusyId(plugin.id);
      try {
        await removePlugin(plugin.id);
        await refetch();
        try {
          await refreshPluginUi();
        } catch {
          /* 宿主 UI 刷新失败不影响已完成的卸载 */
        }
        toast('已卸载，刷新页面后完全生效');
      } catch (e) {
        toast(`卸载失败：${msgOf(e)}`);
      } finally {
        setBusyId('');
      }
    });

  // 来源不明 → 绑到插件自己声明的 git 仓库（#372）：克隆到安装根并登记，原目录只注销。
  const onBind = (plugin: HostPluginSummary) =>
    guard(async () => {
      const ok = await dialog({
        title: `绑定「${plugin.name}」的更新来源`,
        message: `把 ${plugin.id} 的更新来源绑定到 git 仓库 ${plugin.bindUrl || ''}：从该仓库克隆到插件安装根并登记来源，之后跟随 git 仓库更新。当前登记的目录只注销登记、文件保留；克隆与构建用的是仓库里的代码，本地目录未推送的改动不会跟过去。绑定后要重启 nx-kv serve 才生效。`,
        okText: '绑定',
      });
      if (!ok) return;
      setBusyId(plugin.id);
      try {
        const r = await bindPluginSource(plugin.id);
        await refetch();
        try {
          await refreshPluginUi();
        } catch {
          /* 宿主 UI 刷新失败不影响已完成的绑定 */
        }
        toast(`已绑定到 git 仓库 ${r?.url || plugin.bindUrl || ''}，重启 nx-kv serve 后生效`);
      } catch (e) {
        toast(`绑定失败：${msgOf(e)}`);
      } finally {
        setBusyId('');
      }
    });

  return (
    <>
      <div className="setp-head">
        <div className="setp-h">插件</div>
        {hasExternal ? (
          <Button
            variant="secondary"
            small
            disabled={checking}
            onClick={() => void guard(() => runCheck(true))}
          >
            {checking ? '检查中…' : '检查更新'}
          </Button>
        ) : null}
      </div>
      {loading ? <div className="muted" style={{ padding: 8 }}>读取插件清单…</div> : null}
      {error ? <div className="muted" style={{ padding: 8 }}>读取失败：{error}</div> : null}
      <div className="plugin-set-list">
        {plugins.map((plugin) => {
          const hasManage = !!pluginUiOf(plugin.id)?.sidebar?.length;
          const channel = plugin.channel || 'unknown';
          const hooks = plugin.enabled ? hooksOfPlugin(plugin) : [];
          const hiddenSet = new Set(plugin.hiddenHooks || []);
          return (
            <div className="plugin-set-row" key={plugin.id}>
              <div className="plugin-set-main">
                <div className="plugin-set-name">
                  {/* 图标由**插件包自带**（/plugins/<id>/assets/icon.svg 原样分发）；
                      没提供或加载失败时落回通用图标（不让卡片左侧变空） */}
                  <PluginIcon url={plugin.icon} />
                  <span>{plugin.name}</span>
                  <span className="plugin-set-id">{plugin.id}</span>
                  <span className="plugin-set-ver">v{plugin.version || '?'}</span>
                  <span
                    className={'plugin-set-tag' + (plugin.external ? ' is-ext' : '')}
                    title={plugin.source || ''}
                  >
                    {plugin.external ? `外部 · ${CHANNEL_LABEL[channel] || channel}` : '内置'}
                  </span>
                </div>
                <div className="plugin-set-desc">
                  {plugin.description || '（无描述）'}
                  <span className="plugin-set-meta"> · {plugin.entryCount} 个入口</span>
                  {plugin.error ? <span className="plugin-set-err"> · {plugin.error}</span> : null}
                </div>
                {plugin.external ? <RemoteLine plugin={plugin} /> : null}
                {hooks.length ? (
                  <div className="plugin-hooks">
                    <span className="plugin-hooks-title">Hook UI</span>
                    {hooks.map((hook) => {
                      const hidden = hiddenSet.has(hook.key);
                      const scopeText = (hook.scopes || [])
                        .map((s) => HOOK_SCOPE_LABEL[s] || s)
                        .join(' / ');
                      return (
                        <span
                          className={'plugin-hook' + (hidden ? ' is-off' : '')}
                          key={hook.key}
                          title={hook.key}
                        >
                          <span className="plugin-hook-kind">{HOOK_KIND_LABEL[hook.kind] || hook.kind}</span>
                          <span className="plugin-hook-label">{hook.label}</span>
                          {scopeText ? <span className="plugin-hook-scope">{scopeText}</span> : null}
                          <button
                            type="button"
                            className={'toggle plugin-hook-toggle' + (hidden ? '' : ' on')}
                            disabled={!!hookBusy}
                            title={hidden ? '点击显示该点位' : '点击隐藏该点位（不影响插件全局开关）'}
                            onClick={() => void toggleHook(plugin, hook)}
                          >
                            <span className="dot" />
                            {hookBusy === hook.key ? '保存…' : hidden ? '隐藏' : '显示'}
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </div>
              <div className="plugin-set-acts">
                <Button
                  variant="secondary"
                  small
                  disabled={!hasManage}
                  onClick={() => openManage(plugin.id)}
                >
                  打开管理页
                </Button>
                {plugin.canUpdate ? (
                  <Button
                    variant="secondary"
                    small
                    disabled={!!busyId}
                    onClick={() => void onUpdate(plugin)}
                  >
                    {busyId === plugin.id ? '更新中…' : '更新'}
                  </Button>
                ) : null}
                {plugin.canBind ? (
                  <Button
                    variant="secondary"
                    small
                    disabled={!!busyId}
                    title={`绑定到 ${plugin.bindUrl || ''}`}
                    onClick={() => void onBind(plugin)}
                  >
                    {busyId === plugin.id ? '绑定中…' : '绑定 git 来源'}
                  </Button>
                ) : null}
                {plugin.canRemove ? (
                  <Button
                    variant="secondary"
                    danger
                    small
                    disabled={!!busyId}
                    onClick={() => void onRemove(plugin)}
                  >
                    {busyId === plugin.id ? '卸载中…' : '卸载'}
                  </Button>
                ) : null}
                <button
                  type="button"
                  className={'toggle' + (plugin.enabled ? ' on' : '')}
                  onClick={() => void setEnabled(plugin.id, !plugin.enabled)}
                >
                  <span className="dot" />
                  {plugin.enabled ? '开' : '关'}
                </button>
              </div>
            </div>
          );
        })}
        {!loading && !plugins.length && !error ? (
          <div className="muted" style={{ padding: 8 }}>没有加载到任何插件包。</div>
        ) : null}
      </div>
      {dialogNode}
    </>
  );
}

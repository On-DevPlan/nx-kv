// 设置 → 插件：内置 / 外部清单 + 全局开关 + npm 来源检查 / 更新 / 卸载 + 打开插件自管理页。
// 插件自管理页由插件 client bundle 注册在左下角 sfoot，这里只做导航。
import { useApp } from '../../app-context.jsx';
import { Button } from '../../components/button/index.jsx';
import { Icon } from '../../components/icons.jsx';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useToast, useGuard } from '../../components/toast/index.jsx';
import { useDialog } from '../../components/popup/index.jsx';
import { usePlugins } from '../../modules/pretask/use-plugins.js';
import { pluginUiOf, usePluginUiVersion } from '../../plugin-host/registry.js';
import { refreshPluginUi, type HostPluginSummary } from '../../plugin-host/loader.js';
import { checkPlugins, removePlugin, updatePlugin } from './api.js';
import '../../plugin-host/style.css';

/** 来源前缀 → 标签文案（外部插件标「外部 · <来源>」，内置标「内置」）。 */
const SOURCE_LABEL: Record<string, string> = {
  dir: '目录',
  npm: 'npm',
  git: 'git',
  env: '环境变量',
  home: '安装根',
};

/** 本地版本 vs 远端版本的对齐文案（判定在后端，前端只渲染）。 */
const REMOTE_LABEL: Record<string, string> = {
  aligned: '已对齐',
  outdated: '落后于远端',
  ahead: '本地领先',
  unknown: '未检查',
};

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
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

/** 外部插件的 npm 来源行：包名 + 远端版本 + 是否对齐。 */
function RemoteLine({ plugin }: { plugin: HostPluginSummary }): ReactNode {
  if (!plugin.npmPackage) {
    return <div className="plugin-set-remote">未登记 npm 来源（点「检查更新」查 npm）</div>;
  }
  const state = plugin.remoteState || 'unknown';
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
  const autoChecked = useRef(false);
  const hasExternal = plugins.some((p) => p.external);

  const runCheck = useCallback(async (force: boolean) => {
    setChecking(true);
    try {
      const rows = await checkPlugins(force);
      await refetch();
      const failed = rows.filter((r) => r.error).length;
      toast(
        failed
          ? `已检查 ${rows.length} 个外部插件，${failed} 个没查到 npm 来源`
          : `已检查并登记 ${rows.length} 个外部插件的 npm 来源`,
      );
    } catch (e) {
      toast(`检查失败：${msgOf(e)}`);
    } finally {
      setChecking(false);
    }
  }, [refetch, toast]);

  // 首次进来且有外部插件：自动查一次 npm（吃后端 5 分钟缓存），否则远端版本永远停在「未检查」。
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

  const onUpdate = (plugin: HostPluginSummary) =>
    guard(async () => {
      const ok = await dialog({
        title: `更新「${plugin.name}」`,
        message: `从 npm 拉取 ${plugin.npmPackage} 的最新版（本机 v${plugin.version || '?'} → 远端 v${plugin.remoteVersion || '?'}）重装？更新后要重启 nx-kv serve 才生效。`,
        okText: '更新',
      });
      if (!ok) return;
      setBusyId(plugin.id);
      try {
        const r = await updatePlugin(plugin.id);
        await refetch();
        toast(`已更新到 v${r?.to || '?'}，重启 nx-kv serve 后生效`);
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

  return (
    <>
      <div className="setp-note">
        插件开关是全局的；每个主题具体显示哪些入口、点「＋ 新建页」默认触发哪一项，在新建任务下拉的「配置新建页行为…」里编辑。
      </div>
      {hasExternal ? (
        <div className="plugin-set-bar">
          <span className="muted">外部插件的 npm 来源与远端版本由本机 npm 查询后登记。</span>
          <Button
            variant="secondary"
            small
            disabled={checking}
            onClick={() => void guard(() => runCheck(true))}
          >
            {checking ? '检查中…' : '检查更新'}
          </Button>
        </div>
      ) : null}
      {loading ? <div className="muted" style={{ padding: 8 }}>读取插件清单…</div> : null}
      {error ? <div className="muted" style={{ padding: 8 }}>读取失败：{error}</div> : null}
      <div className="plugin-set-list">
        {plugins.map((plugin) => {
          const hasManage = !!pluginUiOf(plugin.id)?.sidebar?.length;
          const kind = plugin.sourceKind || '';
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
                    {plugin.external ? `外部 · ${SOURCE_LABEL[kind] || kind || '未知来源'}` : '内置'}
                  </span>
                </div>
                <div className="plugin-set-desc">
                  {plugin.description || '（无描述）'}
                  <span className="plugin-set-meta"> · {plugin.entryCount} 个入口</span>
                  {plugin.error ? <span className="plugin-set-err"> · {plugin.error}</span> : null}
                </div>
                {plugin.external ? <RemoteLine plugin={plugin} /> : null}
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

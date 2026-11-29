// 通用插件页面宿主：#/plugin/<pluginId>/<pageId>[/<sessionId>]
// 页面组件由插件 client bundle 注册；宿主只注入 PluginClientApi。
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../app-context.jsx';
import { useToast } from '../components/toast/index.jsx';
import { Icon } from '../components/icons.jsx';
import { popRoute } from '../components/layout/route-history.js';
import { buildPluginClientApi } from './client-api.js';
import { PluginComponent } from './plugin-component.jsx';
import { pluginUiOf, usePluginUiVersion } from './registry.js';
import { dropPluginPageSession, getPluginPageSession } from './session.js';
import './style.css';

export interface PluginPageConfig {
  pluginId?: string;
  pageId?: string;
  sessionId?: string;
  props?: Record<string, unknown>;
}

export default function PluginPageHost({ config }: { config?: PluginPageConfig }) {
  const app = useApp();
  const toast = useToast();
  const pluginId = String(config?.pluginId || '');
  const pageId = String(config?.pageId || '');
  const session = config?.sessionId ? getPluginPageSession(config.sessionId) : undefined;
  const ctx = session?.ctx || {};
  const entry = session?.entry;
  // 订阅注册表：插件 client bundle 可能晚于首帧注册，注册后要重算全屏能力。
  usePluginUiVersion();
  // 全屏是宿主提供的通用能力：插件在 pages[pageId].fullscreen 声明后出现浮钮。
  const fsCapable = !!pluginUiOf(pluginId)?.pages?.[pageId]?.fullscreen;
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!fsCapable || !fullscreen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fsCapable, fullscreen]);

  const apiValue = useMemo(
    () =>
      buildPluginClientApi({
        pluginId,
        ctx,
        entry,
        app,
        toast,
        closePage: () => {
          dropPluginPageSession(config?.sessionId);
          const prev = popRoute();
          app.onNavigate?.(prev || '#/');
        },
        onDraftCreated: () => dropPluginPageSession(config?.sessionId),
      }),
    [pluginId, config?.sessionId, session, ctx, entry, app, toast],
  );

  if (!pluginId || !pageId) {
    return <div className="muted" style={{ padding: 20 }}>插件页面地址不完整。</div>;
  }
  return (
    <div className={`plugin-page-host${fsCapable ? ' is-fs-capable' : ''}${fullscreen ? ' is-fullscreen' : ''}`}>
      {fsCapable ? (
        <button
          type="button"
          className={`plugin-fs-toggle${fullscreen ? ' is-on' : ''}`}
          title={fullscreen ? '退出全屏（Esc）' : '全屏（覆盖整个工作区）'}
          aria-pressed={fullscreen}
          onClick={() => setFullscreen((v) => !v)}
        >
          <Icon name={fullscreen ? 'collapse' : 'expand'} size={13} title={undefined} />
          <span>{fullscreen ? '退出全屏' : '全屏'}</span>
        </button>
      ) : null}
      <PluginComponent
        pluginId={pluginId}
        componentId={pageId}
        props={{ api: apiValue, ...(config?.props || {}) }}
      />
    </div>
  );
}

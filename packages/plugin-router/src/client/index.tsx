// router 插件 client 入口：任务 dock 路由面板 + 左下角设置页。
import type { PluginUiDefinition } from '@nx-kv/plugin-sdk/client';
import RouterDockPanel from './DockPanel.js';
import RouterSettingsPage from './SettingsPage.js';
import './style.css';

const definition: PluginUiDefinition = {
  api: '^1',
  icon: 'send',
  components: { 'router-dock': RouterDockPanel, settings: RouterSettingsPage },
  pages: {
    settings: { title: '时间目标路由设置' },
  },
  sidebar: [
    { id: 'router-settings', label: '时间目标路由', order: 40, page: 'settings' },
  ],
};

if (window.NxkvPluginHost) {
  window.NxkvPluginHost.registerPlugin('router', definition);
} else {
  console.warn('[router] NxkvPluginHost 未注入，插件 UI 未注册');
}

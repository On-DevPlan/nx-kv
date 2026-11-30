// feedback 插件 client 入口：只注册 dock 面板，不占页面 / 侧栏。
import type { PluginUiDefinition } from '@nx-kv/plugin-sdk/client';
import FeedbackPanel from './FeedbackPanel.js';
import './style.css';

const definition: PluginUiDefinition = {
  api: '^1',
  icon: 'edit',
  components: {
    feedback: FeedbackPanel,
  },
};

if (window.NxkvPluginHost) {
  window.NxkvPluginHost.registerPlugin('feedback', definition);
} else {
  console.warn('[feedback] NxkvPluginHost 未注入，插件 UI 未注册');
}

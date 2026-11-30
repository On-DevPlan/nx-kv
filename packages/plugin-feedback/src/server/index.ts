// feedback：把「对一条任务提修改意见」做成插件（2026-11-30 从宿主 dock 拆出）。
//
// 与 ack 的分工（解耦后的口径）：
//   · ack   = **总结**：agent 干完回一句话（`localtask done --summary`），是任务数据，
//             留在宿主提示词段（promptplug「完成之后必须调用 done」）与内置「总结」tab；
//   · feedback = **反馈**：人要改东西时开的入口，是动作，不产出任何提示词。
// 两者没有必然关系：没有反馈，总结照旧；没有总结，反馈照样能提。
//
// 所以本插件声明的是**纯面板条目**：`template` 留空 = 不注册提示词段、不参与领取交付，
// 只占 `task.dock` 槽位的一个 tab。宿主对这类条目跳过段注册（见 modules/plugin/gettask.ts）。
//
// 存储：插件自己的边表 `plugin_feedback_edge`（见 model/store.ts）。
// 这张表是**任务树唯一的数据来源**——宿主不建表、不查树、不渲染树；
// 关掉本插件，主程序照常跑，只是没有反馈入口和任务树。
import { definePlugin } from '@nx-kv/plugin-sdk';
import { FEEDBACK_SCHEMA_VERSION, migrate } from './model/store.js';

export default definePlugin({
  id: 'feedback',
  version: '0.1.0',
  api: '^1',
  name: '反馈',
  description: '任务页底部的反馈入口：提交后新开一条任务携带意见，原任务按状态保留或取代。',
  icon: 'edit',
  order: 40,
  defaultEnabled: true,
  // 插件自己的表结构版本（宿主记在 plugin_storage_migrations）；建表在插件激活时执行。
  storageVersion: FEEDBACK_SCHEMA_VERSION,
  migrateStorage(db, fromVersion) {
    return migrate(db, fromVersion);
  },
  gettask() {
    return [
      {
        id: 'feedback',
        label: '反馈',
        description: '对这条任务提修改意见（新开一条任务，原任务不动）',
        // tag 只用于声明面标识：本条目没有模板，永远不会渲染成 `nxkv.plugin.feedback.dock` 区块，
        // 也刻意避开信封标签 `nxkv.plugin.feedback`（那是反馈正文引用块，命名空间不同）。
        tag: 'dock',
        order: 10,
        // 纯面板条目：不给 agent 加话，只给自己加一个 tab。
        ui: { panel: 'feedback', title: '反馈' },
      },
    ];
  },
});

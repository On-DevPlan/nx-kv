// feedback 插件入口：纯面板条目（template 留空 = 不注册提示词段、不参与领取交付）。
// 与 ack 无关：ack 是宿主内置的完成总结，本插件只负责「提意见 → 新开任务」。

import { definePlugin } from '@nx-kv/plugin-sdk';
import { FEEDBACK_SCHEMA_VERSION, feedbackEdges, isTaskRef, migrate, refKey } from './tree/index.js';

/** v24 迁移留下的语义快照形状（宿主只搬结构，kind/轮次由本插件认领）。 */
interface LegacyEdge {
  child: { topicKey: string; seq: number };
  parent: { topicKey: string; seq: number };
  kind: 'reopen' | 'comment';
  createdAt: number;
}

export default definePlugin({
  id: 'feedback',
  version: '0.1.0',
  api: '^1',
  name: '反馈',
  description: '任务页底部的反馈入口：提交后新开一条任务携带意见，原任务按状态保留或取代。',
  icon: 'edit',
  order: 40,
  defaultEnabled: true,
  storageVersion: FEEDBACK_SCHEMA_VERSION,
  migrateStorage(db, fromVersion) {
    return migrate(db, fromVersion);
  },
  /**
   * v24 把 task_links 拆成「宿主结构 + 插件语义」，旧边的 kind 以快照形式交接进来。
   * 轮次在这里推：父边轮次 + 1，取不到父边时按 1（快照已按 createdAt 升序）。
   * 宿主在成功返回后 deleteLegacy，所以本方法要么全部落库，要么抛错重试。
   */
  async migrateLegacy(ctx, kind, payload) {
    if (kind !== 'task_links') return;
    const edges = (payload as { edges?: LegacyEdge[] } | null)?.edges;
    if (!Array.isArray(edges) || edges.length === 0) return;

    const store = feedbackEdges(ctx.storage);
    const rounds = new Map<string, number>();
    let restored = 0;
    for (const edge of edges) {
      if (!isTaskRef(edge?.parent) || !isTaskRef(edge?.child)) continue;
      if (edge.kind !== 'reopen' && edge.kind !== 'comment') continue;
      // 父边轮次 + 1；父从未作为 child 出现时它就是第 1 轮（快照按 createdAt 升序，父必先处理）。
      const round = (rounds.get(refKey(edge.parent)) ?? 1) + 1;
      store.restore({
        kind: edge.kind,
        parent: edge.parent,
        child: edge.child,
        round,
        createdAt: Number(edge.createdAt) || 0,
      });
      rounds.set(refKey(edge.child), round);
      restored += 1;
    }
    ctx.log('info', `legacy task_links：${restored}/${edges.length} 条边已转入注解表`);
  },
  gettask() {
    return [
      {
        id: 'feedback',
        label: '反馈',
        description: '对这条任务提修改意见（新开一条任务，原任务不动）',
        tag: 'dock',
        order: 10,
        // 纯面板条目：不给 agent 加话，只给自己加一个 tab。
        ui: { panel: 'feedback', title: '反馈' },
      },
    ];
  },
});

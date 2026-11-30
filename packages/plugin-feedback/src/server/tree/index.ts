// 任务树板块：地址原语 + 边表。树的一切查询都在这里，派生板块只管写。

export type { DerivationKind, EdgeRow, TaskRef } from './refs.js';
export { isTaskRef, refKey } from './refs.js';
export {
  FEEDBACK_SCHEMA_VERSION,
  feedbackEdges,
  migrate,
  type EdgeStore,
  type FeedbackEdges,
} from './store.js';

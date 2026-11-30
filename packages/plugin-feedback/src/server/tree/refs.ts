// 地址原语：任务在插件侧的唯一标识是 (topicKey, seq)，不是宿主自增主键。

/** 任务地址：队列 key + 队列内编号（= 用户看到的 #N）。 */
export interface TaskRef {
  topicKey: string;
  seq: number;
}

/** 派生类型（边表唯一的分类维度）。 */
export type DerivationKind = 'reopen' | 'comment' | 'fork';

/** 边表一行。 */
export interface EdgeRow {
  id?: number;
  kind: DerivationKind;
  parent: TaskRef;
  /** 意图阶段为 null，任务创建成功后回填。 */
  child: TaskRef | null;
  round: number;
  state: 'pending' | 'done' | 'failed';
  createdAt: number;
}

/** 边界上唯一的地址校验。 */
export function isTaskRef(v: unknown): v is TaskRef {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return typeof r.topicKey === 'string' && r.topicKey !== '' && Number.isFinite(Number(r.seq)) && Number(r.seq) > 0;
}

/** 稳定字符串地址（日志 / 断言用）。 */
export function refKey(ref: TaskRef): string {
  return `${ref.topicKey}:${ref.seq}`;
}

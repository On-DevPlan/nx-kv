// 反馈插件的**地址原语**：任务用 (topicKey, seq) 定位，不用宿主自增主键。
//
// 为什么不用 tasks.id：那是 host 的内部标识，插件既看不到也不该依赖；
// 队列内 seq 才是用户认得的地址（`#12 @ 仓库队列`），跨队列靠 key 前缀区分。
// 这是「与任务数据完全解耦」的第一层：插件只知道「有个任务叫 (key, seq)」，
// 不知道它在宿主里是哪一行、什么状态、正文有多长。

/** 一条任务的插件侧地址（队列内编号 + 队列 key）。 */
export interface TaskRef {
  /** 队列 key（repo topic / group topic 的 key，宿主对外稳定标识）。 */
  topicKey: string;
  /** 队列内编号（= 用户看到的 #N）。 */
  seq: number;
}

/** 派生类型 —— 边表唯一的分类维度，全部是「新任务由旧任务派生」。 */
export type DerivationKind =
  /** 验收反馈：上一轮没通过，另起一条接着做，旧任务被取代 */
  | 'reopen'
  /** 划选评论：并行旁支，旧任务照旧活着 */
  | 'comment'
  /** 分支：复制正文另起一条独立线，源任务不动 */
  | 'fork';

/** 派生边的一行（插件自己的表，宿主不读）。 */
export interface EdgeRow {
  /** 插件表内自增主键（意图句柄；child 未定时用它回填）。 */
  id?: number;
  kind: DerivationKind;
  parent: TaskRef;
  /** 新任务地址；意图阶段为 null，任务创建成功后回填。 */
  child: TaskRef | null;
  /** 轮次（reopen/comment 有意义；fork 继承父轮次）。 */
  round: number;
  /** 生命周期状态机：pending → done | failed。 */
  state: 'pending' | 'done' | 'failed';
  createdAt: number;
}

/** 校验一个 TaskRef 是否可用（插件边界上唯一需要的校验）。 */
export function isTaskRef(v: unknown): v is TaskRef {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return typeof r.topicKey === 'string' && r.topicKey !== '' && Number.isFinite(Number(r.seq)) && Number(r.seq) > 0;
}

/** 稳定字符串地址（日志 / 断言用）。 */
export function refKey(ref: TaskRef): string {
  return `${ref.topicKey}:${ref.seq}`;
}

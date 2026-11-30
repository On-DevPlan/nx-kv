// 派生要的外部能力：宿主任务网关 + 插件边表（方向固定：插件 → 宿主通用原语）。

import type { TaskRef } from '../tree/refs.js';
import type { EdgeStore } from '../tree/store.js';

/** 父任务的只读快照（插件不持任务对象）。 */
export interface TaskSnapshot {
  ref: TaskRef;
  title: string;
  body: string;
  status: string;
  round: number;
}

/** 宿主提供的通用任务原语，与反馈无关。 */
export interface TaskGateway {
  create(input: { text: string; topicKey: string; cwd?: string }): Promise<TaskRef>;
  supersede?(input: { origin: TaskRef; by: TaskRef }): Promise<void>;
  read(ref: TaskRef): Promise<TaskSnapshot | null>;
}

/** 构造派生时注入的两个端口。 */
export interface DerivationDeps {
  readonly tasks: TaskGateway;
  readonly edges: EdgeStore;
}

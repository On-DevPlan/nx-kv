// M3 块规格注册表（镜像 BlockNote 的 blocks/<Type>/block.ts 架构，见
// docs/decisions/2026-12-05-md-pm-list-m2.md 与 .claude/repo/blocknote）。
// 每个 type 一个 spec：match（markdown 块形态判定）/ parse（块→顶层 PM 节点，
// 字节原料进 attrs）/ serialize（节点→markdown 逐字拼回）。adapter 按 match
// 派发；不命中的语法（footnote/linkref/未知/畸形变体）落 rawBlock 兜底。
import type { Node as PMNode, Schema } from 'prosemirror-model';

export interface MdBlockSpec {
  /** BlockNote 同名 type（camelCase）。 */
  readonly type: string;
  /** 该 markdown 块是否归本规格（只认形态完整的块；畸形变体留给 rawBlock 保字节）。 */
  match(block: string): boolean;
  /** markdown 块 → 顶层 PM 节点（id 挂顶层节点）。 */
  parse(block: string, schema: Schema, id: string | null): PMNode;
  /** 顶层 PM 节点 → markdown（attrs 原文逐字拼回，round-trip 零漂移）。 */
  serialize(node: PMNode, schema: Schema): string;
}

import { dividerSpec } from './divider/block.js';
import { codeSpec } from './code/block.js';
import { imageSpec } from './image/block.js';
import { mathSpec } from './math/block.js';

/** M3 镜像 BlockNote 的四个原子 type；列表/引用走 M2 的 list.ts（同为真节点）。 */
export const BLOCK_SPECS: readonly MdBlockSpec[] = [dividerSpec, codeSpec, imageSpec, mathSpec];

export function findBlockSpec(block: string): MdBlockSpec | null {
  return BLOCK_SPECS.find((spec) => spec.match(block)) ?? null;
}

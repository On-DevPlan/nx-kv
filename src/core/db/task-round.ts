// 轮次（round）换算：**唯一实现**。
//
// 起因（2026-12-01 职责审计 V2）：同一组换算在 8 个地方各写了一遍，且有两种写法——
//   · `round = reopenCount + 1`（存储投影、搬队列、导入）出现 6 次；
//   · `round = reopenCount + 1 + 1`（派生新一轮）出现 2 次，读者必须自己把第一个
//     `+1` 还原成「父 round」才看得懂，第二个 `+1` 才是「下一轮」。
// 两套写法并存时，「搬队列 round 不变」这条语义只活在注释里，改错一处不会报错。
//
// 口径（schema 语义见 v1.sql tasks.round）：
//   · 库里存 round（第几轮，根任务 = 1）；
//   · 对外 JSON 形态存 reopenCount = round - 1（兼容旧 store 字段名）；
//   · 派生下一轮 = 父 round + 1；搬队列 / 分支 / 评论**不改** round。
//
// 纯函数、零依赖：服务端与前端共用。

/** 由对外形态的 reopenCount 求 round（根任务 = 1）。脏值按 1。 */
export function roundOfReopenCount(reopenCount: unknown): number {
  return Math.max(1, (Number(reopenCount) || 0) + 1);
}

/** 由 round 求对外形态的 reopenCount。脏值按 0。 */
export function reopenCountOfRound(round: unknown): number {
  return Math.max(0, (Number(round) || 1) - 1);
}

/** 派生出「下一轮」的 round（父 round + 1）。只给真正的下一轮用。 */
export function nextRound(parentRound: unknown): number {
  return Math.max(1, Number(parentRound) || 1) + 1;
}

/** 派生但**轮次不变**（搬队列 / 分支 / 并行评论）。 */
export function sameRound(parentRound: unknown): number {
  return Math.max(1, Number(parentRound) || 1);
}

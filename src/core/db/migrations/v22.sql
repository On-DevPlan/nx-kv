-- v22：回填 repos 行缺失的本机主键（ext.ext_legacy_id）。
--
-- 本版没有 DDL：只做数据修复，全部逻辑在 v22-data.ts 的 backfillRepoIds()
-- （同一事务里执行）。历史空格来自 localtask 侧的自动登记（队列目录没有对应
-- 登记时直接 INSERT 一行 ext='{}'），写入方已在同一次提交里修好。
--
-- 为什么不写在 SQL 里：要读改写 ext JSON、还要按 type 分前缀与兜底字段，
-- JSON 函数拼出来只有机器能读；而这一步只在升级时跑一次，性能不是考量。
-- @decision docs/decisions/versions/2026-11-30-v22.md
SELECT 1;

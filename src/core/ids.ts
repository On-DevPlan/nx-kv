// 本机行主键（r_xxx / b_xxx）的生成：一个前缀 + 时间戳 36 进制 + 5 位随机尾巴。
//
// 放在 core 而不是 modules/repos/service/identity：**写入方不止 repos 一处**——
// 队列在没有对应登记的目录上会自动补一行仓库（localtask 侧直接写 repos 表），
// 那一行同样需要主键。两侧各写一份生成规则的话，前缀/长度迟早漂移，而 id 是
// 「这条登记本来是谁」的取证依据（改 key 时靠它认出旧行）。
//
// 只做字符串拼接，不碰存储、不读时钟以外的东西：可以在任何层被引用。
/** 生成一个本机行主键：`<prefix>_<时间戳36进制><5位随机>`（例：r_mwhxcddl2xw0k）。 */
export function newId(prefix: string): string {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

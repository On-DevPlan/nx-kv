// 空行被带成 <br /> 行的清洗口径（#331）。
// 聊天窗口 / 网页复制出来的纯文本常把空行带成 `<br />` 行（源页面把空行渲染成 <br>，
// 剪贴板的 text/plain 原样带着）。编辑器里 remark 会把这种行解析成 html 原子节点，
// 序列化时原样吐回——空行从此永久是 <br />，交付给 agent 的提示词也随之带上。
// 纯函数、无依赖：编辑器读入（defaultValue / 外部同步）与粘贴转换共用一份口径。

// 行尾用前瞻而非吃掉 \r：CRLF 正文清洗后空行仍是 \r\n（吃掉会把空行折成 \n）
const BR_SRC = '^[ \\t]*(?:<br[ \\t]*/?[ \\t]*>)+[ \\t]*(?=\\r?\\n|$)';
const BR_TEST = new RegExp(BR_SRC, 'im');
const BR_ALL = new RegExp(BR_SRC, 'gim');

/** 文本里是否存在「只由 <br> 变体组成的行」。 */
export function hasBrLine(md: string): boolean {
  return BR_TEST.test(String(md ?? ''));
}

/** 「只由 <br> 变体组成的行」→ 真空行（幂等；普通行与行内 <br> 原样保留）。 */
export function collapseBrLines(md: string): string {
  return String(md ?? '').replace(BR_ALL, '');
}

// MD 分段（正文 ↔ 块数组）——**同构纯函数**，服务端与前端同一份。
//
// 为什么搬到 shared：块 ID / 锚模型要求「分段与 hash 前后端同源」——两边各写一份
// 必然漂（同一段正文切出不同的块 → hash 不同 → ID 全断）。前端旧实现
// （src/web/frontend/modules/md/md-blocks.ts）改为 re-export 本文件（兼容层），
// 附件片段插入（依赖前端 Attachment 类型）留在前端。
//
// 判定逐字搬迁，**不改任何规则**（前端 tests/unit/md-blocks.test.mjs 是回归网）。

/** 空块占位（ZWSP）：join/split 可往返，渲染与编辑按空串处理 */
export const EMPTY_BLOCK = '​';

/**
 * 剥掉正文里的**幻影空块**（ZWSP 独占行），收敛剥落后留下的连续空行。
 *
 * 落库边界自愈用（#92「每次打开多一段空白」）：块编辑器把「空块」编码成 ZWSP 行
 * 落盘——编辑会话里它是回车后的工作状态；落库正文里它只会渲染成一块莫名空白。
 *
 * 纯空白块（ZWSP+空格，#21 保空格）**不是**幻影——用户敲的空格是内容，保留。
 */
export function stripPhantomEmptyLines(src: unknown): string {
  const text = String(src ?? '');
  if (!text.includes(EMPTY_BLOCK)) return text;
  const lines = text.split('\n').filter((l) => l !== EMPTY_BLOCK);
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+/, '');
}

export function isEmptyBlock(b: unknown): boolean {
  const s = String(b ?? '').replace(/​/g, '').trim();
  return !s;
}

/**
 * 块的**编辑态原文**：只剥 ZWSP（空块标记），**不动空白**。
 *
 * 不能把「纯空白块」折成空串（#21「无法输入空格」）：用户敲的空格会当场消失。
 */
export function normalizeBlockText(b: unknown): string {
  return String(b ?? '').replace(/​/g, '');
}

/**
 * 去掉正文里的**首个一级标题行**——那是文档标题，由标题栏单独编辑与渲染。
 * 只剥**首个** H1：正文里的第二个 H1 是正经内容。
 */
export function stripTitleHeading(src: unknown): string {
  const text = String(src ?? '');
  const m = text.match(/^[ \t]*# (?!#)(.*)$/m);
  if (!m) return text;
  const start = m.index ?? 0;
  const end = start + m[0].length;
  return (text.slice(0, start) + text.slice(end)).replace(/^\n+/, '');
}

/** 把 MD 切成块（frontmatter / 空行 / 标题起新块），供一体化实时预览就地编辑 */
export function splitMdBlocks(src: unknown): string[] {
  const raw = String(src ?? '');
  if (!raw) return [''];
  const lines = raw.split('\n');
  const blocks: string[] = [];
  let cur: string[] = [];
  const flushCur = () => {
    while (cur.length && cur[cur.length - 1] === '') cur.pop();
    if (!cur.length) return;
    const text = cur.join('\n');
    blocks.push(normalizeBlockText(text));
    cur = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    // ZWSP 独占一行 = 显式空块（回车换行往返）
    if (line === EMPTY_BLOCK) {
      if (cur.length) flushCur();
      blocks.push('');
      continue;
    }
    // 普通空行只分隔块，不制造空块
    if (!line.trim()) {
      if (cur.length) flushCur();
      continue;
    }
    // **文档头部的 frontmatter 自成一块**（只在第一个块位置认）。
    // 没有闭合 `---` 的是普通分割线，仍按普通文本处理。
    if (!blocks.length && !cur.length && line.trim() === '---') {
      let j = i + 1;
      while (j < lines.length && (lines[j] ?? '').trim() !== '---') j += 1;
      if (j < lines.length) {
        const fmText = lines.slice(i, j + 1).join('\n');
        blocks.push(isEmptyBlock(fmText) ? '' : normalizeBlockText(fmText));
        i = j;
        continue;
      }
    }
    // 围栏代码块自成一块：内部空行不是块分隔（否则代码被切两半，后半截渲染成正文），
    // 闭合 ``` 之后的行也另起新块（否则「``` 之外」的文字仍并进这个代码块）。
    if (line.startsWith('```')) {
      if (cur.length) flushCur();
      const chunk: string[] = [line];
      let j = i + 1;
      while (j < lines.length) {
        chunk.push(lines[j] ?? '');
        if ((lines[j] ?? '').startsWith('```')) break;
        j += 1;
      }
      blocks.push(normalizeBlockText(chunk.join('\n')));
      i = j;
      continue;
    }
    // 数学公式块 `$$ … $$` 自成一块（可跨空行）。
    const mathStart = /^\s*\$\$/.exec(line);
    if (mathStart && !(line.trim().length > 4 && line.trim().endsWith('$$'))) {
      if (cur.length) flushCur();
      const chunk: string[] = [line];
      let j = i + 1;
      while (j < lines.length && (lines[j] ?? '') !== '$$') {
        chunk.push(lines[j] ?? '');
        j += 1;
      }
      if (j < lines.length) chunk.push(lines[j] ?? '');
      blocks.push(normalizeBlockText(chunk.join('\n')));
      i = j;
      continue;
    }
    // 标题**自成一块**（markdown/Obsidian 语义）：1–6 级全认。
    const isHeading = /^#{1,6}\s/.test(line);
    if (isHeading && cur.length) flushCur();
    cur.push(line);
    if (isHeading) flushCur();
  }
  if (cur.length) flushCur();
  return blocks.length ? blocks : [''];
}

/**
 * 块数组 → 正文（实时预览的落盘形态）。
 *
 * **尾随空格必须保留**（#21「无法输入空格」的根因）：实时预览里每个空格都是打在
 * 行尾的，旧实现对每个块做 `/\s+$/` 去尾随空白，于是「块 → 正文 → 块」往返一趟
 * 刚敲下的那个空格就被吃掉了。
 */
export function joinMdBlocks(blocks: unknown[] | null | undefined): string {
  return (blocks || [])
    .map((b) => {
      const s = normalizeBlockText(b).replace(/[\r\n]+$/g, '');
      if (!s) return EMPTY_BLOCK; // 空块 → ZWSP 占位
      if (!s.trim()) return EMPTY_BLOCK + s; // 纯空白块 → ZWSP 打头，空白留住
      return s; // 其余原样（尾随空格也留着）
    })
    .join('\n\n');
}

/** 实时预览用的正文块：剥掉首个 H1（标题栏单独管），frontmatter 仍保留。 */
export function liveBodyBlocks(body: unknown): string[] {
  const blocks = splitMdBlocks(body);
  const i = blocks.findIndex((b) => /^# (?!#)/.test(String(b).trim()));
  return i < 0 ? blocks : blocks.filter((_, k) => k !== i);
}

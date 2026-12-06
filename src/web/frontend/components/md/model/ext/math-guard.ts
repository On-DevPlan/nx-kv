// 行内公式护栏：remark-math 的 `$…$` 配对只看定界符、不验内容——正文里有
// 孤立的字面 `$`（如「与行内 $, 含 pmatrix…」这类描述性文字）时，两个 `$`
// 之间的一大段正文会被吞成 inlineMath：编辑态 KaTeX 把 ParseError 连红块
// 渲染进正文，阅读态整段被套上公式样式。护栏口径：value 里还有裸 `$`
// （剥掉转义 `\$` 后——公式里合法的美元符不算）即判定为误配，节点原位
// 退回文本。阅读态由 parse.ts 直调；编辑态经 pm/crepe-ext/math-guard.ts
// 包成 $remark，两条管线同口径。
type MdNode = { type: string; value?: string; children?: MdNode[] };
type Positioned = MdNode & { position?: { start?: { offset?: number }; end?: { offset?: number } } };

/** value 是否还含裸 `$`（先剥转义 `\$`）。 */
export function hasStrayDollar(value: string): boolean {
  return /\$/.test(String(value ?? '').replace(/\\\$/g, ''));
}

/** 原地把误配的 inlineMath 退回文本节点：raw 优先按 position 偏移取源文
 * （含定界符，往返序列化不丢字节），拿不到偏移再用 value 重建。 */
export function downgradeBogusInlineMath(tree: MdNode, source?: string): void {
  const walk = (nodes: MdNode[]): void => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i] as MdNode;
      if (n.type === 'inlineMath' && hasStrayDollar(String(n.value ?? ''))) {
        const pos = (n as Positioned).position;
        const start = pos?.start?.offset;
        const end = pos?.end?.offset;
        const raw = typeof source === 'string' && start != null && end != null
          ? source.slice(start, end)
          : `$${String(n.value ?? '')}$`;
        nodes.splice(i, 1, { type: 'text', value: raw });
        continue;
      }
      if (Array.isArray(n.children)) walk(n.children);
    }
  };
  walk(tree.children ?? []);
}

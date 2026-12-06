// 行内公式护栏（编辑态）：crepe 的 Latex feature 自带守卫只查「`$` 后带
// 空格 / 关闭前带空格 / 紧跟数字」，不管 value 里的裸 `$`——正文里孤立的
// 字面 `$` 被误配成公式后，KaTeX（throwOnError:false）会把 ParseError 连
// 红块渲染进正文。口径同阅读态：value 还有裸 `$` 即退回文本节点；逻辑
// 本体在 model/ext/math-guard.ts，这里只包 $remark（须在 crepe 的 Latex
// feature 之后 use，构造函数先挂 feature，本插件的 use 天然靠后）。
import { $remark } from '@milkdown/kit/utils';
import { downgradeBogusInlineMath } from '../../model/ext/math-guard.js';

type MdTree = Parameters<typeof downgradeBogusInlineMath>[0];
type VFileLike = { value?: unknown };

/** remark transform 本体：tree 原地降级误配的 inlineMath。独立导出便于复用/核对。 */
export function remarkMathGuardTransform(tree: MdTree, file?: VFileLike): void {
  downgradeBogusInlineMath(tree, typeof file?.value === 'string' ? file.value : undefined);
}

function remarkMathGuardPlugin() {
  return remarkMathGuardTransform;
}

export const remarkMathGuard = $remark('nxkvMathGuard', () => remarkMathGuardPlugin as never);

// 回车/点击落点的源码级护栏：这些行为只有在真实浏览器里才看得出来，
// 单测抓不到；这里只钉住「别把关键分叉改掉」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf-8');

test('块内 Ctrl/Cmd+S、Ctrl/Cmd+F 必须放给 PM（stopEvent 只拦其余按键）', () => {
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  // PM 的 eventBelongsToView 会用 stopEvent 把块内所有事件整体拦掉；
  // 若 keydown 一律返回 true，块内保存/查找会静默失效。
  assert.match(raw, /event\.type === 'keydown'/);
  assert.match(raw, /\^\[sf\]\$|\[sf\]/);
  // 源码编辑态同样不能 stopPropagation 掉这两个组合键
  assert.match(raw, /不能在这里 stopPropagation/);
});

test('回车语义（M2 真节点）：引用行出块、空列表项出列表、续项走 splitListItem', () => {
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  // 引用：空行出块、非空行落给 splitBlock 拆行保持引用（BlockNote/Typora 口径；
  // 行为级护栏见 md-pm-blocks.test.mjs 的引用行 Enter 组）
  assert.match(ops, /export const quoteLineEnter: Command/);
  assert.match(ops, /bq\.childCount <= 1/);
  // 空列表项 Enter 出列表（schema-list 顶层空项不给出口，exitEmptyListItem 补齐）
  assert.match(ops, /export const exitEmptyListItem: Command/);
  assert.match(ops, /liftListItem\(mdNode\(mdSchema, 'listItem'\)\)/);
  // Enter 链：引用行 → 空项 → splitListItem → splitBlock 兜底
  assert.match(ops, /chainCommands\(exitRawBlockKey\('Enter'\), quoteLineEnter, exitEmptyListItem, splitListItem\(item\), codeMathKeyCmds\.codeMathEnter, splitBlock/);
  // Tab/Shift-Tab 缩进升格、Mod-Enter 整体出块
  assert.match(ops, /Tab: chainCommands\(sinkListItem\(item\), codeMathKeyCmds\.codeTab\)/);
  assert.match(ops, /'Shift-Tab': liftListItem\(item\)/);
  assert.match(ops, /'Mod-Enter': exitListKey/);
});

test('源码编辑态：末行回车出块（新行不能并进代码块/引用块）', () => {
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  // 末尾回车走 finish(true) -> caretAfterBlock；行中回车才是块内加行
  assert.match(raw, /this\.caretAtEnd\(\)/);
  assert.match(raw, /private caretAtEnd\(\)/);
  assert.match(raw, /!event\.shiftKey && !event\.isComposing && this\.caretAtEnd\(\)/);
  // 尾部判定要把候选词确认（IME composing）排除，否则中文回车会误出块
  assert.match(raw, /isComposing/);
});

test('点击图片/代码块改写落点：图片选中块，其余建段落后聚焦', () => {
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  assert.match(ops, /export function redirectRawBlockClick/);
  assert.match(ops, /handleClick: \(view, pos, event\) => redirectRawBlockClick/);
  assert.match(ops, /function caretAfterNode/);
  // 点图片选中块（退格/Delete 可删），否则图片永远选不中
  assert.match(ops, /NodeSelection\.create/);
  assert.match(ops, /\.mdw-pm-raw-render img/);
  // M2 起兜底块只剩原子块（列表/引用是真节点），全部是 dead 区，进入即改写
  assert.match(ops, /isAtomBlockName\(h\.node\.type\.name\) \? h : null/);
  assert.match(editor, /rawBlockSettlePlugin\(\)/);
});

test('原子块贴边删除已绑定 Backspace/Delete；图片双击预览、源码走右键菜单', () => {
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const raw = read('src/web/frontend/components/md/editor/raw-block-view.ts');
  const menu = read('src/web/frontend/components/md/menus/block-menu.tsx');
  assert.match(editor, /\.\.\.rawBlockKeymap\(\)/);
  assert.match(ops, /Backspace: chainCommands\(deleteAdjacentRawBlock\('back'\), joinTextblockUnlessCode\('back'\), joinTextblockBackward\)/);
  assert.match(ops, /Delete: chainCommands\(deleteAdjacentRawBlock\('forward'\), codeMathKeyCmds\.deleteEmpty, joinTextblockUnlessCode\('forward'\), joinTextblockForward\)/);
  // 图片块双击 = 看大图：点击已被块选中接管，双击再进源码会让预览彻底不可达
  assert.match(raw, /this\.menu\('preview'\)/);
  assert.match(raw, /openAttachmentPreview/);
  assert.match(raw, /t\.closest\('a'\)/);
  assert.doesNotMatch(raw, /t\.closest\('a,img'\)/);
  // 源码入口退到块菜单（rawBlock 才给），菜单项文案就一个
  assert.match(menu, /编辑源码/);
  assert.match(ops, /export function blockMenuKind/);
  assert.match(editor, /blockMenuKind\(view\.state\.doc, id\)/);
});

test('M2 列表真节点：listItem NodeView + schema 节点 + 编辑器接线', () => {
  const schema = read('src/web/frontend/modules/md/pm/schema.ts');
  const view = read('src/web/frontend/components/md/pm/list-item-view.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  // schema：列表/引用真节点在册；前缀原文全在 attrs（序列化原料）
  assert.match(schema, /bulletList: \{/);
  assert.match(schema, /orderedList: \{/);
  assert.match(schema, /listItem: \{/);
  assert.match(schema, /blockquote: \{/);
  assert.match(schema, /quoteLine: \{/);
  assert.match(schema, /indent: \{ default: '' \}/);
  assert.match(schema, /box: \{ default: '' \}/);
  // NodeView：标记符 contenteditable=false + contentDOM；复选框点击 = setNodeMarkup 翻 box
  assert.match(view, /contentEditable = 'false'/);
  assert.match(view, /setNodeMarkup/);
  assert.match(view, /ignoreMutation/);
  // 编辑器注册 listItem NodeView
  assert.match(editor, /listItem: \(node: PmNode, view: EditorView, getPos/);
});

test('M3 原子块：代码/数学键盘镜像 BlockNote，规格注册表四件套在册', () => {
  const ops = read('src/web/frontend/components/md/editor/block-ops.ts');
  const rules = read('src/web/frontend/modules/md/pm/input-rules.ts');
  const editor = read('src/web/frontend/components/md/pm/pm-editor.tsx');
  const registry = read('src/web/frontend/modules/md/pm/blocks/registry.ts');
  // 键盘三件套：空块 Delete 删块、Tab 双空格、末尾双换行 Enter 出块、Mod-Alt-c 转代码块
  assert.match(ops, /deleteEmpty/);
  assert.match(ops, /codeTab/);
  assert.match(ops, /codeMathEnter/);
  assert.match(ops, /'Mod-Alt-c': codeMathKeyCmds\.modAltC/);
  // 输入规则：divider/codeBlock/mathBlock 直建真节点（不再产 rawBlock/autoEdit）
  assert.match(rules, /dividerToPmNode/);
  assert.match(rules, /codeBlockToPmNode/);
  assert.match(rules, /mathBlockToPmNode/);
  assert.doesNotMatch(rules, /autoEdit/);
  // NodeView 接线：语言下拉/公式预览/图片附件解析
  assert.match(editor, /codeBlock: \(node: PmNode, view: EditorView, getPos/);
  assert.match(editor, /mathBlock: \(node: PmNode, view: EditorView, getPos/);
  assert.match(editor, /image: \(node: PmNode, view: EditorView, getPos/);
  assert.match(editor, /dividerSpec\.parse/);
  // 注册表四件套
  for (const t of ['dividerSpec', 'codeSpec', 'imageSpec', 'mathSpec']) {
    assert.match(registry, new RegExp(t));
  }
});

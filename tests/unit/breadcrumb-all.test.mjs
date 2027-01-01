import {
  test,
} from 'node:test';
import assert from 'node:assert/strict';
import {
  crumbsOf,
  crumbTrailOf,
  parentRouteOf,
  crumbCtxOf,
} from '../../src/web/frontend/components/layout/crumbs.js';
import {
  readFileSync,
} from 'node:fs';
import {
  join,
  dirname,
} from 'node:path';
import {
  fileURLToPath,
} from 'node:url';
test('crumbsOf dir：ctx 里给了组名也不出现（#84）', () => {
  assert.deepEqual(
    crumbsOf({ view: 'dir', key: 'abc', task: '28' }, { boardName: 'nx', dirName: 'nx-kv', pageTitle: '#28' }),
    ['nx-kv', '#28']
  );
});

test('crumbsOf dir：仓库/#任务', () => {
  assert.deepEqual(
    crumbsOf({ view: 'dir', key: 'abc', task: '28' }, { boardName: 'nx', dirName: 'nx-kv', pageTitle: '#28' }),
    ['nx-kv', '#28']
  );
});

test('crumbsOf dir：仅目录（无任务）', () => {
  assert.deepEqual(
    crumbsOf({ view: 'dir', key: 'abc' }, { boardName: 'nx', dirName: 'nx-kv' }),
    ['nx-kv']
  );
});

test('crumbsOf group：组页保留组名（组实体自己的页面）', () => {
  assert.deepEqual(crumbsOf({ view: 'group', key: 'b_1' }, { boardName: 'nx' }), ['nx']);
  assert.deepEqual(crumbsOf({ view: 'group', key: 'b_x' }, {}), ['项目组']);
  // #174：全部目录总览下线——未知视图没有面包屑
  assert.deepEqual(crumbsOf({ view: 'overview' }, {}), []);
});

test('parentRouteOf：目录页兜底回总览，不回组页（#84）', () => {
  assert.equal(parentRouteOf({ view: 'dir', key: 'abc' }), '#/repos');
  assert.equal(parentRouteOf({ view: 'dir', key: 'abc', task: '28' }), '#/dir/abc');
  assert.equal(parentRouteOf({ view: 'group', key: 'b_1' }), '#/repos');
});

test('crumbCtxOf：仓库路由不再从 repo.boards 挂组名（#84 根因）', () => {
  const rows = [
    {
      key: 'abc',
      name: 'nx-kv',
      repo: { id: 'r1', boards: [{ id: 'b_1', name: 'nx' }] },
      tasks: [{ id: 28 }],
    },
  ];
  const repoData = { boards: [{ id: 'b_1', name: 'nx' }], repos: [{ id: 'r1' }] };
  // dir 路由：即使仓库登记着 boards[]、topic.repo 也在，也不出组名
  const dirCtx = crumbCtxOf({ view: 'dir', key: 'abc', task: '28' }, rows, repoData);
  assert.equal(dirCtx.boardName, '');
  assert.equal(dirCtx.dirName, 'nx-kv');
  assert.equal(dirCtx.pageTitle, '#28');
  // group 路由（key = 看板 id）：组名照常
  const groupCtx = crumbCtxOf({ view: 'group', key: 'b_1' }, rows, repoData);
  assert.equal(groupCtx.boardName, 'nx');
  assert.equal(groupCtx.dirName, '');
});

// #86：组任务详情路由 #/group/<boardId>?task=N

test('crumbsOf group+task：[ 组名 / #N ]（挂组页之下）', () => {
  assert.deepEqual(
    crumbsOf({ view: 'group', key: 'b_1', task: '86' }, { boardName: 'nx', pageTitle: '#86' }),
    ['nx', '#86']
  );
  // ctx 未就绪时页名兜底 #<task>
  assert.deepEqual(crumbsOf({ view: 'group', key: 'b_1', task: '86' }, { boardName: 'nx' }), ['nx', '#86']);
});

test('parentRouteOf：组任务页回组页（不是总览）', () => {
  assert.equal(parentRouteOf({ view: 'group', key: 'b_1', task: '86' }), '#/group/b_1');
  assert.equal(parentRouteOf({ view: 'group', key: 'b_1' }), '#/repos');
});

test('crumbCtxOf group+task：成员队列里搜任务（组路由 key 不是队列 key）', () => {
  const rows = [
    { key: 'k_a', name: 'nx-kv', tasks: [{ id: 86, boardMark: 'b_1' }] },
    { key: 'k_b', name: 'other', tasks: [{ id: 86, boardMark: 'b_x' }] },
  ];
  const repoData = { boards: [{ id: 'b_1', name: 'nx', repos: [{ key: 'k_a' }, { key: 'k_b' }] }] };
  const ctx = crumbCtxOf({ view: 'group', key: 'b_1', task: '86' }, rows, repoData);
  assert.equal(ctx.boardName, 'nx');
  // 撞号：优先 boardMark 指向本组的候选
  assert.equal(ctx.dirName, 'nx-kv');
  assert.equal(ctx.pageTitle, '#86');
  // 组路由无任务段时行为不变
  const plain = crumbCtxOf({ view: 'group', key: 'b_1' }, rows, repoData);
  assert.equal(plain.dirName, '');
  assert.equal(plain.pageTitle, '');
});

// #190：crumbTrailOf——每段路径带自己的路由（层级点得进去）

test('crumbTrailOf：任务页 [ 目录(可点→目录页) / #N(当前) ]', () => {
  assert.deepEqual(
    crumbTrailOf({ view: 'dir', key: 'abc', task: '28' }, { dirName: 'nx-kv', pageTitle: '#28' }),
    [
      { label: 'nx-kv', hash: '#/dir/abc' },
      { label: '#28', hash: '' },
    ]
  );
});

test('crumbTrailOf：目录页自身是当前层（单段纯文本，无可点段）', () => {
  assert.deepEqual(
    crumbTrailOf({ view: 'dir', key: 'abc' }, { dirName: 'nx-kv' }),
    [{ label: 'nx-kv', hash: '' }]
  );
});

test('crumbTrailOf：组任务页 [ 组名(可点→组页) / #N(当前) ]；组页单段当前层', () => {
  assert.deepEqual(
    crumbTrailOf({ view: 'group', key: 'b_1', task: '86' }, { boardName: 'nx', pageTitle: '#86' }),
    [
      { label: 'nx', hash: '#/group/b_1' },
      { label: '#86', hash: '' },
    ]
  );
  assert.deepEqual(
    crumbTrailOf({ view: 'group', key: 'b_1' }, { boardName: 'nx' }),
    [{ label: 'nx', hash: '' }]
  );
});

test('crumbTrailOf：doc 归属段可点（仓库→仓库管理 / 组→组页），文档是当前层', () => {
  assert.deepEqual(
    crumbTrailOf({ view: 'doc', repoKey: 'k_r' }, { repoName: 'nx-kv' }),
    [
      { label: 'nx-kv', hash: '#/repos' },
      { label: '文档', hash: '' },
    ]
  );
  assert.deepEqual(
    crumbTrailOf({ view: 'doc', boardKey: 'b_1', boardName: 'nx' }, { boardName: 'nx' }),
    [
      { label: 'nx', hash: '#/group/b_1' },
      { label: '文档', hash: '' },
    ]
  );
  // 归属未知：只剩当前层
  assert.deepEqual(crumbTrailOf({ view: 'doc' }, {}), [{ label: '文档', hash: '' }]);
});

test('#313 仓库属性页（#/repo/<key>）：面包屑用仓库名，返回回仓库管理', () => {
  assert.deepEqual(crumbsOf({ view: 'repo', key: 'k_a' }, { repoName: 'nx-kv' }), ['nx-kv']);
  assert.deepEqual(crumbsOf({ view: 'repo', key: 'k_a' }, {}), ['仓库详情']);
  assert.deepEqual(crumbTrailOf({ view: 'repo', key: 'k_a' }, { repoName: 'nx-kv' }), [{ label: 'nx-kv', hash: '' }]);
  assert.equal(parentRouteOf({ view: 'repo', key: 'k_a' }), '#/repos');
  const ctx = crumbCtxOf({ view: 'repo', key: 'k_a' }, [], { repos: [{ id: 'r1', key: 'k_a', name: 'nx-kv' }] });
  assert.equal(ctx.repoName, 'nx-kv');
});

test('crumbTrailOf：插件页面是顶层当前段；未知视图无可点段', () => {
  assert.deepEqual(
    crumbTrailOf({ view: 'plugin', pluginId: 'task-template', pageId: 'manage' }, {}),
    [{ label: '插件', hash: '' }],
  );
  assert.deepEqual(crumbTrailOf({ view: 'overview' }, {}), []);
  assert.deepEqual(crumbTrailOf(null, {}), []);
});

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(join(root, 'src/web/frontend/components/layout/breadcrumb.tsx'), 'utf-8');
const css = readFileSync(join(root, 'src/web/frontend/styles-v2/dag.css'), 'utf-8');

test('「←」返回钮回来了：来处优先（onBack）、退父级兜底（onNavigate(back)）', () => {
  assert.match(src, /className="nx-crumb-back"/, '面包屑里有独立返回钮');
  assert.match(src, /title="返回上一级"/, '保留返回语义的 title');
  assert.match(
    src,
    /onClick=\{\(\) => \(onBack \? onBack\(\) : onNavigate\(back\)\)\}/,
    '点击 ← = 来处优先、退父级兜底'
  );
});

test('整段路径不再是单个大按钮（#97 的 nx-crumb-path 已删）', () => {
  assert.ok(!src.includes('nx-crumb-path'), '组件里不再有整段路径钮');
  assert.ok(!css.includes('nx-crumb-path'), '样式里不再有 nx-crumb-path 规则');
});

test('每段路径独立可点：非末段 + 有 hash + 能导航才渲染钮；当前层纯文本', () => {
  assert.match(src, /const isCurrent = i === trail\.length - 1;/, '末段 = 当前层');
  assert.match(src, /className="nx-crumb-t nx-crumb-link"/, '可点段用 nx-crumb-link');
  assert.match(src, /onClick=\{\(\) => onNavigate\(c\.hash\)\}/, '点段 = 导航到该层路由');
});

test('样式里有 nx-crumb-back 与 nx-crumb-link 两条规则', () => {
  assert.ok(css.includes('.nx-crumb-back'), '← 钮样式');
  assert.ok(css.includes('.nx-crumb-link'), '可点段样式');
});


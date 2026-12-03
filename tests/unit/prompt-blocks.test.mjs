// 系统上下文渲染单元测试（模板正文在插件类里，正文覆盖只经 overrides）。
//
// 覆盖的是**渲染链**本身：共享 ctx / 链内顺序 / 空段省略 / 追加模式 / XML 包裹。
// 「模板从哪来」归 prompt-registry.test.mjs 管。
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { wrapXmlBlocks } = await import('../../src/shared/prompt-blocks.js');
const { compose } = await import('../../src/modules/promptplug/compose.js');
const { buildPlugins, templatesOf, PLUGIN_IDS } = await import('../../src/modules/promptplug/index.js');
const { assertPluginList } = await import('../../src/shared/prompt-plugin.js');
const { renderInstruction, validateTemplate } = await import('../../src/core/instruction-template.js');
const { attachTemplateCtx } = await import('../../src/modules/localtask/ops/attach.js');

/** 附件 ctx 走真实变换（schema 严格到 kind 级别，手写简化对象已不合法）。 */
const attachOf = (rows) => attachTemplateCtx(rows).attach;

/** 某插件的出厂正文（= 类里 templates[0].text）。 */
const builtinTpl = (id) => templatesOf(id)[0].text;

/**
 * 与 wait.ts 同构的组装：get 链 + 宿主取数 + 正文覆盖（overrides）。
 * 覆盖正文是预览/测试的唯一入口（正常流程永远走类里的内置模板）。
 */
const makeCompose = (overrides = {}, deps = {}, seed = {}) => {
  const plugins = buildPlugins(
    'get',
    {
      groupCtx: deps.groupCtx ?? null,
      attach: deps.attach ?? null,
      queueInfo: deps.queueInfo ?? null,
      enabled: deps.enabled ?? false,
      waitMinutes: deps.waitMinutes ?? 0,
    },
    overrides,
  );
  return compose({ plugins, group: 'get', seed, mode: deps.mode ?? 'xml' });
};

test('get 链：七段（context / attachment / round / ext / ack / timegoal / getloop），链内按 order 升序', () => {
  const ids = buildPlugins('get').map((p) => p.id);
  assert.deepEqual(ids, [
    'context',
    'attachment',
    'round',
    'ext',
    'ack',
    'timegoal',
    'getloop',
  ]);
  for (const id of ids) {
    assert.ok(builtinTpl(id).trim(), `${id} 的内置模板不能为空`);
  }
  // #161 三段化：timegoal 启动介绍在 get 链；check / done 各只有一段
  assert.deepEqual(buildPlugins('check').map((p) => p.id), ['timecheck']);
  assert.deepEqual(buildPlugins('done').map((p) => p.id), ['doneguard']);
  assert.equal(new Set(PLUGIN_IDS).size, PLUGIN_IDS.length, '插件 id 全局唯一');
});

test('#153 每段只吃自己的数据 + seed：不再有共享 ctx，按 order 包标签', async () => {
  const text = await makeCompose(
    {
      context: '项目 {{repo.name}} · 组 {{group.name}}',
      attachment: '附件 {{attach.count}} 个：{{#each attach.list}}\n- {{name}}: {{localPath}}{{/each}}',
      ack: '完成之后继续 wait（任务 {{task.id}}）',
    },
    {
      groupCtx: { repo: { name: 'nx-kv' }, groups: [{ name: 'nx', desc: '组定位' }] },
      attach: attachOf([
        { id: 'att-1', kind: 'file', name: 'a.png', localPath: '/tmp/a.png', exists: true, role: 'inline' },
      ]),
    },
    { task: { id: 42 } },
  );
  assert.match(text, /^<nx-kv>\n/);
  assert.match(text, /\n<\/nx-kv>$/);
  assert.match(text, /<nx-kv\.context>\n项目 nx-kv · 组 nx\n<\/nx-kv\.context>/);
  assert.match(text, /<nx-kv\.attachment>\n附件 1 个：\n- a\.png: \/tmp\/a\.png\n<\/nx-kv\.attachment>/);
  assert.match(text, /<nx-kv\.ack>\n完成之后继续 wait（任务 42）\n<\/nx-kv\.ack>/);
  assert.ok(
    text.indexOf('nx-kv.context') < text.indexOf('nx-kv.attachment'),
    '输出顺序由插件 order 固定',
  );
});

test('#153 跨段引用在启动期就报错（模板只能用自己的变量 + seed）', () => {
  // ack 段没有 repo（那是 context 段产的），写进模板必须被拦——不是渲染成空串
  assert.throws(
    () => assertPluginList(buildPlugins('get', {}, { ack: 'ACK {{repo.name}}' })),
    /ack: 模板引用了本段没有的变量 repo\.name/,
  );
  // seed 段（task）每段都有
  assert.doesNotThrow(() => assertPluginList(buildPlugins('get', {}, { ack: 'ACK {{task.id}}' })));
  // 拼错的段名同样拦
  assert.throws(
    () => assertPluginList(buildPlugins('get', {}, { ack: 'ACK {{tsak.id}}' })),
    /tsak\.id/,
  );
});

test('#153 seed 优先：段的 buildData 不许覆盖任务本体 / 时间目标', async () => {
  // 造一个「想改写 task.id」的段：它的 data 里塞了 task.id = 999
  const stub = {
    id: 'stub',
    order: 5,
    group: 'get',
    tag: 'nx-kv.stub',
    label: '占位',
    templates: [{ id: 'builtin', name: '内置', text: 'TASK={{task.id}}' }],
    schema: {
      fields: [{ key: 'task.id', kind: 'number', label: '任务号' }],
      blank: {},
    },
    get(as) {
      return as === 'data' ? Promise.resolve({ task: { id: 999 } }) : 'TASK={{task.id}}';
    },
  };
  const text = await compose({ plugins: [stub], group: 'get', seed: { task: { id: 7 } } });
  assert.equal(text, '<nx-kv>\n<nx-kv.stub>\nTASK=7\n</nx-kv.stub>\n</nx-kv>', 'seed 里的 task 赢了');
});

test('#153 运行期也不共享：context 的 repo 不会漏给后面的段', async () => {
  // 用合法模板验证「同一次 compose 里，前一段的数据不会出现在后一段的渲染里」：
  // ack 段只认 task，渲染结果里不该出现 repo 的名字
  const text = await makeCompose(
    { ack: 'ACK {{task.id}}' },
    { groupCtx: { repo: { name: 'SECRET_REPO' }, groups: [] } },
    { task: { id: 7 } },
  );
  assert.match(text, /ACK 7/);
  const ctxBlock = text.split('<nx-kv.context>')[1]?.split('</nx-kv.context>')[0] ?? '';
  const ackBlock = text.split('<nx-kv.ack>')[1]?.split('</nx-kv.ack>')[0] ?? '';
  assert.match(ctxBlock, /SECRET_REPO/, 'repo 是 context 段自己的数据');
  assert.doesNotMatch(ackBlock, /SECRET_REPO/, 'repo 不会漏到 ack 段');
});

test('ext 默认模板：列同主题余量与标题并给优先级；空队列整段省略', async () => {
  const tpl = builtinTpl('ext');
  const withQueue = renderInstruction(tpl, {
    ext: { topic: 'nx-kv', count: 2, list: [{ id: 65, title: '第一条' }, { id: 66, title: '第二条' }] },
    task: { id: 64 },
  });
  assert.match(withQueue, /本队列（nx-kv）还有 2 条待领取任务/);
  assert.match(withQueue, /- #65 第一条/);
  assert.match(withQueue, /- #66 第二条/);
  assert.match(withQueue, /先完成当前任务，再领取下一条/);
  for (const queueInfo of [null, { topic: 'nx-kv', count: 0, list: [] }]) {
    const text = await makeCompose({}, { queueInfo }, { task: { id: 64 } });
    assert.doesNotMatch(text, /nx-kv\.ext/, '空队列不输出 ext 区块');
  }
});

test('旧语法已废弃：保存校验拒绝，运行期不被当作条件/占位符生效', () => {
  const bad = [
    '{{#repo}}项目 {{repo.name}}{{/repo}}',
    '{{#group}}组{{/group}}',
    '{{#attachSync}}同步{{/attachSync}}',
    '{{group.peers}}',
    '{{repo.docs}}',
    '{{attach.list}}',
    '{{attach.sync}}',
    '{{block.content}}',
  ];
  for (const tpl of bad) {
    const r = validateTemplate(tpl);
    assert.equal(r.ok, false, `${tpl} 必须被拒绝`);
    assert.match(r.error, /已废弃/, `${tpl} 错误信息要说明废弃`);
  }
  assert.throws(
    () => renderInstruction('{{#repo}}x{{/repo}}', { repo: { name: 'nx' } }),
    /已废弃/,
    '运行期也不能让旧闸门按旧语义生效',
  );
});

test('坏模板：运行期不回落——compose 直接抛错（没有「渲染失败就用内置」这层兜底）', async () => {
  await assert.rejects(
    () => makeCompose({ attachment: '{{#if}}坏模板' }, {}, { task: { id: 1 } }),
    /Parse error/i,
    '坏模板在渲染时抛出',
  );
});

test('空模板：启动期校验就拦下（空段 = 配置错误，不静默消失）', () => {
  const stub = {
    id: 'stub',
    order: 1,
    group: 'get',
    tag: 'nx-kv.stub',
    label: '占位',
    templates: [{ id: 'builtin', name: '内置', text: '' }],
    writes: [],
    schema: { fields: [], blank: {} },
    get: () => '',
  };
  assert.throws(() => assertPluginList([stub]), /模板不能为空/);
});

test('wrapXmlBlocks：无段落 / 空文本都不产出空根标签', () => {
  assert.equal(wrapXmlBlocks([]), '');
  assert.equal(wrapXmlBlocks([{ tag: 'nx-kv.ack', text: '   ' }]), '');
  assert.equal(
    wrapXmlBlocks([{ tag: 'nx-kv.ack', text: 'x' }]),
    '<nx-kv>\n<nx-kv.ack>\nx\n</nx-kv.ack>\n</nx-kv>',
  );
});

// ─── 轮次上下文段：一跳展开 + 按派生 kind 分策略 ────────────────────────
// 正文只写当前轮之后，agent 靠这一段拿「上一轮做到哪 / 原始需求在哪」。
// **一个段、模板内按 kind 分支**（2026-12-03）：feedback / comment / fork 的正文形态不同，
// 分支下面是共享段（完成总结 → 父轮原文 → 任务树收尾），变量三种共用；任务树固定在原文结束之后。

test('轮次段：第 1 轮不出段（正文就是需求本身）', async () => {
  const text = await makeCompose({}, {}, { task: { id: 5, round: 1, text: '# 原任务' } });
  assert.ok(!text.includes('nx-kv.round'), '第 1 轮不该出现轮次上下文');
  assert.ok(!text.includes('本轮是第'), '第 1 轮不该说「第几轮」');
});

test('round · feedback：分支只讲本轮，任务树与父轮原文由共享段给', async () => {
  const text = await makeCompose({}, {}, {
    task: { id: 9, round: 3, text: '# 把滚动改成瞬时 反馈第 3 轮' },
    rounds: {
      round: 3,
      kind: 'feedback',
      parent: {
        id: 8,
        round: 2,
        title: '把滚动改成瞬时 反馈第 2 轮',
        summary: '已改用 transform 合成层',
        text: '# 把滚动改成瞬时 反馈第 2 轮\n\n把 300ms 的过渡改成瞬时，别动画',
      },
      root: { id: 1, round: 1, title: '把滚动改成瞬时' },
    },
  });
  assert.ok(text.includes('<nx-kv.round>'), '段要有 XML 包裹');
  assert.ok(text.includes('本轮是第 3 轮'), '第几轮');
  assert.ok(text.includes('任务树：#1《把滚动改成瞬时》 → #8《把滚动改成瞬时 反馈第 2 轮》 → #9（本轮）'), '共享任务树');
  assert.ok(text.includes('直接来源任务 #8（第 2 轮）正文原文'), '上一轮身份');
  assert.ok(text.includes('把 300ms 的过渡改成瞬时，别动画'), '上一轮正文原文内联——不用再跑 show');
  assert.ok(text.includes('直接来源任务 #8 的完成总结：已改用 transform 合成层'), '上一轮总结');
  assert.ok(!text.includes('localtask chain --id 9'), '原文已内联，不再递「去查」的命令（O(1)）');
  assert.ok(
    text.indexOf('—— 原文 · 结束 ——') < text.lastIndexOf('任务树：'),
    '任务树收尾在原文结束之后',
  );
  assert.ok(!text.includes('评论旁支'), '别的 kind 的分支不该出');
});

test('round · comment：分支只讲这条批注，任务树同样共享', async () => {
  const text = await makeCompose({}, {}, {
    task: { id: 14, round: 5, text: '# 字段type' },
    rounds: {
      round: 5,
      kind: 'comment',
      parent: {
        id: 8,
        round: 4,
        title: '字段type',
        summary: '上轮已落地',
        text: '# 字段type\n\n把 type 字段收成枚举',
      },
      root: null,
    },
  });
  assert.ok(text.includes('评论旁支'), '旁支语义');
  assert.ok(text.includes('不要把父任务的活重做一遍'), '防跑偏：别把父任务的活重做一遍');
  assert.ok(text.includes('任务树：#8《字段type》 → #14（本轮）'), 'root 缺失时任务树只到直接来源');
  assert.ok(text.includes('直接来源任务 #8（第 4 轮）正文原文'), '父任务身份');
  assert.ok(text.includes('把 type 字段收成枚举'), '父任务正文原文内联——不用再跑 show');
  assert.ok(text.includes('> 锚定：'), '指出意见针对锚定原文');
  assert.ok(!text.includes('localtask show --id 8'), '不再递 show 命令');
  assert.ok(!text.includes('本轮是第 5 轮'), '评论旁支不是反馈轮，不套「正文只写这一轮」');
});

test('round · fork：正文是副本，任务树照出但不重复内联父原文', async () => {
  const text = await makeCompose({}, {}, {
    task: { id: 21, round: 2, text: '# 字段type' },
    rounds: { round: 2, kind: 'fork', parent: { id: 8, round: 1, title: '字段type', summary: '', text: '父正文' }, root: null },
  });
  assert.ok(text.includes('分支副本'), '副本语义');
  assert.ok(text.includes('并行推进'), '与父任务并行、互不取代');
  assert.ok(text.includes('任务树：#8《字段type》 → #21（本轮）'), '共享任务树');
  assert.ok(!text.includes('父正文'), '正文就是副本，不再重复内联');
  assert.ok(text.includes('localtask chain --id 21'), '链上其他节点给自查命令');
  assert.ok(text.indexOf('localtask chain --id 21') < text.lastIndexOf('任务树：'), '任务树收尾在链命令之后');
});

test('退役 kind move（v28 搬队列不再写边）：fail-closed 整段不出', async () => {
  const text = await makeCompose({}, {}, {
    task: { id: 20, round: 2, text: '# 原任务' },
    rounds: { round: 2, kind: 'move', parent: { id: 19, round: 2, title: '原任务', summary: '' }, root: null },
  });
  assert.ok(!text.includes('nx-kv.round'), '未知 kind 不出轮次上下文');
});

test('round：空总结不留标签；父正文缺失/缺 rounds 各自降级；缺 parent.round 不留空轮次', async () => {
  // 父行在、但没带正文（老宿主）→ 退回「去 show 那一条」，仍不编内容
  const text = await makeCompose({}, {}, {
    task: { id: 4, round: 2, text: '# T 反馈第 2 轮' },
    rounds: { round: 2, kind: 'feedback', parent: { id: 3, round: 1, title: 'T', summary: '' }, root: null },
  });
  assert.ok(!text.includes('的完成总结：'), '空总结不留空标签');
  assert.ok(!text.includes('任务树：#1'), 'root 缺失时不编根节点');
  assert.ok(text.includes('直接来源任务 #3 的正文读不到：nx-kv localtask show --id 3'), '缺正文给单条自查');

  // 整块缺失（老宿主 / 读不到）：退化为「第几轮 + 链条自查」，不崩
  const bare = await makeCompose({}, {}, { task: { id: 6, round: 2, text: '# T 反馈第 2 轮' } });
  assert.ok(bare.includes('本轮是第 2 轮'), '没有 rounds 也要说第几轮');
  assert.ok(bare.includes('localtask chain --id 6'), '至少给出自查命令');
  assert.ok(!bare.includes('任务树：'), '没有数据就不编内容');

  // 父行缺 round（schema 允许）→ 不渲染成「（第  轮）」
  const noRound = await makeCompose({}, {}, {
    task: { id: 12, round: 2, text: '# T' },
    rounds: { round: 2, kind: 'comment', parent: { id: 11, title: 'T', text: '父正文' }, root: null },
  });
  assert.ok(!/（第\s*轮）/.test(noRound), '缺 parent.round 不能留空轮次');
});

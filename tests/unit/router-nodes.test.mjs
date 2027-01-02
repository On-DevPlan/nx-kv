// router 插件：节点 CRUD / 节点生效规则 / 确定性路由（不碰宿主库，用内存 sqlite）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

const {
  migrateStorage,
  STORAGE_VERSION,
} = await import('../../packages/plugin-router/src/server/storage.ts');
const {
  decisionNodes,
  deleteNode,
  listNodes,
  MAX_NODES,
  nodesForUi,
  saveNode,
  seedDefaultNodes,
  DEFAULT_NODES,
} = await import('../../packages/plugin-router/src/server/nodes.ts');
const { ruleDecision, probeModel } = await import('../../packages/plugin-router/src/server/route.ts');

/** PluginDb 形状的内存实现（插件用 ? 占位 + 数组参数）。 */
function memDb() {
  const sqlite = new DatabaseSync(':memory:');
  const argsOf = (params) => (Array.isArray(params) ? params : params === undefined ? [] : [params]);
  return {
    exec: (sql) => sqlite.exec(sql),
    get: (sql, params) => sqlite.prepare(sql).get(...argsOf(params)),
    all: (sql, params) => sqlite.prepare(sql).all(...argsOf(params)),
    run: (sql, params) => sqlite.prepare(sql).run(...argsOf(params)),
  };
}

function freshDb() {
  const db = memDb();
  migrateStorage(db, 0);
  return db;
}

/** 造一条 check 事件（只填 ruleDecision 读的字段）。 */
function eventOf({ summary = '', history = [], reached = false, elapsedSec = 60, durationSec = 3600, commits = 0, changed = 0 } = {}) {
  return {
    hook: 'prompt-plug-hook',
    phase: 'check',
    task: { id: 1, text: 't' },
    goal: { key: 'task:t:1', durationSec, elapsedSec, remainingSec: Math.max(0, durationSec - elapsedSec), overtimeSec: 0, reached },
    check: { summary, at: '', count: history.length + 1, history },
    evidence: { head: commits ? 'abc1234' : '', commits: Array.from({ length: commits }, () => ({ sha: 'x', short: 'x', at: '', subject: 's' })), changedFiles: Array.from({ length: changed }, () => 'a.ts') },
  };
}

test('migrateStorage：建表幂等，版本号推进', () => {
  const db = memDb();
  assert.equal(migrateStorage(db, 0), STORAGE_VERSION);
  assert.equal(migrateStorage(db, STORAGE_VERSION), STORAGE_VERSION);
  const tables = db.all("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'plugin_router%'").map((r) => r.name);
  assert.deepEqual(tables.sort(), ['plugin_router_decisions', 'plugin_router_nodes', 'plugin_router_settings']);
});

test('decisionNodes：无库内节点 → 出厂默认（不写盘）', () => {
  const db = freshDb();
  const { nodes, source } = decisionNodes(db, 'r1');
  assert.equal(source, 'default');
  assert.equal(nodes.length, DEFAULT_NODES.length);
  assert.equal(listNodes(db, 'r1').length, 0, '决策是读路径，不能往库里灌默认节点');
});

test('decisionNodes：本仓库节点优先，全局兜底，全禁用 = 显式关闭', () => {
  const db = freshDb();
  saveNode(db, '', { key: 'global_only', label: '全局', kind: 'external' });
  assert.equal(decisionNodes(db, 'r2').source, 'global');
  assert.deepEqual(decisionNodes(db, 'r2').nodes.map((n) => n.key), ['global_only']);

  saveNode(db, 'r2', { key: 'own', label: '自己的', kind: 'internal' });
  assert.equal(decisionNodes(db, 'r2').source, 'db');
  assert.deepEqual(decisionNodes(db, 'r2').nodes.map((n) => n.key), ['own']);

  const own = listNodes(db, 'r2')[0];
  saveNode(db, 'r2', { id: own.id, key: 'own', label: '自己的', enabled: false });
  const off = decisionNodes(db, 'r2');
  assert.equal(off.nodes.length, 0, '有行但全禁用 = 用户显式关闭，不回落默认也不回落全局');
});

test('saveNode：key 校验 / 重复 key / 更新 / 删除', () => {
  const db = freshDb();
  assert.throws(() => saveNode(db, 'r', { key: 'Bad Key', label: 'x' }), /节点 key/);
  assert.throws(() => saveNode(db, 'r', { key: 'ok', label: '' }), /名称/);

  const a = saveNode(db, 'r', { key: 'a', label: 'A' });
  assert.equal(a.id > 0, true);
  assert.throws(() => saveNode(db, 'r', { key: 'a', label: 'A2' }), /已存在/);

  const updated = saveNode(db, 'r', { id: a.id, key: 'a', label: 'A2', kind: 'consolidate', forbid: '禁A\n禁B' });
  assert.equal(updated.label, 'A2');
  assert.equal(updated.kind, 'consolidate');
  assert.deepEqual(updated.forbid, ['禁A', '禁B']);

  assert.equal(deleteNode(db, 'r', a.id), true);
  assert.equal(deleteNode(db, 'r', a.id), false);
  assert.equal(listNodes(db, 'r').length, 0);
});

test('nodesForUi：没有行时给默认占位；seedDefaultNodes 只补缺失', () => {
  const db = freshDb();
  assert.equal(nodesForUi(db, 'r').source, 'default');
  const seeded = seedDefaultNodes(db, 'r');
  assert.equal(seeded.added, DEFAULT_NODES.length);
  assert.equal(nodesForUi(db, 'r').source, 'db');
  assert.equal(seedDefaultNodes(db, 'r').added, 0, '第二次不重复补');

  const first = listNodes(db, 'r')[0];
  saveNode(db, 'r', { id: first.id, key: first.key, label: '用户改过' });
  seedDefaultNodes(db, 'r');
  assert.equal(listNodes(db, 'r').find((n) => n.key === first.key).label, '用户改过', '不覆盖用户改过的节点');
});

test('saveNode：节点数上限', () => {
  const db = freshDb();
  for (let i = 0; i < MAX_NODES; i += 1) saveNode(db, 'r', { key: `n${i}`, label: `N${i}` });
  assert.throws(() => saveNode(db, 'r', { key: 'overflow', label: 'x' }), /最多/);
});

test('ruleDecision：最近两轮都在自测 → 强制切外部节点，且避开上一轮', () => {
  const db = freshDb();
  const nodes = decisionNodes(db, 'r').nodes;
  const history = [
    { at: '', elapsedSec: 60, remainingSec: 3540, overtimeSec: 0, reached: false, summary: '补了单测，tsc 全绿' },
    { at: '', elapsedSec: 120, remainingSec: 3480, overtimeSec: 0, reached: false, summary: '又补了两个用例，eslint 全绿' },
  ];
  const d = ruleDecision(eventOf({ summary: 'smoke 回归全绿', history }), nodes, 'web_research');
  const external = new Set(['web_research', 'browser_walkthrough', 'real_data_probe', 'independent_review']);
  assert.equal(external.has(d.route), true);
  assert.notEqual(d.route, 'web_research');
  assert.match(d.prompt, /本轮路由/);
  assert.match(d.prompt, /本轮禁止/);
});

test('ruleDecision：到点选收口节点；无提交且过半也走外部', () => {
  const db = freshDb();
  const nodes = decisionNodes(db, 'r').nodes;
  const reached = ruleDecision(eventOf({ reached: true, elapsedSec: 3600 }), nodes, null);
  assert.equal(reached.route, 'consolidate');

  const noCommits = ruleDecision(eventOf({ summary: '实现完了', elapsedSec: 2000, durationSec: 3600 }), nodes, null);
  assert.equal(noCommits.route, 'independent_review');

  const withCommits = ruleDecision(eventOf({ summary: '实现完了', elapsedSec: 2000, durationSec: 3600, commits: 2, changed: 3 }), nodes, 'perf_bench');
  assert.notEqual(withCommits.route, 'perf_bench', '轮转避开上一轮');
});

test('ruleDecision：节点全禁用 → null（不编造节点，尊重显式关闭）', () => {
  const db = freshDb();
  const nodes = decisionNodes(db, 'r').nodes;
  const only = nodes.map((n) => ({ ...n, enabled: false }));
  assert.equal(ruleDecision(eventOf({ summary: 'x' }), only, null), null);
  assert.equal(ruleDecision(eventOf({ summary: 'x' }), [], null), null);
});

test('migrateStorage：v1（旧 settings 形状）→ v2 补列 + 建节点表', () => {
  // 真实库的 router 插件在本次改动前就停在 v1：先手工建出 v1 的两张表，再按 fromVersion=1 迁移。
  const db = memDb();
  db.exec(
    `CREATE TABLE plugin_router_settings (
       id INTEGER PRIMARY KEY CHECK (id = 1),
       model_url TEXT NOT NULL DEFAULT '',
       timeout_ms INTEGER NOT NULL DEFAULT 3000,
       updated_at INTEGER NOT NULL
     )`,
  );
  db.exec(
    `CREATE TABLE plugin_router_decisions (
       id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, at INTEGER NOT NULL,
       check_count INTEGER NOT NULL DEFAULT 0, route TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
       source TEXT NOT NULL DEFAULT 'rule', directive TEXT NOT NULL DEFAULT '', forbid TEXT NOT NULL DEFAULT '[]',
       prompt TEXT NOT NULL DEFAULT '', evidence_head TEXT NOT NULL DEFAULT '', evidence_changed INTEGER NOT NULL DEFAULT 0
     )`,
  );
  db.run("INSERT INTO plugin_router_settings (id, model_url, timeout_ms, updated_at) VALUES (1, 'http://old/endpoint', 2000, 1)");

  assert.equal(migrateStorage(db, 1), STORAGE_VERSION);
  const cols = db.all("SELECT name FROM pragma_table_info('plugin_router_settings')").map((r) => r.name);
  for (const c of ['strategy', 'base_url', 'model', 'api_key']) assert.equal(cols.includes(c), true, `缺列 ${c}`);

  // 旧的 model_url 回填到 base_url，其余走默认
  const s = db.get('SELECT * FROM plugin_router_settings WHERE id = 1');
  assert.equal(s.base_url, 'http://old/endpoint');
  assert.equal(s.strategy, 'rule');
  assert.equal(s.api_key, '');

  saveNode(db, 'r', { key: 'after_migrate', label: '迁移后可写节点' });
  assert.equal(listNodes(db, 'r').length, 1);
});

test('storage v3：决策流水存完整上下文 / 结果回写 / 最近日志 / 统计', async () => {
  const {
    appendDecision,
    lastDecision,
    listDecisions,
    listRecentDecisions,
    updateDecisionOutcome,
    decisionStats,
  } = await import('../../packages/plugin-router/src/server/storage.ts');
  const db = freshDb();
  const contextJson = JSON.stringify({
    phase: 'check',
    task: { id: 7, text: 't' },
    goal: { durationSec: 3600, elapsedSec: 600, reached: false },
    check: { summary: '补了单测', count: 1, history: [] },
    evidence: { head: 'abc', commits: [], changedFiles: ['a.ts'] },
  });
  const id = appendDecision(db, {
    taskId: 7,
    at: 1000,
    checkCount: 1,
    route: 'web_research',
    reason: '最近两轮都在自测',
    source: 'rule',
    directive: 'd',
    forbid: ['f'],
    prompt: 'p',
    evidenceHead: 'abc',
    evidenceChanged: 1,
    repoKey: 'r1',
    topicKey: 'tk',
    taskText: 't',
    strategy: 'rule',
    nodesSource: 'default',
    candidates: ['web_research', 'perf_bench'],
    contextJson,
    latencyMs: 0,
    modelError: '',
  });
  assert.ok(id > 0, 'appendDecision 返回新行 id');

  const row = lastDecision(db, 7);
  assert.equal(row.id, id);
  assert.equal(row.route, 'web_research');
  assert.equal(row.repoKey, 'r1');
  assert.deepEqual(row.candidates, ['web_research', 'perf_bench']);
  assert.equal(row.contextJson, contextJson);
  assert.equal(row.outcomeJson, '', '初次写入 outcome 为空');

  updateDecisionOutcome(db, id, JSON.stringify({ progressed: true, nextSummary: '有新提交' }));
  assert.match(lastDecision(db, 7).outcomeJson, /"progressed":true/);
  assert.equal(listDecisions(db, 7, 10).length, 1);

  // 第二条决策（模型失败回落）
  appendDecision(db, {
    taskId: 7,
    at: 2000,
    checkCount: 2,
    route: 'perf_bench',
    reason: '轮转',
    source: 'rule',
    directive: 'd2',
    forbid: [],
    prompt: 'p2',
    evidenceHead: 'def',
    evidenceChanged: 2,
    repoKey: 'r1',
    topicKey: 'tk',
    taskText: 't',
    strategy: 'jev',
    nodesSource: 'default',
    candidates: ['web_research', 'perf_bench'],
    contextJson: '{}',
    latencyMs: 321,
    modelError: 'http 500',
  });

  const recent = listRecentDecisions(db, 10, 'r1');
  assert.equal(recent.length, 2);
  assert.equal(recent[0].route, 'perf_bench', '按时间倒序');
  assert.equal(recent[0].latencyMs, 321);
  assert.equal(recent[0].modelError, 'http 500');
  assert.equal(listRecentDecisions(db, 10, 'other-repo').length, 0, '按仓库过滤');

  const stats = decisionStats(db, 'r1');
  assert.equal(stats.total, 2);
  assert.equal(stats.modelErrors, 1);
  assert.equal(stats.withOutcome, 1);
  assert.equal(stats.outcomeImproved, 1);
  assert.deepEqual(stats.byRoute.map((r) => r.route).sort(), ['perf_bench', 'web_research']);
});

test('migrateStorage：v2 → v3 补决策上下文列（老行仍可读）', async () => {
  const { appendDecision, lastDecision } = await import('../../packages/plugin-router/src/server/storage.ts');
  const db = memDb();
  // 手工造一个 v2 库（只有 v2 的 decisions 列）
  db.exec(
    `CREATE TABLE plugin_router_settings (
       id INTEGER PRIMARY KEY CHECK (id = 1), model_url TEXT NOT NULL DEFAULT '',
       timeout_ms INTEGER NOT NULL DEFAULT 3000, strategy TEXT NOT NULL DEFAULT 'rule',
       base_url TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
       api_key TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL
     )`,
  );
  db.exec(
    `CREATE TABLE plugin_router_decisions (
       id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, at INTEGER NOT NULL,
       check_count INTEGER NOT NULL DEFAULT 0, route TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
       source TEXT NOT NULL DEFAULT 'rule', directive TEXT NOT NULL DEFAULT '', forbid TEXT NOT NULL DEFAULT '[]',
       prompt TEXT NOT NULL DEFAULT '', evidence_head TEXT NOT NULL DEFAULT '', evidence_changed INTEGER NOT NULL DEFAULT 0
     )`,
  );
  db.run(
    `INSERT INTO plugin_router_decisions (task_id, at, check_count, route, reason, source)
     VALUES (1, 10, 1, 'old_route', 'old', 'rule')`,
  );
  assert.equal(migrateStorage(db, 2), STORAGE_VERSION);
  const cols = db.all("SELECT name FROM pragma_table_info('plugin_router_decisions')").map((r) => r.name);
  for (const c of ['context_json', 'outcome_json', 'latency_ms', 'model_error', 'candidates', 'repo_key', 'strategy']) {
    assert.equal(cols.includes(c), true, `缺列 ${c}`);
  }
  const old = lastDecision(db, 1);
  assert.equal(old.route, 'old_route');
  assert.equal(old.contextJson, '{}');
  assert.equal(old.outcomeJson, '');
  assert.deepEqual(old.candidates, []);

  appendDecision(db, {
    taskId: 1, at: 20, checkCount: 2, route: 'new_route', reason: 'r', source: 'rule',
    directive: '', forbid: [], prompt: '', evidenceHead: '', evidenceChanged: 0,
    repoKey: '', topicKey: '', taskText: '', strategy: 'rule', nodesSource: 'default',
    candidates: [], contextJson: '{}', latencyMs: 0, modelError: '',
  });
  assert.equal(lastDecision(db, 1).route, 'new_route');
});

test('instructionsOf：只给原始任务 / 之前的反馈历史 / 本轮反馈（不带证据 HEAD 等无用字段）', async () => {
  const { instructionsOf } = await import('../../packages/plugin-router/src/server/route.ts');
  const ev = {
    hook: 'prompt-plug-hook',
    phase: 'check',
    task: { id: 1, text: '改登录页' },
    goal: { key: 'task:t:1', durationSec: 3600, elapsedSec: 600, remainingSec: 3000, overtimeSec: 0, reached: false },
    check: { summary: '本轮：补了单测', at: '', count: 3, history: [{ summary: '第1轮：读了入口' }, { summary: '第2轮：补了用例' }] },
    evidence: { head: 'deadbeef', commits: [{ sha: 'x', short: 'x', at: '', subject: 's' }], changedFiles: ['a.ts'] },
  };
  const text = instructionsOf(ev);
  assert.match(text, /改登录页/, '原始任务');
  assert.match(text, /第1轮：读了入口/);
  assert.match(text, /第2轮：补了用例/);
  assert.match(text, /本轮：补了单测/);
  assert.doesNotMatch(text, /deadbeef|HEAD|提交数/, '不再带证据结构化字段');
  const reached = instructionsOf({ ...ev, goal: { ...ev.goal, reached: true } });
  assert.match(reached, /已到点/);
});

test('probeModel：jev / openai 连通性（本地 mock http，不碰真实服务）', async () => {
  const { createServer } = await import('node:http');
  const seen = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
    });
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization || '', body });
      if (req.url === '/v1/systemone') {
        if (req.headers.authorization !== 'Bearer k1') {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'bad key' }));
          return;
        }
        // 真机口径：choice 题至少要 2 个 criteria 选项，否则 422。
        const reqJson = JSON.parse(body || '{}');
        const crit = reqJson?.questions?.ping?.criteria || {};
        if (Object.keys(crit).length < 2) {
          res.writeHead(422, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Choice question needs criteria with at least 2 options.' } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ answers: { ping: { probabilities: { ok: 0.95, err: 0.05 } } } }));
        return;
      }
      if (req.url === '/chat/completions') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: '{"route":"x"}' } }] }));
        return;
      }
      res.writeHead(404);
      res.end('nope');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const jevOk = await probeModel({ strategy: 'jev', baseUrl: base, model: '', apiKey: 'k1', timeoutMs: 1500 });
    assert.equal(jevOk.ok, true, JSON.stringify(jevOk));
    assert.ok(jevOk.latencyMs >= 0);
    assert.ok(seen[0].body.includes('jev-small'), 'jev 默认模型进请求体');
    assert.ok(
      Object.keys(JSON.parse(seen[0].body).questions.ping.criteria).length >= 2,
      'jev choice 题至少 2 个 criteria（1 个会被 422）',
    );
    const badKey = await probeModel({ strategy: 'jev', baseUrl: base, model: 'm', apiKey: 'nope', timeoutMs: 1500 });
    assert.equal(badKey.ok, false);
    assert.match(badKey.error, /http 401/);
    const noKey = await probeModel({ strategy: 'jev', baseUrl: base, model: '', apiKey: '', timeoutMs: 1500 });
    assert.equal(noKey.ok, false);
    assert.match(noKey.error, /missing apiKey/);
    const openaiOk = await probeModel({ strategy: 'openai', baseUrl: base, model: 'gpt-x', apiKey: '', timeoutMs: 1500 });
    assert.equal(openaiOk.ok, true, JSON.stringify(openaiOk));
    const rule = await probeModel({ strategy: 'rule', baseUrl: '', model: '', apiKey: '', timeoutMs: 1000 });
    assert.equal(rule.ok, false);
    assert.match(rule.error, /规则/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

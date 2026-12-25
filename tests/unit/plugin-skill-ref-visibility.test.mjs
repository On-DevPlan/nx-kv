// skill-ref 显示控制：只管配置目录（hub）里的技能；隐藏只影响 dock 预览列表，搜索/候选仍覆盖全部技能池。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestStore } from '../support/test-store.mjs';

function writeSkill(root, name, desc) {
  const dir = join(root, '.claude', 'skills', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: "${name}"\ndescription: "${desc}"\n---\n`, 'utf8');
  return dir;
}

test('skill-ref 显示控制：只列 hub 技能、仓库级不动、候选全量、绑定交付不受影响', async () => {
  const s = await createTestStore();
  const repoDir = mkdtempSync(join(tmpdir(), 'nxkv-skillvis-repo-'));
  const hubDir = mkdtempSync(join(tmpdir(), 'nxkv-skillvis-hub-'));
  try {
    writeSkill(repoDir, 'alpha', '仓库技能甲');
    writeSkill(repoDir, 'beta', '仓库技能乙');
    writeSkill(hubDir, 'gamma', 'hub 技能丙');
    writeSkill(hubDir, 'delta', 'hub 技能丁');

    const host = await import('../../src/modules/plugin/host.ts');
    await host.callRpc('skill-ref', 'setSettings', { extraDirs: [hubDir] });

    // 设置页显示控制只列 hub（额外目录）里的技能，不列仓库级技能。
    const catalog = await host.callRpc('skill-ref', 'skillCatalog');
    assert.deepEqual(catalog.skills.map((x) => x.name).sort(), ['delta', 'gamma']);
    assert.ok(catalog.skills.every((x) => x.source === 'config' && x.hidden === false), '默认全部开启');
    const gamma = catalog.skills.find((x) => x.name === 'gamma');

    // 隐藏 gamma：目录里标记 hidden，delta 保持可见。
    const saved = await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: [gamma.id, 'skill:dup', gamma.id] });
    assert.deepEqual(saved.ids, [gamma.id]);
    assert.deepEqual((await host.callRpc('skill-ref', 'skillsHiddenGet')).ids, [gamma.id]);
    const after = await host.callRpc('skill-ref', 'skillCatalog');
    assert.equal(after.skills.find((x) => x.id === gamma.id).hidden, true);
    assert.equal(after.skills.find((x) => x.name === 'delta').hidden, false);

    // 候选接口仍返回全量技能（仓库 + hub），只在 meta.hidden 标出被隐藏的 hub 技能。
    const { listCandidates } = await import('../../src/modules/plugin/candidates.ts');
    const found = await listCandidates({ pluginId: 'skill-ref', cwd: repoDir });
    assert.deepEqual(found.candidates.map((c) => c.label).sort(), ['alpha', 'beta', 'delta', 'gamma']);
    assert.equal(found.candidates.find((c) => c.label === 'gamma').meta.hidden, true);
    assert.ok(found.candidates.filter((c) => c.meta.source === 'repo').every((c) => c.meta.hidden === false));
    assert.equal(found.candidates.find((c) => c.label === 'delta').meta.hidden, false);

    // 即使隐藏列表里混进仓库技能 id，仓库级技能也不受全局显示控制影响。
    const alphaId = found.candidates.find((c) => c.label === 'alpha').id;
    await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: [alphaId, gamma.id] });
    const mixed = await listCandidates({ pluginId: 'skill-ref', cwd: repoDir, q: 'alpha' });
    assert.equal(mixed.candidates.find((c) => c.label === 'alpha').meta.hidden, false, '仓库级技能始终显示');

    // 隐藏不影响已绑定技能的交付（显示控制只管 UI 预览列表）。
    await host.callRpc('skill-ref', 'taskSkillsSave', { taskKey: '9', ids: [gamma.id] });
    const { collectGetTaskBlocks } = await import('../../src/modules/plugin/gettask.ts');
    const blocks = await collectGetTaskBlocks({ id: 9, text: '用技能', projectKey: 'local/x' }, { cwd: repoDir });
    const block = blocks.blocks.find((b) => b.pluginId === 'skill-ref');
    assert.ok(block, '隐藏技能仍会交付');
    assert.match(JSON.stringify(block.data), /gamma/);

    // 全部开启 → 清掉隐藏记录。
    const cleared = await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: [] });
    assert.deepEqual(cleared.ids, []);
    assert.deepEqual((await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: null })).ids, []);
    const back = await host.callRpc('skill-ref', 'skillCatalog');
    assert.ok(back.skills.every((x) => x.hidden === false));
  } finally {
    s.reset();
  }
});

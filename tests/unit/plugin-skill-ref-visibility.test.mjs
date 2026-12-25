// skill-ref 显示控制：隐藏只影响 dock 预览列表，搜索/候选仍覆盖全部技能池。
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

test('skill-ref 显示控制：隐藏技能进 hidden 标记，候选仍全量给出，绑定交付不受影响', async () => {
  const s = await createTestStore();
  const repoDir = mkdtempSync(join(tmpdir(), 'nxkv-skillvis-repo-'));
  const extraDir = mkdtempSync(join(tmpdir(), 'nxkv-skillvis-extra-'));
  try {
    writeSkill(repoDir, 'alpha', '技能甲');
    writeSkill(repoDir, 'beta', '技能乙');
    writeSkill(extraDir, 'gamma', '配置目录技能');

    const host = await import('../../src/modules/plugin/host.ts');
    await host.callRpc('skill-ref', 'setSettings', { extraDirs: [extraDir] });

    const catalog = await host.callRpc('skill-ref', 'skillCatalog', { repoRoots: [repoDir] });
    assert.deepEqual(catalog.skills.map((x) => x.name).sort(), ['alpha', 'beta', 'gamma']);
    assert.ok(catalog.skills.every((x) => x.hidden === false), '默认全部显示');
    const alpha = catalog.skills.find((x) => x.name === 'alpha');
    const beta = catalog.skills.find((x) => x.name === 'beta');

    // 隐藏 alpha：目录里标记 hidden，beta 保持可见。
    const saved = await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: [alpha.id, 'skill:dup', alpha.id] });
    assert.deepEqual(saved.ids, [alpha.id]);
    assert.deepEqual((await host.callRpc('skill-ref', 'skillsHiddenGet')).ids, [alpha.id]);
    const after = await host.callRpc('skill-ref', 'skillCatalog', { repoRoots: [repoDir] });
    assert.equal(after.skills.find((x) => x.id === alpha.id).hidden, true);
    assert.equal(after.skills.find((x) => x.id === beta.id).hidden, false);

    // 候选接口仍返回全量技能（供 dock 搜索），只在 meta.hidden 标出隐藏。
    const { listCandidates } = await import('../../src/modules/plugin/candidates.ts');
    const found = await listCandidates({ pluginId: 'skill-ref', cwd: repoDir });
    assert.equal(found.candidates.length, 3, '候选不因隐藏而减少');
    assert.equal(found.candidates.find((c) => c.id === alpha.id).meta.hidden, true);
    assert.equal(found.candidates.find((c) => c.id === beta.id).meta.hidden, false);

    // 隐藏不影响已绑定技能的交付（显示控制只管 UI 预览列表）。
    await host.callRpc('skill-ref', 'taskSkillsSave', { taskKey: '9', ids: [alpha.id] });
    const { collectGetTaskBlocks } = await import('../../src/modules/plugin/gettask.ts');
    const blocks = await collectGetTaskBlocks({ id: 9, text: '用技能', projectKey: 'local/x' }, { cwd: repoDir });
    const block = blocks.blocks.find((b) => b.pluginId === 'skill-ref');
    assert.ok(block, '隐藏技能仍会交付');
    assert.match(JSON.stringify(block.data), /alpha/);

    // 全部显示 → 清掉隐藏记录。
    const cleared = await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: [] });
    assert.deepEqual(cleared.ids, []);
    assert.deepEqual((await host.callRpc('skill-ref', 'skillsHiddenSave', { ids: null })).ids, []);
    const back = await host.callRpc('skill-ref', 'skillCatalog', { repoRoots: [repoDir] });
    assert.ok(back.skills.every((x) => x.hidden === false));
  } finally {
    s.reset();
  }
});

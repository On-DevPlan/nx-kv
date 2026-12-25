// 技能引用设置页（左下角侧栏条目）：配置额外技能目录（hub）+ 全局技能的显示控制。
//
// 仓库根 .claude/skills 始终生效；这里追加的目录会一并进入扫描候选。
// 显示控制只覆盖已配置目录（hub）里的技能，仓库级技能不在此列；
// 隐藏只影响任务编辑页 dock 的预览列表，dock 搜索仍覆盖整个技能池。
import { useEffect, useMemo, useState } from 'react';
import type { PluginClientApi } from '@nx-kv/plugin-sdk/client';

interface Settings {
  extraDirs: string[];
}

interface SkillRow {
  id: string;
  name: string;
  description: string;
  dir: string;
  skillFile: string;
  root: string;
  source: 'repo' | 'cwd' | 'config';
  dirName: string;
  hidden: boolean;
}

const DEFAULTS: Settings = { extraDirs: [] };
const SOURCE_LABEL: Record<string, string> = { repo: '仓库', cwd: '工作目录', config: '配置目录' };

function msgOf(e: unknown): string {
  return String((e as Error)?.message || e);
}

export default function SkillRefSettingsPage({ api }: { api: PluginClientApi }) {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [draftDir, setDraftDir] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [catLoading, setCatLoading] = useState(true);
  const [catError, setCatError] = useState('');
  const [hiddenBusy, setHiddenBusy] = useState('');
  const [skillQuery, setSkillQuery] = useState('');
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('nxkv.skillRefDisplayCollapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((cur) => {
      const next = !cur;
      try {
        localStorage.setItem('nxkv.skillRefDisplayCollapsed', next ? '1' : '0');
      } catch {
        /* 隐私模式 / 无 localStorage 时只在本页生效 */
      }
      return next;
    });
  };

  const loadCatalog = async () => {
    setCatLoading(true);
    setCatError('');
    try {
      const catalog = await api.rpc<{ skills?: SkillRow[] }>('skillCatalog');
      setSkills(Array.isArray(catalog?.skills) ? catalog.skills : []);
    } catch (e) {
      setCatError(msgOf(e));
    } finally {
      setCatLoading(false);
    }
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const loaded = await api.rpc<Partial<Settings>>('getSettings');
      setSettings({
        extraDirs: Array.isArray(loaded?.extraDirs) ? loaded.extraDirs : [],
      });
      void loadCatalog();
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addDir = () => {
    const dir = draftDir.trim();
    if (!dir) return;
    setSettings((cur) =>
      cur.extraDirs.includes(dir) ? cur : { extraDirs: [...cur.extraDirs, dir] },
    );
    setDraftDir('');
  };

  const removeDir = (dir: string) => {
    setSettings((cur) => ({ extraDirs: cur.extraDirs.filter((x) => x !== dir) }));
  };

  const save = async () => {
    setBusy(true);
    try {
      const saved = await api.rpc<Partial<Settings>>('setSettings', settings);
      setSettings({
        extraDirs: Array.isArray(saved?.extraDirs) ? saved.extraDirs : settings.extraDirs,
      });
      await loadCatalog();
      api.toast('技能目录已保存');
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setBusy(false);
    }
  };

  const saveHidden = async (ids: string[]) => {
    const saved = await api.rpc<{ ids?: string[] }>('skillsHiddenSave', { ids });
    const hidden = new Set(Array.isArray(saved?.ids) ? saved.ids : ids);
    setSkills((cur) => cur.map((row) => ({ ...row, hidden: hidden.has(row.id) })));
  };

  const toggleSkill = async (row: SkillRow) => {
    if (hiddenBusy) return;
    setHiddenBusy(row.id);
    const next = new Set(skills.filter((s) => s.hidden).map((s) => s.id));
    if (next.has(row.id)) next.delete(row.id);
    else next.add(row.id);
    try {
      await saveHidden([...next]);
      api.toast(row.hidden ? `已显示「${row.name}」` : `已隐藏「${row.name}」`);
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setHiddenBusy('');
    }
  };

  const setAllHidden = async (allHidden: boolean) => {
    if (hiddenBusy) return;
    setHiddenBusy('*');
    try {
      await saveHidden(allHidden ? skills.map((s) => s.id) : []);
      api.toast(allHidden ? '已全部关闭' : '已全部开启');
    } catch (e) {
      api.toast(msgOf(e));
    } finally {
      setHiddenBusy('');
    }
  };

  const hiddenCount = skills.filter((s) => s.hidden).length;
  const filteredSkills = useMemo(() => {
    const needle = skillQuery.trim().toLowerCase();
    if (!needle) return skills;
    return skills.filter((row) =>
      [row.name, row.description, row.skillFile, row.dirName, row.root, row.dir]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [skills, skillQuery]);

  return (
    <div className="rp-page skr-page skr-settings">
      <div className="page-head">
        <div className="title-block">
          <h2><span className="plug-h2-ico">{api.renderIcon?.('star', 18)}</span>技能引用设置</h2>
          <p className="muted skr-sub">
            仓库根的 <code>.claude/skills</code> 始终会被扫描；这里可以追加其他目录，让它们也进入技能候选。
          </p>
        </div>
        <div className="acts">
          <button type="button" className="btn ghost sm" disabled={busy || loading} onClick={() => void load()}>
            刷新
          </button>
          <button type="button" className="btn primary sm" disabled={busy || loading} onClick={() => void save()}>
            保存
          </button>
        </div>
      </div>

      {loading ? <div className="muted" style={{ padding: 12 }}>读取设置…</div> : null}
      {error ? (
        <div className="skr-error">
          <span>读取失败：{error}</span>
          <button type="button" className="btn ghost sm" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : null}

      {!loading && !error ? (
        <>
          <div className="skr-section">
            <div className="skr-section-head">
              <b>全局技能显示控制（{skills.length}）</b>
              <span className="muted">
                只控制已配置技能目录（hub）里的技能；仓库级 .claude/skills 不在此列，默认显示在任务 dock 预览列表
              </span>
              <span className="skr-spacer" />
              {collapsed ? (
                <span className="skr-skill-count">
                  已隐藏 {hiddenCount} / {skills.length}
                </span>
              ) : null}
              <button
                type="button"
                className="btn ghost sm"
                aria-expanded={!collapsed}
                title={collapsed ? '展开技能显示控制列表' : '收起技能显示控制列表'}
                onClick={toggleCollapsed}
              >
                {collapsed ? '展开' : '收起'}
              </button>
            </div>
            {collapsed ? null : (
              <>
                <div className="skr-skill-toolbar">
                  <input
                    className="skr-dir-input skr-skill-filter"
                    value={skillQuery}
                    placeholder="筛选技能：名称 / 说明 / 路径"
                    onChange={(e) => setSkillQuery(e.target.value)}
                  />
                  {skillQuery ? (
                    <button type="button" className="btn ghost sm" onClick={() => setSkillQuery('')}>
                      清除
                    </button>
                  ) : null}
                  <span className="skr-skill-count">
                    当前 {filteredSkills.length} · 已隐藏 {hiddenCount}
                  </span>
                  <span className="skr-spacer" />
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={!!hiddenBusy || !hiddenCount}
                    onClick={() => void setAllHidden(false)}
                  >
                    全部开启
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={!!hiddenBusy || !skills.length || hiddenCount >= skills.length}
                    onClick={() => void setAllHidden(true)}
                  >
                    全部关闭
                  </button>
                </div>
                {catLoading ? <div className="skr-empty">扫描技能…</div> : null}
                {catError ? (
                  <div className="skr-error">
                    <span>读取技能失败：{catError}</span>
                    <button type="button" className="btn ghost sm" onClick={() => void loadCatalog()}>
                      重试
                    </button>
                  </div>
                ) : null}
                {!catLoading && !catError ? (
                  <div className="skr-skill-list">
                    {skills.length === 0 ? (
                      <div className="skr-empty">
                        还没有配置技能目录（hub）：在下面「额外技能目录」里添加一个目录后，这里会列出其中的技能。
                      </div>
                    ) : filteredSkills.length === 0 ? (
                      <div className="skr-empty">没有匹配「{skillQuery}」的技能。</div>
                    ) : (
                      filteredSkills.map((row) => (
                        <div className={'skr-skill-row' + (row.hidden ? ' is-off' : '')} key={row.id}>
                          <div className="skr-skill-main">
                            <div className="skr-title">
                              <b>{row.name}</b>
                              <span className={`skr-badge ${row.source || ''}`}>
                                {SOURCE_LABEL[row.source] || row.source || '技能'}
                              </span>
                              {row.hidden ? <span className="skr-hidden-tag">已隐藏</span> : null}
                              {row.dirName && row.dirName !== row.name ? (
                                <span className="skr-dirname">{row.dirName}</span>
                              ) : null}
                            </div>
                            {row.description ? <span className="skr-desc">{row.description}</span> : null}
                            <span className="skr-path mono" title={row.skillFile}>
                              {row.skillFile}
                            </span>
                          </div>
                          <button
                            type="button"
                            className={`btn ${row.hidden ? 'primary' : 'ghost'} sm`}
                            disabled={!!hiddenBusy}
                            onClick={() => void toggleSkill(row)}
                          >
                            {hiddenBusy === row.id ? '保存…' : row.hidden ? '显示' : '隐藏'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div className="skr-section">
            <div className="skr-section-head">
              <b>额外技能目录 / hub（{settings.extraDirs.length}）</b>
              <span className="muted">绝对路径；目录 / .claude 目录 / 单个技能目录都识别</span>
            </div>
            <div className="skr-dir-list">
              {settings.extraDirs.length === 0 ? (
                <div className="skr-empty">还没有额外目录。仓库根的 .claude/skills 仍在扫描。</div>
              ) : (
                settings.extraDirs.map((dir) => (
                  <div className="skr-dir-row" key={dir}>
                    <code className="skr-dir-path mono">{dir}</code>
                    <button type="button" className="btn ghost sm" onClick={() => removeDir(dir)}>
                      移除
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="skr-dir-add">
              <input
                className="skr-dir-input"
                value={draftDir}
                placeholder="例如 D:\my-skills 或 D:\other-repo\.claude"
                onChange={(e) => setDraftDir(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addDir();
                  }
                }}
              />
              <button type="button" className="btn ghost sm" disabled={!draftDir.trim()} onClick={addDir}>
                添加
              </button>
            </div>
          </div>

          <div className="skr-section">
            <div className="skr-section-head">
              <b>扫描规则</b>
            </div>
            <ul className="skr-rules">
              <li>
                仓库任务：读取任务所属仓库根的 <code>.claude/skills</code>；组任务按任务落库的仓库解析，任务在哪个
                repo 执行就加载哪个。
              </li>
              <li>
                每个技能目录需包含 <code>SKILL.md</code>；名称与说明默认读 frontmatter 的{' '}
                <code>name</code> / <code>description</code>。
              </li>
              <li>选中的技能按任务号绑定；领取任务时会渲染成插件提示词区块，要求 agent 强制加载。</li>
              <li>全局显示控制只管 hub 目录里的技能；隐藏后只从 dock 预览列表拿掉，搜索与绑定交付不受影响。</li>
            </ul>
          </div>
        </>
      ) : null}
    </div>
  );
}

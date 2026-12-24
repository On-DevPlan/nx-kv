#!/usr/bin/env node
// dev-nxkv skill 的「SOP 形态」门禁。
//
// 背景（#201/#202）：这个 skill 曾写成 2735 行的知识库——96% 的篇幅不含可执行动作，
// 里面还留着 auth / todo 两个早已删除的模块，agent 照着调必失败。用户要求
// 「每一条都必须是动作 SOP」。光靠一次重写守不住：下一个人加一篇纯知识文档，
// 三周后又回到原点。所以把「形态」写成机器检查。
//
// 检查四件事：
//   1. SKILL.md 的路由表 ↔ references/ 里的文件一一对应（不许有孤儿，也不许指向不存在的文件）；
//      文件名必须是「<序列><两位序号>-<动作>.md」，序列 ∈ A 标准 SOP / B 相关知识，
//      且 A、B 各至少一条——A 是任务的第一跳（照着做），B 是被引用的知识（查）。
//      （历史：曾按架构层 A/B/C/D 拆、再改按需求原型 R + 原语 P，
//      2026-11-15 统一为 A=SOP / B=知识：SOP 是动作，知识是可查的表 + grep 关键字。）
//   2. A 序列必须是可执行 SOP：含四段骨架 ① 前置 / ② 动作 / ③ 自检 / ④ 失败分支；
//      B 序列是知识：至少一张表（可查）+ 至少一条 grep / 命令线索（能找到它）。
//      两者都禁止「贴大段代码当知识」——那是抄代码，不是记路。
//   3. 正文里出现的 src|tests|scripts|assets|docs|plan|bin|packages|contract 路径必须存在；
//      `node bin/kv.mjs <cmd>` 按完整命令路径解析（含三段命令，不把参数词当命令）
//
// 用法：node scripts/check-skill-sop.mjs        （pnpm lint 的一部分）
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = '.claude/skills/dev-nxkv';
const REF_DIR = path.join(ROOT, 'references');
const TICK = String.fromCharCode(96);
const PATH_PREFIXES = 'src|tests|scripts|assets|docs|plan|bin|packages|contract';
const PLATFORM = ['serve', 'help', 'version'];

const errors = [];

if (!existsSync(ROOT)) {
  console.log('[check-skill-sop] 跳过：没有 ' + ROOT);
  process.exit(0);
}

const refFiles = readdirSync(REF_DIR).filter((f) => f.endsWith('.md')).sort();
const skillPath = path.join(ROOT, 'SKILL.md');
const skill = readFileSync(skillPath, 'utf8');

// 1. 路由 ↔ 文件
//    文件名固定「<序列><两位序号>-<动作>.md」：A 标准 SOP / B 相关知识。
const NAME_RE = /^([AB])(\d{2})-([^/\\]+)\.md$/;
const routed = [...skill.matchAll(/`([AB]\d{2}-[^`]+\.md)`/g)].map((m) => m[1]);
for (const r of routed) {
  if (!refFiles.includes(r)) errors.push(`SKILL.md 路由指向不存在的文件：${r}`);
}
for (const f of refFiles) {
  if (!routed.includes(f)) errors.push(`references/${f} 未被 SKILL.md 路由（孤儿文件）`);
  if (!NAME_RE.test(f)) errors.push(`references/${f} 命名不合序列约定（应为 <A|B><两位序号>-<动作>.md）`);
}

// 序列不能是装饰：A（SOP 入口）与 B（知识）各至少一条。
for (const seq of ['A', 'B']) {
  if (!refFiles.some((f) => f.startsWith(seq))) {
    errors.push(`序列 ${seq} 一条都没有（A 标准 SOP / B 相关知识 必须各有覆盖）`);
  }
}

// 2. 形态：A 序列要可执行 SOP 的四段骨架；B 序列要是「可查的知识」
//    （至少一张表 + 至少一条能定位到代码的 grep / 命令线索）。
const SECTIONS = [
  { key: '前置', re: /^##\s*①[^\n]*前置/m },
  // 「动作」允许排在 ② 或 ③（有的 SOP 把「只读查询」「选一条链」放在动作之前）
  { key: '动作', re: /^##\s*[②③][^\n]*(动作|判定)/m },
  { key: '自检', re: /^##\s*[^\n]*自检/m },
  { key: '失败分支', re: /^##\s*[^\n]*失败分支/m },
];

// 知识篇的最低要求：一张表（|…|）+ 一条 grep/命令线索
const KNOWLEDGE_TABLE = /^\|.*\|$/m;
const KNOWLEDGE_CLUE = /^\s*(node |pnpm |npx |curl |grep |ls |cat |sed |Copy-Item|\$env:)/m;

const contents = new Map();
for (const f of refFiles) {
  const t = readFileSync(path.join(REF_DIR, f), 'utf8');
  contents.set(f, t);
  const isSop = f.startsWith('A');
  if (isSop) {
    for (const s of SECTIONS) {
      if (!s.re.test(t)) errors.push(`references/${f} 缺少「${s.key}」小节（SOP 骨架不完整）`);
    }
    const cmds = t.split(/\r?\n/).filter((l) => /^\s*(node |pnpm |npx |curl |grep |ls |cat |sed |Copy-Item|\$env:)/.test(l)).length;
    if (cmds === 0) errors.push(`references/${f} 不含任何可执行命令（这是知识文档，不是 SOP）`);
  } else {
    if (!KNOWLEDGE_TABLE.test(t)) errors.push(`references/${f} 没有一张表（知识篇要可查，不是散文）`);
    if (!KNOWLEDGE_CLUE.test(t)) errors.push(`references/${f} 没有 grep / 命令线索（知识篇要能定位到代码）`);
  }
}

// 3. 路径与命令真实性
const all = [skill, ...[...contents.values()]].join('\n');

const checkedPaths = new Set();
const pathRe = new RegExp(TICK + `((?:${PATH_PREFIXES})/[A-Za-z0-9_./-]+)` + TICK, 'g');
for (const m of all.matchAll(pathRe)) {
  if (/[<>*]/.test(m[1])) continue; // 占位符，如 src/modules/<id>/
  const clean = m[1].replace(/\/+$/, '');
  if (!clean) continue;
  checkedPaths.add(clean);
  if (!existsSync(clean)) errors.push(`引用的路径不存在：${m[1]}`);
}

// 命令真实性：**静态解析** action 的 `cli:` 声明，不启动 runtime。
// （启动 runtime 会打开 SQLite；lint 阶段碰用户真实库是不可接受的副作用。）

/** 从一处 `cli:` 起抽出完整的方括号数组（支持 ['a','b'] 与 [['a','b'],['c','d']]）。 */
function cliArraysAt(text, at) {
  const start = text.indexOf('[', at);
  if (start < 0) return [];
  let depth = 0;
  let end = -1;
  for (let k = start; k < text.length; k++) {
    if (text[k] === '[') depth++;
    else if (text[k] === ']') {
      depth--;
      if (depth === 0) {
        end = k;
        break;
      }
    }
  }
  if (end < 0) return [];

  const out = [];
  let cur = [];
  let quote = '';
  let buf = '';
  for (let k = start + 1; k < end; k++) {
    const ch = text[k];
    if (quote) {
      if (ch === quote) {
        cur.push(buf);
        buf = '';
        quote = '';
      } else buf += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === ']') {
      if (cur.length) out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** 一个 action 可能有多个 `cli:` 声明；取到下一个 `@action(` 为止。 */
function cliPathsOf(text) {
  const out = [];
  let pos = 0;
  while ((pos = text.indexOf('cli:', pos)) >= 0) {
    const next = text.indexOf('@action(', pos + 4);
    const limit = next < 0 ? text.length : next;
    for (const words of cliArraysAt(text.slice(pos, limit), 0)) out.push(words);
    pos += 4;
  }
  return out;
}

const declared = new Set();
for (const mod of readdirSync('src/modules', { withFileTypes: true })) {
  if (!mod.isDirectory()) continue;
  const dir = path.join('src/modules', mod.name, 'actions');
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.ts') || f.startsWith('_')) continue;
    const text = readFileSync(path.join(dir, f), 'utf8');
    for (const words of cliPathsOf(text)) {
      const cmd = [];
      for (const w of words) {
        if (w.startsWith('-')) break; // 选项不是命令路径
        cmd.push(w);
      }
      if (cmd.length) declared.add(cmd.join(' '));
    }
  }
}
const known = new Set([...declared, ...PLATFORM]);

// 按行取完整命令路径（最长匹配），不把参数词当命令。
const checkedCmds = new Set();
for (const line of all.split(/\r?\n/)) {
  for (const m of line.matchAll(/node bin\/kv\.mjs([^\r\n|;&`]*)/g)) {
    const tokens = [];
    for (const w of m[1].trim().split(/\s+/)) {
      if (!/^[a-z0-9][a-z0-9:._-]*$/.test(w)) break;
      tokens.push(w);
    }
    if (!tokens.length) continue; // 占位符命令，如 node bin/kv.mjs <cmd>
    let matched = '';
    for (let n = tokens.length; n >= 1; n--) {
      const c = tokens.slice(0, n).join(' ');
      if (known.has(c)) {
        matched = c;
        break;
      }
    }
    if (matched) checkedCmds.add(matched);
    else errors.push(`命令不存在：nx-kv ${tokens.join(' ')}`);
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const scripts = new Set(Object.keys(pkg.scripts || {}));
// script 名允许数字（test:e2e / vitest 5 这类），别让字符类把名字截断
for (const m of all.matchAll(/pnpm (?:run )?([a-z0-9:]+)/g)) {
  if (['install', 'run'].includes(m[1])) continue;
  if (!scripts.has(m[1])) errors.push(`pnpm script 不存在：pnpm ${m[1]}`);
}

if (errors.length) {
  console.error('[check-skill-sop] 失败 ' + errors.length + ' 项：');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

const aCount = refFiles.filter((f) => f.startsWith('A')).length;
console.log(
  `[check-skill-sop] OK：${refFiles.length} 篇（A ${aCount} / B ${refFiles.length - aCount}）形态合规；` +
    `${checkedPaths.size} 处路径存在；${checkedCmds.size} 条命令可解析（对照 ${declared.size} 条 cli 声明）`
);

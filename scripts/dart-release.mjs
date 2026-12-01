#!/usr/bin/env node
// Dart 包发布（pub.dev）的版本口径、打包与幂等判定。
//
// ## 为什么不沿用 nx-kv 的版本号
//
// 生成包以前写的是 `version: <nx-kv 的 package.json version>`。问题不在数字本身，
// 在于「内容随契约走、版本由前端改动推动」——同一个 0.77.0 会对应两份不同内容，
// 而 pub 的版本号**不可变**，于是每次契约变化都得先改 nx-kv 版本，发布撞号是迟早的事。
//
// 这里换成三段各有含义的口径：
//
//   <纪元>.<世代>.<发布序号>        例：1.76.1
//
// - 纪元（major）：契约不兼容（删字段 / 改类型 / 改必填）才 +1，人工在 EPOCH 改，
//   消费端写 `^1.76.0` 就能把 1.76.x 的日常演进全部吃掉。
// - 世代（minor）：**恒 76，不动**。日常演进不能占中位 —— 中位一动，消费端的
//   caret 语义虽然还覆盖，但人读「1.77」会以为是一次功能批次。只有与纪元一起
//   做不兼容变更时才改。
// - 发布序号（patch）：发布路径的提交数 − 基线，于是 1.76.0 之后是 1.76.1、1.76.2……
//   它仍是 **HEAD 的纯函数**：可离线复算、单调递增（revert 也算一次 —— 正好，
//   pub 只接受严格变大的版本）、不需要状态文件、不需要 CI 回写仓库。
//
// ## 子命令
//
//   node scripts/dart-release.mjs                     # plan：版本 + 是否该发（JSON）
//   node scripts/dart-release.mjs stage nx_kv_client   # 打包到仓库外临时目录（改好 pubspec）
//   node scripts/dart-release.mjs stage nx_kv_lab
//   node scripts/dart-release.mjs published <pkg>      # 该版本是否已在 pub.dev（幂等用）
//   node scripts/dart-release.mjs wait <pkg>           # 轮询到 pub.dev 收录为止（≤180s）
//   node scripts/dart-release.mjs verify-tag <tag>     # 标签版本是否等于当前可发布版本
//   node scripts/dart-release.mjs tag [--push]         # 本地打标签（--push 顺带推）
//
// 版本只在打包时写进**临时副本**，仓库里的生成物保持 `publish_to: none`：
// 本地 `path` 依赖、联调、`pnpm gen:dart` 的行为都不受影响。
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = 'https://pub.dev';

// 破坏性契约变更时人工 +1。改这个常量本身也会进发布计数（见 RELEASE_PATHS），
// 所以纪元升级后的版本一定比上一版大。
const EPOCH = 1;

// 版本口径：`<纪元>.<世代>.<发布序号>` —— 中间位**不动**，日常演进只推第三位。
// fr 写 `^1.76.0`（caret 覆盖 >=1.76.0 <2.0.0），所以第三位怎么涨都不用改依赖。
// MINOR 是「世代」，只在契约不兼容时与 EPOCH 一起人工改（改完一定大于任何 1.76.x）。
const MINOR = 76;

// 发布序号 = 发布路径的提交数 − 基线。基线取「1.76.0 发布时那一刻的提交数」，
// 于是 1.76.0 之后每多一次相关提交，第三位就 +1，读起来是 1.76.1、1.76.2……
// 它仍是 HEAD 的纯函数（不需要状态文件），CI 的 verify-tag 可离线复算对账。
const COUNT_BASE = 76;

const TAG_PREFIX = 'dart-v';

// 凡是能改变 Dart 包内容的路径都算：契约快照、生成物、面板包、生成器本身、本脚本。
// 漏掉任何一条，都会出现「内容变了但版本没变」→ pub 撞号。
const RELEASE_PATHS = [
  'contract',
  'packages/nx_kv_lab',
  'scripts/gen-dart-client.mjs',
  'scripts/dart-release.mjs',
  'src/runtime/dartgen.ts',
];

const REPO = 'https://github.com/On-DevPlan/nx-kv';

// 打包目录必须落在**仓库之外**：pub 用 git 判定「哪些文件属于包」，
// 仓库里被 .gitignore 忽略的目录会让它认为 pubspec 自己被隐藏了
// （报「The pubspec is hidden, probably by .gitignore or pubignore」，LICENSE/README 也说缺）。
const STAGE_ROOT = join(tmpdir(), 'nxkv-pub');

const STAGE_SKIP = /(^|[\\/])(\.dart_tool|build|\.git)([\\/]|$)|pubspec\.lock$|\.gitignore$/;

// pub.dev 的 description 硬规则：60-180 字符、ASCII（非 ASCII 在 git 源依赖那条路径上
// 会按系统码页解码，中文包名被吃成半截是踩过的事故）。这里统一用英文短句。
// 条目里的冒号必须带引号：`description: a: b` 在 YAML 里是「映射里又有映射」，
// pub 会直接报 Mapping values are not allowed here（报错指着冒号，看着像缩进问题）。
const CLIENT_DESCRIPTION =
  'Typed HTTP client for the nx-kv task queue contract: generated models and actions, zero runtime dependencies.';
const LAB_DESCRIPTION =
  'Native Flutter panel for nx-kv: the host injects transport and theme, while serve and UI ship with the package.';

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function tryGit(args) {
  try {
    return git(args);
  } catch {
    return '';
  }
}

export function commitCount() {
  return Number(git(['rev-list', '--count', 'HEAD', '--', ...RELEASE_PATHS]));
}

export function versionOf() {
  const patch = commitCount() - COUNT_BASE;
  // 浅克隆或短历史会算出倒退的版本号（pub 撞号是硬错），宁可在这里失败。
  if (patch < 0) {
    throw new Error(
      `发布计数 ${commitCount()} 小于基线 ${COUNT_BASE}：历史不完整（浅克隆？）或跑在了更短的分支上，拒绝计算版本`,
    );
  }
  return `${EPOCH}.${MINOR}.${patch}`;
}

export function lastTag() {
  return tryGit(['describe', '--tags', '--abbrev=0', '--match', `${TAG_PREFIX}[0-9]*`]);
}

export function changedSince(tag) {
  if (!tag) return true; // 从没发过：肯定该发
  return tryGit(['diff', '--name-only', `${tag}..HEAD`, '--', ...RELEASE_PATHS]).length > 0;
}

function contractHash() {
  try {
    return JSON.parse(readFileSync(join(ROOT, 'contract', 'contract.json'), 'utf8')).hash ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

function copyTree(from, to) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, filter: (src) => !STAGE_SKIP.test(src) });
}

function writePubspec(dir, lines) {
  writeFileSync(join(dir, 'pubspec.yaml'), `${lines.join('\n')}\n`, 'utf8');
}

function writeText(dir, name, text) {
  writeFileSync(join(dir, name), `${text.trimEnd()}\n`, 'utf8');
}

function stageClient(version) {
  const dest = join(STAGE_ROOT, 'nx_kv_client');
  copyTree(join(ROOT, 'contract', 'dart'), dest);
  writePubspec(dest, [
    'name: nx_kv_client',
    `description: "${CLIENT_DESCRIPTION}"`,
    `version: ${version}`,
    `repository: ${REPO}`,
    `issue_tracker: ${REPO}/issues`,
    'topics:',
    '  - task-queue',
    '  - agents',
    'environment:',
    "  sdk: '>=3.0.0 <4.0.0'",
  ]);
  writeText(dest, 'CHANGELOG.md', [
    '# Changelog',
    '',
    `## ${version}`,
    '',
    `- 契约指纹 \`${contractHash()}\`。`,
    '- 由 nx-kv 的 `pnpm gen:dart` 生成：模型与 action 方法随契约自动增删，零运行时依赖。',
  ].join('\n'));
  writeText(dest, 'README.md', [
    '# nx_kv_client',
    '',
    'nx-kv 任务队列契约的强类型 Dart 客户端，由服务端自述的 schema **生成**，不含手写代码。',
    '',
    '```dart',
    "import 'package:nx_kv_client/nx_kv_client.dart';",
    '',
    'final api = NxKvApi(',
    '  baseUri: Uri.parse(\'http://127.0.0.1:7979\'),',
    '  transport: (method, path, query, body) async {',
    '    // 宿主自己的链路：应用前缀、设备令牌、桥……返回完整信封 {ok, data} / {ok, error}',
    '    return await myHttp(method, path, query, body);',
    '  },',
    ');',
    'final topics = await api.localtaskList();',
    '```',
    '',
    '`contractHash` 常量是本包的契约指纹：服务端 `GET /api/contract` 的 `hash` 与它不一致时，',
    '说明两端契约不同步（通常是包落后了）。',
    '',
    '一般不需要直接用这个包 —— 面板与连接入口在 `nx_kv_lab`。',
  ].join('\n'));
  const license = join(ROOT, 'LICENSE');
  if (existsSync(license)) cpSync(license, join(dest, 'LICENSE'));
  return dest;
}

function stageLab(version) {
  const dest = join(STAGE_ROOT, 'nx_kv_lab');
  copyTree(join(ROOT, 'packages', 'nx_kv_lab'), dest);
  const path = join(dest, 'pubspec.yaml');
  const src = readFileSync(path, 'utf8');
  const next = src
    // 版本改成本次发布版本
    .replace(/^version:\s*\S+$/m, `version: ${version}`)
    // 发布版不能有 publish_to: none
    .replace(/^publish_to:\s*none\s*$/m, '')
    // path 依赖换成同版本的 hosted 约束（pub 不接受 path 依赖发布）
    .replace(
      /^ {2}nx_kv_client:\n {4}path:.*$/m,
      `  nx_kv_client: ^${version}`,
    )
    .replace(/^description:.*$/m, `description: "${LAB_DESCRIPTION}"`)
    .replace(/\n{3,}/g, '\n\n');
  if (!next.includes(`version: ${version}`)) throw new Error('pubspec 版本替换失败');
  if (!next.includes(`nx_kv_client: ^${version}`)) throw new Error('nx_kv_client 依赖替换失败');
  writeFileSync(path, next, 'utf8');
  const changelog = join(dest, 'CHANGELOG.md');
  const head = existsSync(changelog) ? readFileSync(changelog, 'utf8') : '# Changelog\n';
  if (!head.includes(`## ${version}`)) {
    const body = head.replace(/^# Changelog\n*/, '');
    writeText(dest, 'CHANGELOG.md', [
      '# Changelog',
      '',
      `## ${version}`,
      '',
      `- 随契约 \`${contractHash()}\` 发布；依赖 \`nx_kv_client ^${version}\`。`,
      '',
      body,
    ].join('\n'));
  }
  const license = join(ROOT, 'LICENSE');
  if (existsSync(license)) cpSync(license, join(dest, 'LICENSE'));
  return dest;
}

async function isPublished(name, version) {
  const res = await fetch(`${PUB}/api/packages/${name}`, { headers: { accept: 'application/json' } });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`pub.dev 查询失败：${res.status}`);
  const json = await res.json();
  return (json.versions ?? []).some((v) => v.version === version);
}

function emitPlan() {
  const version = versionOf();
  const tag = lastTag();
  const plan = { version, tag: `${TAG_PREFIX}${version}`, lastTag: tag, changed: changedSince(tag) };
  console.log(JSON.stringify(plan, null, 2));
  // 给 CI 复用：写进 GITHUB_OUTPUT 就不必在 yaml 里二次解析 JSON
  const out = process.env.GITHUB_OUTPUT;
  if (out) {
    const lines = Object.entries(plan).map(([k, v]) => `${k}=${String(v)}`);
    writeFileSync(out, `${lines.join('\n')}\n`, { flag: 'a' });
  }
  return plan;
}

async function main(argv) {
  const [cmd, ...args] = argv;
  // 第一个非标志位就是子命令的目标（`stage nx_kv_client`、`published nx_kv_lab`）
  const arg = args.find((a) => !a.startsWith('--'));
  // `--push` 可能被当成 arg（`tag --push`），也可能落在 rest 里 —— 只看标志本身，
  // 不依赖它排在第几个，否则「一条命令到底」会静默退化成「只打不推」。
  const wantPush = argv.includes('--push');
  const version = versionOf();

  if (!cmd || cmd === 'plan') {
    emitPlan();
    return;
  }
  if (cmd === 'stage') {
    const dest = arg === 'nx_kv_client'
      ? stageClient(version)
      : arg === 'nx_kv_lab' ? stageLab(version) : null;
    if (!dest) throw new Error('stage 只认 nx_kv_client | nx_kv_lab');
    console.log(dest);
    const out = process.env.GITHUB_OUTPUT;
    if (out) writeFileSync(out, `dest=${dest}\n`, { flag: 'a' });
    return;
  }
  if (cmd === 'published') {
    if (!arg) throw new Error('published 需要包名');
    const ok = await isPublished(arg, version);
    console.log(ok ? `已发布 ${arg} ${version}` : `未发布 ${arg} ${version}`);
    const out = process.env.GITHUB_OUTPUT;
    if (out) writeFileSync(out, `published=${ok}\n`, { flag: 'a' });
    return;
  }
  if (cmd === 'wait') {
    // 客户端发完到 pub.dev 可被解析之间有传播延迟（实测数秒，偶发二三十秒）。
    // 面板包依赖 `nx_kv_client ^<version>`，不等就会被判「版本不存在」直接失败。
    if (!arg) throw new Error('wait 需要包名');
    const deadline = Date.now() + 180_000;
    for (;;) {
      if (await isPublished(arg, version)) {
        console.log(`pub.dev 已收录 ${arg} ${version}`);
        return;
      }
      if (Date.now() > deadline) {
        console.error(`等待 ${arg} ${version} 超时（180s）`);
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  if (cmd === 'verify-tag') {
    const want = `${TAG_PREFIX}${version}`;
    if (arg !== want) {
      console.error(`标签 ${arg} 与当前可发布版本 ${want} 不一致：先确认 HEAD 与发布计数`);
      process.exit(1);
    }
    console.log(`标签校验通过：${want}`);
    return;
  }
  if (cmd === 'tag') {
    const plan = emitPlan();
    // 先判「标签本来就在」，再判 changed：本地标签一旦存在，`lastTag` 就指向它，
    // `changed` 恒为 false —— 顺序反了会让「只打没推」永远补不上（自锁）。
    if (tryGit(['tag', '--list', plan.tag])) {
      // 本地有、远端没有 = 上一次「只打没推」。这种状态最坑：下一个算 lastTag 的人
      // 会把它当基线，于是「该发却没发」被静默跳过。这里显式提示补推。
      if (tryGit(['ls-remote', '--tags', 'origin', `refs/tags/${plan.tag}`])) {
        console.log(`${plan.tag} 已在远端，此版本已发过`);
        return;
      }
      console.log(`本地已有 ${plan.tag}，远端没有 —— 上次只打没推`);
      if (wantPush) {
        git(['push', 'origin', plan.tag]);
        console.log('已补推，发布流水线会被触发');
      } else {
        console.log(`补推：git push origin ${plan.tag}`);
      }
      return;
    }
    if (!plan.changed) {
      console.log(`自 ${plan.lastTag || '(无)'} 起没有影响 Dart 包的改动，跳过打标签`);
      return;
    }
    git(['tag', '-a', plan.tag, '-m', `dart packages ${plan.version}`]);
    console.log(`已打标签 ${plan.tag}`);
    if (wantPush) {
      git(['push', 'origin', plan.tag]);
      console.log('已推送，发布流水线会被触发');
    } else {
      console.log(`推送触发发布：git push origin ${plan.tag}`);
    }
    return;
  }
  throw new Error(`未知子命令：${cmd}`);
}

await main(process.argv.slice(2));

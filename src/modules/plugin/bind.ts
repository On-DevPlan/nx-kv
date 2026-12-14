// 外部插件的来源改绑（#372）：来源不明的插件绑到 git 仓库，之后跟随 git 更新。
//
// 地址只取插件自己声明的（package.json repository / 登记的 git 来源），不接受调用方
// 传地址——面板（HTTP）能触发这个动作，URL 必须不由请求方指定，装的是第三方代码
// 这条边界（install.ts 顶部）因此不放松：能绑到的仓库以已安装插件自己的清单为准。
// 做的事与 `plugin add <git 地址>` 相同（克隆到安装根 repos/ + 登记），再把原目录的
// 登记注销；目录文件保留，本地未推送的改动不会跟过去。
import { resolve } from 'node:path';
import { badInput } from '../../core/errors.js';
import { removeExternalRecord } from './external.js';
import { addExternalPlugin, classifySource, resolveExternalTarget } from './install.js';
import { gitBindUrlOf, originOf } from './origin.js';
import { loadPlugins, resetPluginCache } from './registry.js';

export interface BindExternalResult {
  /** 绑定后加载到的插件 id（以克隆到的仓库清单为准）。 */
  id: string;
  package: string;
  /** 绑定后的插件目录（安装根 repos/ 下的克隆）。 */
  dir: string;
  /** 绑定的 git 地址。 */
  url: string;
  /** 被替换掉的原目录：只注销登记，目录文件保留。 */
  from: string;
  /** 进程内 ESM 缓存不会重载新产物：要重启 serve 才真正生效。 */
  restartRequired: true;
}

async function loadedIdOf(dir: string): Promise<string> {
  try {
    const loaded = await loadPlugins();
    return loaded.find((l) => resolve(l.info.dir) === resolve(dir))?.plugin?.id || '';
  } catch {
    return '';
  }
}

/**
 * 把一个外部插件的更新来源绑定到 git 仓库。只对来源不明的插件放行——
 * npm / git 通道本来就能跟随更新，换来源请先卸载再安装。
 */
export async function bindExternalPluginSource(raw: string): Promise<BindExternalResult> {
  const target = String(raw || '').trim();
  if (!target) throw badInput('用法：nx-kv plugin bind <插件 id | 包名 | 目录>');
  const hit = await resolveExternalTarget(target);
  if (!hit.dir) throw badInput(`没有登记为「${target}」的外部插件（nx-kv plugin list 查看）`);
  const name = hit.packageName || hit.dir;
  if (originOf(hit.dir, hit.source, hit.packageName).channel !== 'unknown') {
    throw badInput(`插件「${name}」已有明确的更新来源（npm / git），无需绑定；换来源先卸载再安装`);
  }
  const url = gitBindUrlOf(hit.dir, hit.source);
  if (!url) {
    throw badInput(`插件「${name}」没有可绑定的 git 地址（package.json 未声明 repository）：用 nx-kv plugin add <GitHub 地址> 手动安装`);
  }
  // classifySource 对 npm 简写这类值会抛「无法识别来源」——那是 add 入口的语境，
  // 绑定这里换成指路完整地址的说法（#373：提示不友好）。
  let sourceKind = '';
  try {
    sourceKind = classifySource(url).kind;
  } catch {
    /* 分类不出来就按非 git 地址处理 */
  }
  if (sourceKind !== 'git') {
    throw badInput(
      `插件「${name}」声明的仓库不是可克隆的 git 地址：${url}\n` +
        '→ 把 package.json 的 repository 改写成完整地址（如 https://github.com/<user>/<repo>.git）再绑定',
    );
  }
  const added = await addExternalPlugin(url);
  if (resolve(added.dir) !== resolve(hit.dir)) removeExternalRecord({ dir: hit.dir });
  resetPluginCache();
  return {
    id: await loadedIdOf(added.dir),
    package: added.package,
    dir: added.dir,
    url,
    from: hit.dir,
    restartRequired: true,
  };
}

/**
 * paths — dsh-bnnrealme 路径解析（不硬编码绝对路径）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 规则：
 *   · DSH_HOME 来自环境变量，缺省回落 process.env.HOME/.dsh
 *   · 工作区根来自 DSH 的 workspace（通过 env 或探测）
 *   · 所有路径从这里统一取，禁止散落硬编码
 * ═══════════════════════════════════════════════════════════════════════════
 */
import { join } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';

/** DSH 数据根。 */
export function dshHome() {
  return process.env.DSH_HOME || join(process.env.HOME || '/data/data/com.dsharnessmobile.shell/files/home', '.dsh');
}

/** 工作区根（Bot 目录的上一级）。 */
export function workspaceRoot() {
  // ★ 显式环境变量优先（测试改道用），否则固定项目位置 /sdcard/DSH。
  //   注意：不读 DSH_WORKSPACE —— 那是 DSH 宿主内部变量（指向 .dsh/workspaces），
  //   不是本项目的工作区。本项目固定在 /sdcard/DSH。
  const ws = process.env.BNN_WORKSPACE_ROOT;
  if (ws && ws.trim()) return ws.trim();
  return '/sdcard/DSH';
}

/** Bot 目录。 */
export function botRoot() {
  return join(workspaceRoot(), 'Bot');
}

/** 自检脚本。 */
export function checkScripts() {
  return {
    runAll: join(botRoot(), '维护', '05-工具', 'run-all-checks.mjs'),
    preflight: join(botRoot(), 'scripts', 'qqbot-preflight.mjs'),
    release: join(botRoot(), 'scripts', 'check-release.mjs'),
  };
}

/** 日报目录。 */
export function reportDir() {
  return join(botRoot(), '维护', 'autopilot', '日报');
}

/** 插件数据目录。 */
export function pluginDataRoot() {
  return join(dshHome(), 'data', 'dsh-bnnrealme');
}

/**
 * 探测当前 profile 目录（2026-12-01 新增）。
 *
 * 背景：配置项 profileDir 的说明写着「留空 = 自动探测 DSH_HOME/profiles/<当前 profile>」，
 * 但全仓**从来没实现过探测**（审计发现）。后果：autoUpgrade=true 时因为
 * profileDir 是空串，升级分支永远进不去 —— 「自动升级」是空宣称。
 *
 * 探测顺序：
 *   ① 环境变量 DSH_PROFILE_DIR（显式指定，最高优先）
 *   ② DSH_PROFILE 指定的名字
 *   ③ 读 profiles 目录，挑**装有 @zaofan/dsh-qqbot 的那个**
 *   ④ 只有唯一 profile 就用它
 *   ⑤ 都没有 → 返回空串（调用方据此跳过，绝不错升）
 *
 * @returns {string} 绝对路径；探测不到返回空串
 */
export function detectProfileDir() {
  try {
    const explicit = String(process.env.DSH_PROFILE_DIR || '').trim();
    if (explicit && existsSync(explicit)) return explicit;

    const named = String(process.env.DSH_PROFILE || '').trim();
    const root = join(dshHome(), 'profiles');
    if (named) {
      const p = join(root, named);
      if (existsSync(p)) return p;
    }

    const entries = readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);

    // ③ 装有 qqbot 插件的那个（最可靠：升级就是升它）
    for (const name of entries) {
      const p = join(root, name);
      if (existsSync(join(p, 'node_modules', '@zaofan', 'dsh-qqbot'))) return p;
    }

    // ④ 唯一 profile
    if (entries.length === 1) return join(root, entries[0]);

    return '';
  } catch {
    return '';
  }
}

/** qqbot 插件目录（@zaofan/dsh-qqbot，用于查版本）。 */
export function qqbotPluginDir() {
  // ★ qqbot 插件装在 profile 的 node_modules 里，不是全局 plugins 目录
  //   2026-12-01：改为跟随探测结果，不再写死 'web'（多 profile 部署会错）
  const prof = detectProfileDir();
  if (prof) return join(prof, 'node_modules', '@zaofan', 'dsh-qqbot');
  return join(dshHome(), 'profiles', 'web', 'node_modules', '@zaofan', 'dsh-qqbot');
}

/** 群聊数据目录（扩展包写的）。 */
export function extDataRoot() {
  return join(botRoot(), 'dshqqbot', '.qqbot-extensions', 'data');
}

export default {
  dshHome, workspaceRoot, botRoot, checkScripts,
  reportDir, pluginDataRoot, qqbotPluginDir, extDataRoot, detectProfileDir,
};

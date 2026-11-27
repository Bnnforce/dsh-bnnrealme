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

/** qqbot 插件目录（@zaofan/dsh-qqbot，用于查版本）。 */
export function qqbotPluginDir() {
  // ★ qqbot 插件装在 profile 的 node_modules 里，不是全局 plugins 目录
  return join(dshHome(), 'profiles', 'web', 'node_modules', '@zaofan', 'dsh-qqbot');
}

/** 群聊数据目录（扩展包写的）。 */
export function extDataRoot() {
  return join(botRoot(), 'dshqqbot', '.qqbot-extensions', 'data');
}

export default {
  dshHome, workspaceRoot, botRoot, checkScripts,
  reportDir, pluginDataRoot, qqbotPluginDir, extDataRoot,
};

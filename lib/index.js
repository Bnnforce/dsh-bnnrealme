/**
 * dsh-bnnrealme — 主入口
 *
 * Bnn 自治调度器：每日自检、上游升级、群聊理解（占位）、重启守护、日报。
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 定位：管「她自己运转」。不碰「她是谁」（那是 bnnbotbox）、不碰「群聊玩法」（那是 bnn-custom）。
 *
 * 安全铁律：
 *   · 不自动升级 DSH 运行时（主人找人搞）
 *   · 升级 qqbot 插件前必过三道关
 *   · 所有操作失败关闭，绝不影响主链
 * ═══════════════════════════════════════════════════════════════════════════
 */
import { checkUpstream, executeUpgrade } from './upstream.mjs';
import { safeRestart, preflight } from './restart.mjs';
import { runAllChecks } from './selfcheck.mjs';
import { writeReport } from './report.mjs';

export const name = 'dsh-bnnrealme';
export const inject = [];

/** 每日主流程（命令/定时任务调用）。 */
export async function dailyRun(config = {}) {
  const result = { selfcheck: null, upstream: null, report: null };

  // ① 自检
  try {
    result.selfcheck = await runAllChecks();
  } catch (e) {
    result.selfcheck = { ok: false, checks: [], summary: String(e?.message || e) };
  }

  // ② 上游检查（不自动升级 DSH，只查 + 决策）
  try {
    result.upstream = await checkUpstream();
  } catch (e) {
    result.upstream = { error: String(e?.message || e) };
  }

  // ③ 群聊理解（调扩展包的 group-insight）
  try {
    result.insight = await runGroupInsight(config);
  } catch (e) {
    result.insight = { ok: false, error: String(e?.message || e) };
  }

  // ④ 上游升级执行（只在配置允许时）
  if (config.autoUpgrade === true && config.profileDir) {
    try {
      result.upgrade = await executeUpgrade({
        profileDir: config.profileDir,
        repoRoot: config.repoRoot || '',
        dryRun: config.dryRun === true,
      });
    } catch (e) {
      result.upgrade = { ok: false, error: String(e?.message || e) };
    }
  }

  // ⑤ 写日报
  try {
    result.report = writeReport({
      selfcheck: result.selfcheck,
      upstream: result.upstream,
      insight: result.insight,
      upgrade: result.upgrade,
      notes: config.notes || '',
    });
  } catch (e) {
    result.report = { ok: false, error: String(e?.message || e) };
  }

  return result;
}

/**
 * 跑群聊理解（调扩展包的 group-insight-task）。
 *
 * ⚠️ 扩展包缺席 → 静默跳过，不影响日报。
 *
 * @param {object} config
 * @returns {Promise<{ok:boolean, ran?:number, skipped?:string}>}
 */
async function runGroupInsight(config = {}) {
  const packPath = String(config.extensionPackPath ?? '').trim();
  if (!packPath) return { ok: true, skipped: 'no-extension-pack' };

  const taskFile = `${packPath}/hooks/group-insight-task.mjs`;
  try {
    const { existsSync } = await import('node:fs');
    if (!existsSync(taskFile)) return { ok: true, skipped: 'no-task-file' };
    const mod = await import(`file://${taskFile}`);
    if (typeof mod.run !== 'function') return { ok: true, skipped: 'no-run-export' };
    await mod.run({ dataRoot: config.dataRoot || '', config: {} });
    return { ok: true, ran: 1 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 150) : String(e).slice(0, 150) };
  }
}

export async function apply(ctx, config) {
  // 自治调度器本身不挂 inject（不依赖宿主服务）。
  // 通过命令触发 dailyRun。
  return ctx;
}

export { safeRestart, preflight, executeUpgrade };
export default { name, inject, apply, dailyRun, safeRestart, preflight, executeUpgrade };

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
import { checkUpstream } from './upstream.mjs';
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

  // ③ 写日报
  try {
    result.report = writeReport({
      selfcheck: result.selfcheck,
      upstream: result.upstream,
      notes: config.notes || '',
    });
  } catch (e) {
    result.report = { ok: false, error: String(e?.message || e) };
  }

  return result;
}

export async function apply(ctx, config) {
  // 自治调度器本身不挂 inject（不依赖宿主服务）。
  // 通过命令触发 dailyRun。
  return ctx;
}

export default { name, inject, apply, dailyRun };

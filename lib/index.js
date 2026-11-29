/**
 * dsh-bnnrealme — 主入口
 *
 * Bnn 自治调度器：每日自检、上游升级、群聊理解、重启守护、日报。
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
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkUpstream, executeUpgrade } from './upstream.mjs';
import { safeRestart, preflight, readIntent } from './restart.mjs';
import { runAllChecks } from './selfcheck.mjs';
import { writeReport } from './report.mjs';
import { reportDir, pluginDataRoot, qqbotPluginDir } from './paths.mjs';
import { Config, resolveConfig } from './config.js';
import { installSettingsRoute } from './settings-route.js';

export const name = 'dsh-bnnrealme';
export const inject = [];

/** 最近一次运行结果（供 /status 端点展示）。 */
let lastRun = null;

/** 每日主流程（命令/定时任务调用）。 */
export async function dailyRun(config = {}) {
  const cfg = resolveConfig(config);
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
    result.insight = await runGroupInsight(cfg);
  } catch (e) {
    result.insight = { ok: false, error: String(e?.message || e) };
  }

  // ④ 上游升级执行（只在配置允许时）
  if (cfg.autoUpgrade === true && cfg.profileDir) {
    try {
      result.upgrade = await executeUpgrade({
        profileDir: cfg.profileDir,
        repoRoot: cfg.repoRoot || '',
        dryRun: cfg.dryRun === true,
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
      notes: cfg.notes || '',
    });
  } catch (e) {
    result.report = { ok: false, error: String(e?.message || e) };
  }

  lastRun = { at: Date.now(), result };
  return result;
}

/**
 * 跑群聊理解（调扩展包的 group-insight-task）。
 *
 * ⚠️ 扩展包缺席 → 静默跳过，不影响日报。
 */
async function runGroupInsight(cfg = {}) {
  const packPath = String(cfg.extensionPackPath ?? '').trim();
  if (!packPath) return { ok: true, skipped: 'no-extension-pack' };

  const taskFile = `${packPath}/hooks/group-insight-task.mjs`;
  try {
    if (!existsSync(taskFile)) return { ok: true, skipped: 'no-task-file' };
    const mod = await import(`file://${taskFile}`);
    if (typeof mod.run !== 'function') return { ok: true, skipped: 'no-run-export' };
    await mod.run({ dataRoot: cfg.dataRoot || '', config: {} });
    return { ok: true, ran: 1 };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 150) : String(e).slice(0, 150) };
  }
}

/**
 * 采集状态（给 /status 端点用）。
 *
 * 全部 try/catch：任何一项失败只显示「读取失败」，不影响面板可用。
 *
 * @param {() => object} getConfig
 * @returns {Promise<object>}
 */
export async function collectStatus(getConfig) {
  const cfg = typeof getConfig === 'function' ? getConfig() : {};
  const out = {};

  // 自检：优先用上次 dailyRun 的结果，没有就跑一次轻量的
  try {
    if (lastRun?.result?.selfcheck) {
      const sc = lastRun.result.selfcheck;
      out.selfcheck = (sc.ok ? '✅ 全部通过' : '❌ 有失败') +
        (sc.summary ? '（' + sc.summary.slice(0, 80) + '）' : '');
    } else {
      out.selfcheck = '（尚未运行，可点下方按钮或等每日任务）';
    }
  } catch { out.selfcheck = '（读取失败）'; }

  // 上游版本
  try {
    const up = await checkUpstream();
    out.upstream = up?.ok
      ? `当前 ${up.current} → 最新 ${up.latest}（${up.decision?.level ?? '?'} / ${up.decision?.action ?? 'none'}）`
      : '（检查失败：' + (up?.error || '未知') + '）';
  } catch { out.upstream = '（检查失败）'; }

  // 最近日报
  try {
    const dir = reportDir();
    if (existsSync(dir)) {
      const { readdirSync } = await import('node:fs');
      const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
      const last = files[files.length - 1];
      out.report = last ? join(dir, last) : '（还没有日报）';
    } else {
      out.report = '（还没有日报）';
    }
  } catch { out.report = '（读取失败）'; }

  // 守护进程
  try {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const res = await promisify(execFile)('pgrep', ['-f', 'guard.sh'], { timeout: 5000 })
      .then((r) => String(r.stdout || '').trim())
      .catch(() => '');
    out.guard = res ? `运行中（pid ${res.split('\n')[0]}）` : '未运行';
  } catch { out.guard = '（探测失败）'; }

  // 重启意图
  try {
    const intent = cfg.stateDir ? readIntent(cfg.stateDir) : null;
    out.restartIntent = intent ? `${new Date(intent.at).toLocaleString()} ${intent.reason || ''}` : '无';
  } catch { out.restartIntent = '（读取失败）'; }

  return out;
}

/** 当前生效配置（apply 里赋值，供端点读取）。 */
let currentConfig = resolveConfig({});
function readResolved() { return currentConfig; }

export async function apply(ctx, rawConfig) {
  const cfg = resolveConfig(rawConfig);
  currentConfig = cfg;
  if (!cfg.enabled) return ctx;

  const logger = ctx?.logger ?? {};

  // ★ 设置面板三件套（参照 bnnbotbox 已验证实现）
  try {
    installSettingsRoute(ctx, {
      readResolved,
      collectStatus: () => collectStatus(readResolved),
    }, logger);
  } catch (err) {
    logger?.warn?.(`[bnnrealme] 设置面板挂载失败（不影响主功能）: ${err instanceof Error ? err.message : String(err)}`);
  }

  return ctx;
}

export { Config, resolveConfig, safeRestart, preflight, executeUpgrade, readIntent, reportDir, pluginDataRoot, qqbotPluginDir };
export default { name, inject, Config, apply, dailyRun, collectStatus, safeRestart, preflight, executeUpgrade };

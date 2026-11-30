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

export function apply(ctx, rawConfig) {
  // ★ 2026-11-29 修（真机事故）：必须同步！
  //   cordis 源码 index.js:434 —— effect 的返回值必须是「函数或 null」，
  //   否则抛 TypeError: Invalid effect。
  //   async 函数返回 Promise，被当成 effect 校验 ⇒ 插件加载失败 ⇒ 端点 404。
  const cfg = resolveConfig(rawConfig);
  currentConfig = cfg;

  // ★ 2026-11-29 修（真机事故根因）：
  //   cordis 的 _execute 会校验插件入口的**返回值**：
  //     函数 → 当清理函数收集
  //     null/undefined → OK
  //     thenable → 等它（但 async apply 会在别处炸）
  //     object（非 thenable / 非 iterator）→ throw new TypeError("Invalid effect")
  //
  //   原来的 `return ctx` 返回了 ctx 对象 ⇒ 直接踩中最后一条 ⇒
  //   整个插件加载失败 ⇒ 端点 404、面板不出现。
  //
  //   正确写法：**什么都不返回**（隐式 undefined）。
  if (!cfg.enabled) return undefined;

  const logger = ctx?.logger ?? {};

  // ★ 设置面板三件套（参照 bnnbotbox 已验证实现）
  try {
    installSettingsRoute(ctx, readResolved, logger, () => collectStatus(readResolved));
  } catch (err) {
    logger?.warn?.(`[bnnrealme] 设置面板挂载失败（不影响主功能）: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ★★ 2026-11-30 补上**调度入口**（此前四项能力全无自动执行路径）
  //
  //   上架时的实现只挂了设置面板：apply() 里没有 setInterval、没有任务中心登记，
  //   dailyRun() 的唯一调用方是人敲 /自治日报 ⇒ 「每日自检 / 上游升级 / 重启守护 / 日报」
  //   四项宣称能力**一个都不会自己跑**。实测：autopilot/日报/ 只有 2026-11-27 一份。
  //
  //   本次接入范围（保守，只做安全的）：
  //     ✅ 每日 dailyRun —— 自检 + 上游**检查** + 群聊理解 + 日报落盘
  //     ⛔ 自动升级 —— 保持 dryRun 语义（dryRun=true 时只报不装），默认配置就是 true
  //     ⛔ guard.sh 守护进程 —— 需 root + 常驻进程，不属于「顺手接上」的范围
  //
  //   调度归属：优先交给**任务中心引擎**（globalThis 注册表，与 bnnbotbox 同款），
  //   引擎不在/live 未接管时退回自带定时器 —— 两者不会同时跑（靠 drivingPoll 切换）。
  // ═══════════════════════════════════════════════════════════════════════
  try {
    mountDailyScheduler(logger);
  } catch (err) {
    logger?.warn?.(`[bnnrealme] 每日调度挂载失败（面板与手动命令仍可用）: ${err instanceof Error ? err.message : String(err)}`);
  }

  return undefined;
}

/** 每日调度：任务中心优先，自带定时器兜底。幂等（网关重建会重跑 apply）。 */
const DAILY_RUN_KEY = 'bnnrealme-daily';
const DAILY_EVERY_MS = 24 * 3600_000;
const DRIVING_POLL_MS = 10_000;
let __fallbackTimer = null;
let __drivingPoll = null;
let __mounted = false;

function mountDailyScheduler(logger) {
  if (__mounted) return;
  __mounted = true;

  /** 真正执行一次（永不抛）。 */
  const once = async () => {
    try {
      // ★ 用 currentConfig（apply 时已 resolve），不是空对象 ——
      //   否则设置面板改的值永远不生效（原 dailyRun 的 config 全靠调用方传）。
      const r = await dailyRun(currentConfig);
      logger?.info?.(`[bnnrealme] 每日任务完成：自检=${r?.selfcheck?.ok === false ? 'fail' : 'ok'} 日报=${r?.report?.ok === false ? 'fail' : 'ok'}`);
      return r;
    } catch (e) {
      logger?.warn?.(`[bnnrealme] 每日任务失败: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };

  // ① 登记到任务中心（引擎按 tasks.json 的节律驱动；没这条任务就不会跑）
  let registered = false;
  try {
    const g = globalThis;
    const key = Symbol.for('dsh.taskcenter.registry.v1');
    if (!g[key] || typeof g[key] !== 'object') g[key] = new Map();
    const reg = g[key];
    if (!reg.has(DAILY_RUN_KEY)) {
      reg.set(DAILY_RUN_KEY, { fn: once, meta: { id: `plugin-${DAILY_RUN_KEY}`, owner: 'plugin' } });
    }
    registered = true;
    logger?.info?.(`[bnnrealme] 每日任务已登记任务中心（run=${DAILY_RUN_KEY}）`);
  } catch { registered = false; }

  /** 引擎是否真的在 live 驱动（登记 ≠ 在跑）。 */
  const driving = () => {
    try {
      const engine = globalThis[Symbol.for('dsh.taskcenter.engine.v1')];
      return Boolean(engine && engine.alive && !engine.disposed && engine.mode === 'live');
    } catch { return false; }
  };

  // ② 任务中心没接管时，用自带定时器兜底（保证「每天跑一次」这件事一定发生）
  const startFallback = () => {
    if (__fallbackTimer) return;
    __fallbackTimer = setInterval(() => {
      if (driving()) return; // 引擎接管了就空转，绝不双跑
      void once();
    }, DAILY_EVERY_MS);
    __fallbackTimer.unref?.();
    logger?.info?.('[bnnrealme] 任务中心未接管，已启用自带 24h 兜底定时器');
  };
  const stopFallback = () => {
    if (!__fallbackTimer) return;
    clearInterval(__fallbackTimer);
    __fallbackTimer = null;
  };

  startFallback();
  // ③ 每 10 秒探一次：引擎转 live 就清掉兜底（任意时刻只有一个执行者）
  __drivingPoll = setInterval(() => {
    if (driving()) stopFallback();
    else startFallback();
  }, DRIVING_POLL_MS);
  __drivingPoll.unref?.();

  // 定时器已 unref()：不拖住进程退出。网关重建时 __mounted 守卫保证不叠加。
  void registered;
}

export { Config, resolveConfig, safeRestart, preflight, executeUpgrade, readIntent, reportDir, pluginDataRoot, qqbotPluginDir };
export default { name, inject, Config, apply, dailyRun, collectStatus, safeRestart, preflight, executeUpgrade };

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
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkUpstream, executeUpgrade } from './upstream.mjs';
import { safeRestart, preflight, readIntent } from './restart.mjs';
import { runAllChecks } from './selfcheck.mjs';
import { writeReport } from './report.mjs';
import { reportDir, pluginDataRoot, qqbotPluginDir, detectProfileDir } from './paths.mjs';
import { Config, resolveConfig } from './config.js';
import { installSettingsRoute } from './settings-route.js';
import * as __scheduleMod from './schedule.mjs';
import { writeAdvice, canAdviseToday, recordAdvice, isDuplicate, recordHistory } from './autonomy.mjs';

/** 调度核心（含 shouldRun / 水位线读写 / 时间工具）。 */
function scheduleMod() { return __scheduleMod; }

/** 自带定时器检查间隔（与 schedule.mjs 的 TICK_MS 一致）。 */
const TICK_MS = __scheduleMod.TICK_MS;

export const name = 'dsh-bnnrealme';
export const inject = [];

/** 最近一次运行结果（供 /status 端点展示）。 */
let lastRun = null;

/** 每日主流程（命令/定时任务调用）。 */
/**
 * 根据今天的观察结果，产出一条自主建议。
 *
 * ★ 2026-12-01 新增，对应主人要求「以后我不维护了也可以按照规范主动创造维护」。
 *
 * 决策依据（全部基于本次 dailyRun 已算出的真实数据，不猜）：
 *
 *   | 观察 | 建议 | 理由 |
 *   |---|---|---|
 *   | 自检失败 | **maintain** | 自己有毛病，先修 |
 *   | 上游有新版待处理 | **maintain** | 该升级/该确认 |
 *   | 群聊理解显示明显冷清 | **create** | 没人在说话，可以自己找事做 |
 *   | 其余情况 | **reflect** | 定期回看，避免漂移 |
 *
 * 安全：
 *   · 每类建议每天最多 2 条（`canAdviseToday`）
 *   · 只写「可以做什么」的提示，**不指定具体动作**（具体由她自己定）
 *   · 写失败静默，绝不影响 dailyRun 主流程
 *
 * @param {object} cfg
 * @param {object} result dailyRun 已算出的结果
 * @returns {{written:string[], skipped:string[]}}
 */
function adviseFromObservations(cfg, result) {
  const out = { written: [], skipped: [] };
  try {
    // 总开关：关掉就完全不产出（不写文件、不计数）
    if (cfg?.autonomyEnabled === false) return out;
    const root = String(cfg?.dataRoot || '').trim();
    if (!root) return out;

    // 按优先级从高到低尝试（每类每天限 2 条）
    const candidates = [];

    // ① 自检失败 → 先维护自己
    if (result?.selfcheck && result.selfcheck.ok === false) {
      candidates.push({
        kind: 'maintain',
        priority: 9,
        reason: '今天的自检没通过：' + String(result.selfcheck.summary || '有检查项失败').slice(0, 150),
      });
    }

    // ② 上游有新版 → 该处理
    const up = result?.upstream;
    if (up && !up.error && up.decision && up.decision.action && up.decision.action !== 'none') {
      candidates.push({
        kind: 'maintain',
        priority: 7,
        reason: `上游有新版 ${up.latest}（当前 ${up.current}，${up.decision.level} 级，建议${up.decision.action === 'upgrade' ? '升级' : '先看看'}）`,
        payload: { latest: up.latest, current: up.current, level: up.decision.level },
      });
    }

    // ③ 群明显冷清 → 可以自己找事做
    const ins = result?.insight;
    if (ins && ins.ok && Number(ins.totalMsgs) >= 0 && Number(ins.groups) > 0) {
      const avg = Number(ins.totalMsgs) / Math.max(1, Number(ins.groups));
      if (avg < 20) {
        candidates.push({
          kind: 'create',
          priority: 5,
          reason: `群里今天平均才 ${Math.round(avg)} 条消息，挺安静的。`,time: 0,
        });
      }
    }

    // ④ 兜底：定期回看
    candidates.push({ kind: 'reflect', priority: 3, reason: '定期回看最近做过什么，避免越走越偏。' });

    for (const c of candidates) {
      const gate = canAdviseToday(root, c.kind, { dailyMax: 2 });
      if (!gate.allowed) { out.skipped.push(c.kind + ':limit'); continue; }
      // 去重：同类 + 同指纹在最近 3 天提过就跳过（避免「上游有新版」天天重复吵）
      const dup = isDuplicate(root, c.kind, c.reason, { withinDays: 3 });
      if (dup.duplicate) { out.skipped.push(c.kind + ':dup(' + (dup.hits || 1) + ')'); continue; }
      const w = writeAdvice(root, { kind: c.kind, reason: c.reason, priority: c.priority, payload: c.payload });
      if (w.ok) {
        recordAdvice(root, c.kind);
        recordHistory(root, c.kind, c.reason);
        out.written.push(c.kind);
      } else out.skipped.push(c.kind + ':' + (w.error || 'err'));
    }
  } catch { /* 建议失败不影响主流程 */ }
  return out;
}
export async function dailyRun(config = {}) {
  const cfg = resolveConfig(config);
  const result = { selfcheck: null, upstream: null, report: null };

  // ① 自检
  try {
    // ★ 2026-12-01：每日任务用 quick 级别（preflight + release ≈ 7 秒）。
    //   full 级别要跑 139 个 mock（≈116 秒），那是每周/发布前的事，不该压在每日链路里。
    //   配置 selfcheckLevel='full' 可强制全量。
    result.selfcheck = await runAllChecks({
      level: cfg.selfcheckLevel === 'full' ? 'full' : 'quick',
    });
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
  //   ★ 2026-12-01 修：原来只在 cfg.profileDir 非空时才进这里，而「留空=自动探测」
  //     从来没实现过 ⇒ 默认配置下升级分支永不进入，「自动升级」是空宣称。
  //     现在留空时走 detectProfileDir()，探测不到才跳过（绝不错升到别的 profile）。
  const profileDir = String(cfg.profileDir || '').trim() || detectProfileDir();
  if (cfg.autoUpgrade === true && profileDir) {
    try {
      result.upgrade = await executeUpgrade({
        profileDir,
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

  // ⑥ 产出自主建议（给扩展包 hook 消费）
  //   ★ 2026-12-01：这是「无人维护也能自主运转」的决策端。
  //     realme 拿不到 caps（不能主动说话），所以只**写建议文件**，
  //     由扩展包 hooks/autonomy-inbox.mjs 读走并用 caps.wakeTo 唤醒。
  //     失败静默，绝不影响 dailyRun。
  try {
    result.advice = adviseFromObservations(cfg, result);
  } catch (e) {
    result.advice = { written: [], skipped: ['error:' + (e instanceof Error ? e.message : String(e)).slice(0, 60)] };
  }

  lastRun = { at: Date.now(), result };
  return result;
}

/**
 * 读群聊理解结果（**不再执行**，只读产出）。
 *
 * ★★ 2026-12-01 修（双执行 + env 残缺）：
 *
 *   原实现 `import(<pack>/hooks/group-insight-task.mjs)` 然后调 `mod.run(...)`，
 *   有两个问题：
 *
 *   ① **双执行**：那个任务的 `run()` 内部是 `await tick()` + `registerWithFallback()`，
 *      而 tasks.json 里已有 `ext-group-insight` 条目由引擎每天驱动
 *      ⇒ realme 每调一次就**多跑一轮**，与引擎重复。
 *
 *   ② **env 残缺**：传给 `run()` 的是 `{ dataRoot, config }`，缺 caps/logger，
 *      该任务内部任何要用 caps 的路径在此调用下必然失败。
 *
 *   新做法：**只读它写好的产出**（`{extData}/group-insight/<gid>/*.json`），
 *   零副作用、零耦合，也不可能重复执行。
 *
 * @param {object} cfg
 * @returns {Promise<{ok:boolean, groups:number, latest?:string, skipped?:string}>}
 */
async function runGroupInsight(cfg = {}) {
  const dataRoot = String(cfg.dataRoot || '').trim();
  if (!dataRoot) return { ok: true, groups: 0, skipped: 'no-data-root' };

  const base = join(dataRoot, '.qqbot-extensions', 'data', 'group-insight');
  try {
    if (!existsSync(base)) return { ok: true, groups: 0, skipped: 'no-insight-data' };
    const gids = readdirSync(base, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    if (!gids.length) return { ok: true, groups: 0, skipped: 'empty' };

    // 汇总各群最新一天的量级（只取 atmosphere.json，它最稳定）
    let totalMsgs = 0;
    let latest = '';
    let counted = 0;
    for (const gid of gids) {
      const f = join(base, gid, 'atmosphere.json');
      if (!existsSync(f)) continue;
      try {
        const j = JSON.parse(readFileSync(f, 'utf8'));
        totalMsgs += Number(j?.totalMsgs) || 0;
        const at = String(j?.at || '');
        if (at > latest) latest = at;
        counted += 1;
      } catch { /* 单群坏文件跳过 */ }
    }
    return { ok: true, groups: counted, totalMsgs, latest, skipped: counted ? undefined : 'no-atmosphere' };
  } catch (e) {
    return { ok: false, groups: 0, error: e instanceof Error ? e.message.slice(0, 150) : String(e).slice(0, 150) };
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
  const logger = ctx?.logger ?? {};

  // ═══════════════════════════════════════════════════════════════════════
  // ★★ 2026-12-03 修（真 bug，面板被自己关死）：
  //
  //   原来这里第一行是 `if (!cfg.enabled) return undefined;` ——
  //   于是**关掉功能开关 ⇒ 设置面板端点也没注册 ⇒ 面板 404「读不到配置」⇒
  //   没法在 UI 里再打开它**。死锁。
  //
  //   实测：主人自己关掉 enabled 后，设置 → BnnBot 自治调度器 显示
  //   「读不到配置：HTTP 404（响应不是 JSON）」。
  //
  //   正确语义：**enabled 是「业务功能开关」，不是「插件存在与否」**。
  //   面板必须永远在 —— 否则关了就打不开。对比 bnnbotbox：它的
  //   installSettingsRoute 在 enabled 判断之前无条件执行，所以从没出过这个问题。
  //
  //   现在：面板先挂（无条件），enabled 只挡下面的调度/自检/升级逻辑。
  // ═══════════════════════════════════════════════════════════════════════
  try {
    installSettingsRoute(ctx, readResolved, logger, () => collectStatus(readResolved));
  } catch (err) {
    logger?.warn?.(`[bnnrealme] 设置面板挂载失败（不影响主功能）: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ── L1 功能总开关（按《插件开关规范》实现）──────────────────────────────
  //
  //   语义：`enabled: false` = **停掉一切业务**，只保留设置面板。
  //
  //   除了「不启动调度」，还必须**主动做两件事**，否则开关等于没关干净：
  //     ① 从任务中心 registry 摘掉执行器 —— 只「不注册」的话，
  //        tasks.json 里的配置还在 ⇒ 每 tick 判定到期 ⇒ 写 unknown-run 日志
  //        （box 那边实测一天几十条，纯烧 FUSE 写盘）
  //     ② 清掉自带定时器 —— 它可能在上一次 apply 时已启动（热重载场景）
  //
  //   详细规范：Bot/文档/开发手册/插件开关规范.md
  // ═══════════════════════════════════════════════════════════════════════
  if (!cfg.enabled) {
    // ① 摘执行器
    let removed = false;
    try {
      const key = Symbol.for('dsh.taskcenter.registry.v1');
      const reg = globalThis[key];
      if (reg && typeof reg.delete === 'function') removed = reg.delete(DAILY_RUN_KEY);
    } catch { /* 拿不到 registry 就算了 */ }

    // ② 停自带定时器
    let timerStopped = false;
    try {
      if (__fallbackTimer) { clearInterval(__fallbackTimer); __fallbackTimer = null; timerStopped = true; }
    } catch { /* ignore */ }
    // 复位挂载标记，让下次打开时能重新挂
    __mounted = false;

    logger?.info?.(`[bnnrealme] L1 总开关关闭（enabled=false）：业务全部停止，仅保留设置面板`
      + `（摘执行器=${removed}，停定时器=${timerStopped}）`);
    return undefined;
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

/** 每日调度的 run 键（须与 tasks.json 的 run 字段一致）。 */
const DAILY_RUN_KEY = 'bnnrealme-daily';
let __fallbackTimer = null;
let __mounted = false;

/**
 * 每日调度（2026-12-01 重写为**水位线模型**）。
 *
 * 旧实现三个致命缺陷（审计实测）：
 *   ① setInterval(once, 24h) 不立即执行 + __mounted 模块级布尔
 *      ⇒ 进程每次重建都要重新等满 24h，**永不补跑**
 *   ② 整轮丢失无痕迹（日报只有 3 份，全是人工点的）
 *   ③ 只看 engine.mode==='live' 就停兜底，但 live ≠ 会跑你的任务 ⇒ 任务真空
 *
 * 新模型：每次 tick 问「今天该跑的跑了吗」，状态落盘 schedule.json。
 * 两条驱动路径（引擎 / 自带定时器）都调同一个 tick()，水位线保证不重跑。
 *
 * @param {object} logger
 */
function mountDailyScheduler(logger) {
  if (__mounted) return;
  __mounted = true;

  const stateFile = join(pluginDataRoot(), 'state', 'schedule.json');
  const atOf = () => String(currentConfig?.dailyAt || '05:30');

  /** 一次 tick：判定 → 执行 → 记水位线。永不抛。 */
  const tick = async (reason) => {
    try {
      const S = scheduleMod();
      const prev = S.readScheduleState(stateFile);
      const nowMs = Date.now();
      const d = S.shouldRun({ nowMs, at: atOf(), state: prev });
      if (!d.run) return { ran: false, reason: d.reason };

      logger?.info?.(`[bnnrealme] 开始每日任务（触发=${reason || d.reason}）`);
      let ok = false;
      try {
        const result = await dailyRun(currentConfig);
        ok = result?.report?.ok !== false;
      } catch (e) {
        logger?.warn?.(`[bnnrealme] 每日任务失败: ${e instanceof Error ? e.message : String(e)}`);
      }

      // ★ 无论成败都更新水位线：失败也要记，否则每 15 分钟重试会刷爆日志。
      const fail = ok ? 0 : (Number(prev.consecutiveFail) || 0) + 1;
      S.writeScheduleState(stateFile, {
        lastRunAt: nowMs,
        lastRunDay: S.dayKeyOf(nowMs),
        lastResult: ok ? 'ok' : 'fail',
        consecutiveFail: fail,
        nextDueAt: S.dueAtOf(nowMs, atOf(), true),
        lastReason: d.reason,
      });
      logger?.info?.(`[bnnrealme] 每日任务完成：${ok ? 'ok' : 'fail'}（连续失败 ${fail}）`);
      return { ran: true, ok };
    } catch (e) {
      logger?.warn?.(`[bnnrealme] tick 异常: ${e instanceof Error ? e.message : String(e)}`);
      return { ran: false, reason: 'error' };
    }
  };

  // ① 启动即 tick：今天该跑没跑（刚启动/刚重启）就立刻补上 —— 旧实现最缺的一条
  void tick('startup');

  // ② 登记任务中心（引擎按 tasks.json 驱动；没这条任务就不会跑）
  try {
    const g = globalThis;
    const key = Symbol.for('dsh.taskcenter.registry.v1');
    if (!g[key] || typeof g[key] !== 'object') g[key] = new Map();
    const reg = g[key];
    if (!reg.has(DAILY_RUN_KEY)) {
      // ⚠️ 注册的 fn 必须**同步返回**（引擎不 await 任意 Promise 也行，但至少不抛）
      reg.set(DAILY_RUN_KEY, { fn: () => { void tick('engine'); return 'ok'; }, meta: { id: `plugin-${DAILY_RUN_KEY}`, owner: 'plugin' } });
    }
    logger?.info?.(`[bnnrealme] 每日任务已登记任务中心（run=${DAILY_RUN_KEY}）`);
  } catch { /* 登记失败不影响自带定时器 */ }

  // ③ 自带定时器：15 分钟探一次（水位线保证不会与引擎双跑）
  //    不需要再「猜引擎会不会跑我」——两条路径都走同一个 tick()。
  if (!__fallbackTimer) {
    __fallbackTimer = setInterval(() => { void tick('timer'); }, TICK_MS);
    __fallbackTimer.unref?.();
    logger?.info?.('[bnnrealme] 自带调度器已启动（15 分钟检查一次，水位线去重）');
  }
}

export { Config, resolveConfig, safeRestart, preflight, executeUpgrade, readIntent, reportDir, pluginDataRoot, qqbotPluginDir };
export default { name, inject, Config, apply, dailyRun, collectStatus, safeRestart, preflight, executeUpgrade };

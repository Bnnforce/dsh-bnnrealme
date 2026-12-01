/**
 * autonomy — 自主性编排（2026-12-01）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 主人原话：「以后我不维护了也可以按照规范主动创造维护」
 *
 * ── 核心约束（决定架构）────────────────────────────────────────────────────
 *
 *   realme 是**插件**的 `apply()`，**拿不到 `env.caps`** —— 而主动说话的唯一
 *   正规通道就是 `caps.wakeTo()`。所以 realme 不能自己叫人。
 *
 *   但两件事 realme 可以做：
 *     ① **登记 run 键到任务中心**（同进程同 Symbol，跨插件共享，契约已验证）
 *     ② **决策**：什么时候该做什么（读数据、算优先级、写指令文件）
 *
 *   ⇒ 分工：**realme 决策 + 扩展包 hook 执行**。
 *
 * ── 指令文件协议（两个插件之间的唯一耦合面）──────────────────────────────────
 *
 *   `{PERSONA_DATA_ROOT}/state/autonomy/<kind>.json`
 *   {
 *     "kind": "create|maintain|reflect",
 *     "at": 1796090000000,
 *     "reason": "为什么建议做这件事",
 *     "priority": 0-10,
 *     "payload": { ... }   // 可选的上下文
 *   }
 *
 *   为什么用文件而不是直接调用：
 *     · 两个插件**生命周期不同**（谁先 apply 不一定）
 *     · 文件是**异步解耦**的，扩展包 hook 随时可读，不需要对方在线
 *     · 天然可审计（谁在什么时候建议了什么）
 *
 * ── 安全边界（无人维护时必须更保守）──────────────────────────────────────────
 *   ① **只建议、不强推**：写指令文件 ≠ 一定执行，扩展包 hook 有自己的闸门
 *   ② **频率上限**：同类建议每天最多 N 次，防止自我放大
 *   ③ **一律可关闭**：`autonomyEnabled=false` 时完全不写
 *   ④ **绝不改配置/规则**：只产出「可以做什么」的建议
 * ═══════════════════════════════════════════════════════════════════════════
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** 建议种类。 */
export const KINDS = Object.freeze(['create', 'maintain', 'reflect']);

/**
 * 指令目录。
 * @param {string} personaDataRoot
 * @returns {string}
 */
export function inboxDir(dataRoot) {
  let root = String(dataRoot || '').trim();
  // ⚠️ 空 root 时 join('', ...) 会得到**相对路径**，写到进程 cwd —— 实测踩过。
  if (!root) return '';
  // ★ 容错：调用方可能传两种根，自动补全
  //   · qqbot 根（.../Bot/dshqqbot）→ 补 .qqbot-extensions/data
  //   · 已经是扩展包数据根（.../.qqbot-extensions/data）→ 原样用
  //
  // 为什么要这样：dailyRun 里 cfg.dataRoot 是 qqbot 根，而扩展包的 EXT_DATA
  // 是它下面的 .qqbot-extensions/data —— 两者差两段，不补就会写到
  // Bot/dshqqbot/autonomy-inbox（实测踩过这个坑）。
  if (!root.includes('.qqbot-extensions')) {
    root = join(root, '.qqbot-extensions', 'data');
  }
  return join(root, 'autonomy-inbox');
}

/**
 * 原子写一个建议。
 *
 * @param {string} personaDataRoot
 * @param {{kind:string, reason?:string, priority?:number, payload?:object, at?:number}} advice
 * @returns {{ok:boolean, file?:string, error?:string}}
 */
export function writeAdvice(personaDataRoot, advice) {
  try {
    const kind = String(advice?.kind || '').trim();
    if (!KINDS.includes(kind)) return { ok: false, error: 'bad-kind' };
    const dir = inboxDir(personaDataRoot);
    if (!dir) return { ok: false, error: 'no-root' };
    mkdirSync(dir, { recursive: true });
    const at = Number(advice?.at) || Date.now();
    const file = join(dir, `${kind}.json`);
    const body = {
      kind,
      at,
      reason: String(advice?.reason || '').slice(0, 300),
      priority: Math.max(0, Math.min(10, Number(advice?.priority) || 5)),
      payload: advice?.payload && typeof advice.payload === 'object' ? advice.payload : {},
    };
    const tmp = file + '.tmp';
    writeFileSync(tmp, JSON.stringify(body, null, 2) + '\n', 'utf8');
    renameSync(tmp, file);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 读一个建议（不存在返回 null）。
 * @param {string} personaDataRoot
 * @param {string} kind
 * @returns {object|null}
 */
export function readAdvice(personaDataRoot, kind) {
  try {
    const f = join(inboxDir(personaDataRoot), `${String(kind)}.json`);
    if (!existsSync(f)) return null;
    const j = JSON.parse(readFileSync(f, 'utf8'));
    return j && typeof j === 'object' ? j : null;
  } catch { return null; }
}

/**
 * 消费（读后删）一个建议。扩展包 hook 用这个，保证只处理一次。
 * @param {string} personaDataRoot
 * @param {string} kind
 * @returns {object|null}
 */
export function consumeAdvice(personaDataRoot, kind) {
  const a = readAdvice(personaDataRoot, kind);
  if (!a) return null;
  try { unlinkSync(join(inboxDir(personaDataRoot), `${String(kind)}.json`)) } catch { /* ignore */ }
  return a;
}

// ─────────────────────── 频率闸门 ───────────────────────

/**
 * 今天还能不能提这类建议。
 *
 * 无人维护时**更要防自我放大**：如果每 15 分钟写一条 create 建议，
 * 扩展包 hook 每轮都执行，会变成无休止的自我驱动。
 *
 * @param {string} personaDataRoot
 * @param {string} kind
 * @param {{dailyMax?:number, now?:number}} [opts]
 * @returns {{allowed:boolean, used:number, max:number}}
 */
export function canAdviseToday(personaDataRoot, kind, opts = {}) {
  const max = Number(opts.dailyMax) > 0 ? Number(opts.dailyMax) : 2;
  const now = Number(opts.now) || Date.now();
  const p = join(inboxDir(personaDataRoot), 'ledger.json');
  let ledger = {};
  try {
    if (existsSync(p)) ledger = JSON.parse(readFileSync(p, 'utf8')) || {};
  } catch { ledger = {}; }
  const day = dayKeyOf(now);
  const bucket = ledger[day] && typeof ledger[day] === 'object' ? ledger[day] : {};
  const used = Number(bucket[kind]) || 0;
  return { allowed: used < max, used, max };
}

/**
 * 记一次建议（累加当日计数，只保留最近 7 天）。
 * @param {string} personaDataRoot
 * @param {string} kind
 * @param {number} [now]
 * @returns {boolean}
 */
export function recordAdvice(personaDataRoot, kind, now) {
  try {
    const dir = inboxDir(personaDataRoot);
    const p = join(dir, 'ledger.json');
    let ledger = {};
    try { if (existsSync(p)) ledger = JSON.parse(readFileSync(p, 'utf8')) || {} } catch { ledger = {} }
    const nowMs = Number(now) || Date.now();
    const day = dayKeyOf(nowMs);
    if (!ledger[day] || typeof ledger[day] !== 'object') ledger[day] = {};
    ledger[day][String(kind)] = (Number(ledger[day][String(kind)]) || 0) + 1;
    // 只留 7 天
    const cutoff = dayKeyOf(nowMs - 7 * 86400000);
    for (const k of Object.keys(ledger)) if (k < cutoff) delete ledger[k];
    mkdirSync(dir, { recursive: true });
    const tmp = p + '.tmp';
    writeFileSync(tmp, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
    renameSync(tmp, p);
    return true;
  } catch { return false; }
}

/** 本地日期键。 */
function dayKeyOf(nowMs) {
  const d = new Date(Number(nowMs) || Date.now());
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

// ─────────────────────── 去重与演化 ───────────────────────

/**
 * 判断这条建议是否与最近提过的**重复**。
 *
 * ★ 2026-12-01 新增。为什么需要：
 *   没有去重时，同一个原因（比如「上游有新版」）会**每天重复提**，
 *   直到问题被解决 —— 但如果没有解决，就会变成无意义的重复唤醒，
 *   每次唤醒都是一轮 LLM 消耗。
 *
 * 判据：**同类 + 同一 reason 指纹**在最近 N 天内提过就跳过。
 *   只对 reason 做归一化指纹（去数字/空白），这样「上游有新版 1.13.42」
 *   和「上游有新版 1.13.43」会被当成同一类，避免升级小版本就重复吵。
 *
 * @param {string} dataRoot
 * @param {string} kind
 * @param {string} reason
 * @param {{withinDays?:number, now?:number}} [opts]
 * @returns {{duplicate:boolean, lastDay?:string, hits?:number}}
 */
export function isDuplicate(dataRoot, kind, reason, opts = {}) {
  const within = Number(opts.withinDays) > 0 ? Number(opts.withinDays) : 3;
  const now = Number(opts.now) || Date.now();
  try {
    const p = join(inboxDir(dataRoot), 'history.json');
    if (!existsSync(p)) return { duplicate: false };
    const hist = JSON.parse(readFileSync(p, 'utf8')) || {};
    const fp = fingerprintOf(reason);
    const key = String(kind) + ':' + fp;
    const rec = hist[key];
    if (!rec) return { duplicate: false };
    const lastAt = Number(rec.at) || 0;
    if (!lastAt) return { duplicate: false };
    const ageDays = (now - lastAt) / 86400000;
    if (ageDays > within) return { duplicate: false, lastDay: rec.day, hits: rec.hits };
    return { duplicate: true, lastDay: rec.day, hits: Number(rec.hits) || 1 };
  } catch { return { duplicate: false }; }
}

/**
 * 记一次建议到历史（用于去重）。
 * @param {string} dataRoot
 * @param {string} kind
 * @param {string} reason
 * @param {number} [now]
 * @returns {boolean}
 */
export function recordHistory(dataRoot, kind, reason, now) {
  try {
    const dir = inboxDir(dataRoot);
    if (!dir) return false;
    mkdirSync(dir, { recursive: true });
    const p = join(dir, 'history.json');
    let hist = {};
    try { if (existsSync(p)) hist = JSON.parse(readFileSync(p, 'utf8')) || {} } catch { hist = {} }
    const nowMs = Number(now) || Date.now();
    const key = String(kind) + ':' + fingerprintOf(reason);
    const prev = hist[key] || {};
    hist[key] = {
      day: dayKeyOf(nowMs),
      at: nowMs,
      hits: (Number(prev.hits) || 0) + 1,
    };
    // 只留最近 30 条（防止无限增长）
    const entries = Object.entries(hist).sort((a, b) => (Number(b[1]?.at) || 0) - (Number(a[1]?.at) || 0));
    const trimmed = Object.fromEntries(entries.slice(0, 30));
    const tmp = p + '.tmp';
    writeFileSync(tmp, JSON.stringify(trimmed, null, 2) + '\n', 'utf8');
    renameSync(tmp, p);
    return true;
  } catch { return false; }
}

/**
 * reason 指纹：去掉数字、标点、空白，只留骨架。
 *
 * 目的：让「上游有新版 1.13.42」与「上游有新版 1.13.43」视为同一类。
 *
 * @param {string} reason
 * @returns {string}
 */
export function fingerprintOf(reason) {
  return String(reason || '')
    .replace(/\d+/g, '#')
    .replace(/[\s\p{P}]+/gu, '')
    .toLowerCase()
    .slice(0, 120);
}

export default {
  KINDS, inboxDir, writeAdvice, readAdvice, consumeAdvice,
  canAdviseToday, recordAdvice, isDuplicate, recordHistory, fingerprintOf,
};

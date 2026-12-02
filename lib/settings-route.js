/**
 * settings-route — DSH 设置面板的读/写端点（宿主侧）
 *
 * 移植自 dsh-bnnbotbox/lib/settings-route.js（已验证），改了：
 *   · 路径前缀 /bnnrealme/*
 *   · 字段白名单换成 bnnrealme 的 Config
 *   · 增加 /status 只读状态端点（自检/上游/日报）
 *
 * ── 必须遵守的 5 个坑（bnnbotbox 踩过）─────────────────────────────────────
 *   ① 路由不能放 /api（被 client-connection 的 prefix 霸占）
 *   ② 必须走 ctx.inject(['webServer'], ...)，不能 ctx.get
 *   ③ webServer.register 要放 webCtx.effect() 里，否则注册完被删（404）
 *   ④ 口令存 globalThis Symbol 跨重启存活
 *   ⑤ 配置写走 configEditor.edit，绝不手改 cordis.patch.yml
 * ═══════════════════════════════════════════════════════════════════════════
 */
import { randomUUID } from 'node:crypto';
// ★ 2026-12-02：口令要落盘（跨引擎重启不变）。见 settingsToken() 的注释。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export const TOKEN_GLOBAL = '__DSH_BNNREALME_TOKEN__';
export const ROUTE_PATH = '/bnnrealme/config';
export const STATUS_PATH = '/bnnrealme/status';
export const HANDSHAKE_PATH = '/bnnrealme/handshake';
const HEADER = 'x-bnnrealme-token';
const SAVE_FEEDBACK_MS = 6000;
const TOKEN_SLOT = Symbol.for('dsh-bnnrealme.settings-token');

/**
 * 口令文件路径（本插件自己的数据根下，不新造目录）。
 * @returns {string}
 */
function tokenFile() {
  try {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh');
    return join(home, 'data', 'dsh-bnnrealme', 'state', 'settings-token.txt');
  } catch {
    return '';
  }
}

/** 读持久化口令（不存在/不合法返回空）。 */
function readTokenFile() {
  try {
    const p = tokenFile();
    if (!p || !existsSync(p)) return '';
    const t = readFileSync(p, 'utf8').trim();
    // 只认 UUID 形状，别把损坏内容当口令（会变成「谁都对不上」的静默故障）
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) ? t : '';
  } catch {
    return '';
  }
}

/** 写持久化口令（失败静默 —— 降级成进程内值，不影响功能）。 */
function writeTokenFile(t) {
  try {
    const p = tokenFile();
    if (!p) return false;
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, t + '\n', { encoding: 'utf8', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/**
 * 口令：**跨引擎重启不变**（2026-12-02 修）。
 *
 * ── 原来错在哪 ──────────────────────────────────────────────────────────────
 *
 *   只存 globalThis 的 Symbol：
 *     · 插件热重载 → 同进程，值还在 → 没事
 *     · **引擎重启 → 新进程 → 新口令**
 *   而设置页是浏览器里**已经加载好**的页面，拿的还是旧口令 ⇒
 *   页面显示「读不到配置：缺少有效令牌」，刷新页面才好。
 *
 * ── 现在 ────────────────────────────────────────────────────────────────────
 *
 *   落盘到 `{DSH_HOME}/data/dsh-bnnrealme/state/settings-token.txt`（0600）。
 *   同一 DSH_HOME 下永远是同一个口令，引擎重启不再轮换。
 *   读/写失败降级成进程内随机值（安全边界不变，只是退回旧行为）。
 *
 * 顺序：进程内 Symbol → 磁盘 → 新生成并落盘。
 */
export function settingsToken() {
  const g = globalThis;
  if (typeof g[TOKEN_SLOT] === 'string' && g[TOKEN_SLOT]) return g[TOKEN_SLOT];

  const fromDisk = readTokenFile();
  if (fromDisk) {
    g[TOKEN_SLOT] = fromDisk;
    return fromDisk;
  }

  const fresh = randomUUID();
  writeTokenFile(fresh);
  g[TOKEN_SLOT] = fresh;
  return fresh;
}

/** 字段白名单（与 lib/config.js 对齐）。 */
export const FIELDS = [
  { key: 'enabled', kind: 'boolean', group: 'basic', label: '总开关',
    hint: '关掉后自治调度整体停用（QQ 通道仍工作）' },
  // ★ 2026-12-02 补（开源扫描发现）：config.js 有 schema 但面板不可见
  { key: 'autonomyEnabled', kind: 'boolean', group: 'basic', label: '自主创作',
    hint: '允许她自己提改代码/维护的建议（扩展包 autonomy-inbox 消费）' },
  { key: 'autoUpgrade', kind: 'boolean', group: 'upgrade', label: '自动升级',
    hint: '仅 patch 级自动执行；minor/major 只报告' },
  { key: 'dryRun', kind: 'boolean', group: 'upgrade', label: '只演练不执行',
    hint: '开启后不真的装包（建议保持开启直到你确认没问题）' },
  { key: 'profileDir', kind: 'path', group: 'upgrade', label: 'profile 目录',
    hint: 'pnpm add 的执行目录；留空 = 自动探测' },
  { key: 'repoRoot', kind: 'path', group: 'upgrade', label: '仓库根目录',
    hint: '升级后同步各仓库版本声明' },
  { key: 'extensionPackPath', kind: 'path', group: 'insight', label: '扩展包路径',
    hint: 'bnn-custom 路径（群聊理解任务）；留空 = 跳过' },
  { key: 'dataRoot', kind: 'path', group: 'insight', label: 'QQ 数据根',
    hint: '传给群聊理解任务' },
  { key: 'backupDir', kind: 'path', group: 'restart', label: '备份目录',
    hint: '重启前 tar cf 备份位置；留空 = 不备份（不建议）' },
  { key: 'stateDir', kind: 'path', group: 'restart', label: '状态目录',
    hint: '重启意图文件存放处（guard.sh 靠它判断）' },
  { key: 'guardEnabled', kind: 'boolean', group: 'restart', label: '守护进程（未实现）',
    hint: '⚠️ 暂未实现：需要 root 且要常驻进程。当前只做 pgrep 探活，不会拉起。改这个开关没有效果。' },
  { key: 'selfcheckLevel', kind: 'string', group: 'basic', label: '自检级别',
    hint: 'quick=preflight+release（约7秒，默认）｜full=含全部 mock（约2.5分钟，每周/发布前用）' },
  { key: 'dailyAt', kind: 'string', group: 'basic', label: '每日时刻',
    hint: '每日任务计划时刻，本地时区 HH:MM（默认 05:30）' },
  { key: 'notes', kind: 'string', group: 'basic', label: '日报备注',
    hint: '写进每天日报的备注' },
];

export const GROUPS = [
  { id: 'basic', label: '基础', desc: '总开关与备注' },
  { id: 'upgrade', label: '上游升级', desc: 'qqbot 插件自动升级策略' },
  { id: 'insight', label: '群聊理解', desc: '群氛围分析与数据路径' },
  { id: 'restart', label: '重启与守护', desc: '安全重启、备份、守护进程' },
];

const FIELDS_BY_KEY = new Map(FIELDS.map((f) => [f.key, f]));

export function pickFields(resolved) {
  const out = {};
  for (const f of FIELDS) {
    out[f.key] = resolved?.[f.key] === undefined ? null : resolved[f.key];
  }
  return out;
}

export function sanitizePatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是对象' };
  }
  const patch = {};
  for (const [k, v] of Object.entries(input)) {
    const field = FIELDS_BY_KEY.get(k);
    if (!field) return { ok: false, error: `不支持的字段：${k}` };
    if (field.kind === 'boolean') {
      if (typeof v !== 'boolean') return { ok: false, error: `${field.label} 必须是布尔值` };
      patch[k] = v;
    } else {
      if (typeof v !== 'string') return { ok: false, error: `${field.label} 必须是字符串` };
      patch[k] = v.trim();
    }
  }
  return { ok: true, patch };
}

export function isLoopback(address) {
  const a = String(address || '');
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

export function isSameOriginPage(req) {
  const site = String(req?.headers?.['sec-fetch-site'] ?? '').toLowerCase();
  if (site === 'same-origin' || site === 'none') return true;
  const ref = String(req?.headers?.referer ?? '');
  if (!ref) return false;
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(ref);
}

function reply(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createHandshakeHandler({ token }) {
  return async function handler(req, res) {
    if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { ok: false, error: '仅限本机访问' });
    if (!isSameOriginPage(req)) return reply(res, 403, { ok: false, error: '仅限本机页面调用' });
    return reply(res, 200, { ok: true, token });
  };
}

/**
 * 主端点：GET 读配置 / POST 写配置。
 */
export function createHandler({ readResolved, save, token }) {
  return async function handler(req, res) {
    try {
      if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { ok: false, error: '仅限本机访问' });
      if (String(req.headers[HEADER] || '') !== token) return reply(res, 403, { ok: false, error: '缺少有效令牌' });

      if (req.method === 'GET') {
        return reply(res, 200, { ok: true, fields: FIELDS, groups: GROUPS, values: pickFields(readResolved()) });
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST');
        return reply(res, 405, { ok: false, error: '只支持 GET / POST' });
      }

      const raw = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(raw || '{}'); } catch { return reply(res, 400, { ok: false, error: '请求体不是合法 JSON' }); }
      const clean = sanitizePatch(parsed?.patch ?? parsed);
      if (!clean.ok) return reply(res, 400, { ok: false, error: clean.error });
      if (Object.keys(clean.patch).length === 0) return reply(res, 400, { ok: false, error: '没有要改的字段' });

      const task = save((current) => ({ ...current, ...clean.patch }));
      const outcome = await Promise.race([
        task.then(() => 'done', (err) => ({ err })),
        new Promise((r) => setTimeout(() => r('pending'), SAVE_FEEDBACK_MS)),
      ]);
      if (outcome && typeof outcome === 'object' && 'err' in outcome) {
        const e = outcome.err;
        return reply(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
      if (outcome === 'pending') {
        Promise.resolve(task).catch(() => {});
        return reply(res, 202, { ok: true, pending: true, saved: clean.patch,
          note: '已提交，插件正在重启以应用配置' });
      }
      return reply(res, 200, { ok: true, saved: clean.patch });
    } catch (err) {
      return reply(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  };
}

/**
 * 状态端点：只读，返回自检/上游/日报/守护状态。
 */
export function createStatusHandler({ token, collectStatus }) {
  return async function handler(req, res) {
    try {
      if (!isLoopback(req.socket?.remoteAddress)) return reply(res, 403, { ok: false, error: '仅限本机访问' });
      if (String(req.headers[HEADER] || '') !== token) return reply(res, 403, { ok: false, error: '缺少有效令牌' });
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET');
        return reply(res, 405, { ok: false, error: '只支持 GET' });
      }
      const status = await collectStatus();
      return reply(res, 200, { ok: true, status });
    } catch (err) {
      return reply(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  };
}

/**
 * 安装端点（必须走 ctx.inject）。
 */
export function installSettingsRoute(ctx, readResolved, logger, collectStatusFn) {
  const token = settingsToken();
  let installed = false;

  try {
    if (typeof ctx?.on === 'function') {
      ctx.on('webserver/index-inject', (table) => {
        if (!Array.isArray(table)) return;
        table.push({ kind: 'global', name: TOKEN_GLOBAL, value: token });
      });
    }
  } catch { /* 注入尽力而为，失败有握手兜底 */ }

  const mount = (webCtx) => {
    if (installed) return;
    if (!webCtx || typeof webCtx.webServer?.register !== 'function') {
      logger?.warn?.('[bnnrealme] 设置端点挂载失败：webServer.register 不可用');
      return;
    }
    try {
      const entry = ctx?.fiber?.entry;
      const editor = () => {
        try { return typeof webCtx.get === 'function' ? webCtx.get('configEditor') : undefined; }
        catch { return undefined; }
      };
      const save = async (change) => {
        const ed = editor();
        if (entry === undefined || !ed) throw new Error('这个 profile 不支持保存配置（没有 configEditor）');
        await ed.edit(entry, change);
      };

      const cfgHandler = createHandler({ readResolved, save, token });
      const statusHandler = createStatusHandler({
        token,
        collectStatus: typeof collectStatusFn === 'function' ? collectStatusFn : async () => ({}),
      });
      const hsHandler = createHandshakeHandler({ token });

      webCtx.effect(() => {
        const off1 = webCtx.webServer.register({ kind: 'exact', path: ROUTE_PATH, handler: cfgHandler });
        const off2 = webCtx.webServer.register({ kind: 'exact', path: STATUS_PATH, handler: statusHandler });
        const off3 = webCtx.webServer.register({ kind: 'exact', path: HANDSHAKE_PATH, handler: hsHandler });
        return () => { off1?.(); off2?.(); off3?.(); };
      }, 'bnnrealme: settings routes');
      installed = true;
      logger?.info?.(`[bnnrealme] 设置端点已挂载：${ROUTE_PATH} / ${STATUS_PATH}`);
    } catch (err) {
      logger?.warn?.(`[bnnrealme] 端点挂载异常：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // 必须走 ctx.inject（坑②）
  try {
    if (typeof ctx?.inject === 'function') {
      ctx.inject(['webServer'], (webCtx) => { mount(webCtx); });
    }
  } catch (err) {
    logger?.warn?.(`[bnnrealme] ctx.inject 失败：${err instanceof Error ? err.message : String(err)}`);
  }

  return () => { installed = false; };
}

export default {
  TOKEN_GLOBAL, ROUTE_PATH, STATUS_PATH, HANDSHAKE_PATH,
  FIELDS, GROUPS, settingsToken, pickFields, sanitizePatch,
  isLoopback, isSameOriginPage, createHandler, createStatusHandler,
  createHandshakeHandler, installSettingsRoute,
};

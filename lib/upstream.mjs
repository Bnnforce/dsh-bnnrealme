/**
 * upstream — 上游升级检查（qqbot 插件，不碰 DSH 运行时）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 规则（主人已定）：
 *   · patch 级（1.13.x → 1.13.y）→ 自动升级 + 三道关
 *   · minor 级（1.13 → 1.14）→ 只报告（可能有 breaking）
 *   · major 级（1.x → 2.x）→ 只报告
 *   · DSH 运行时 → 绝不自动升级（主人找人搞）
 * ═══════════════════════════════════════════════════════════════════════════
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { qqbotPluginDir } from './paths.mjs';

/** npmmirror registry（实测可达）。 */
const REGISTRY = 'https://registry.npmmirror.com';
const PACKAGE = '@zaofan/dsh-qqbot';

/**
 * 查 npm 最新版本（纯网络，失败返回 null）。
 *
 * @returns {Promise<string|null>}
 */
export async function fetchLatestVersion() {
  try {
    const res = await fetch(`${REGISTRY}/${PACKAGE.replace('/', '%2F')}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    return String(j?.['dist-tags']?.latest ?? '').trim() || null;
  } catch {
    return null;
  }
}

/**
 * 读当前安装的 qqbot 版本。
 *
 * @returns {string|null}
 */
export function readCurrentVersion() {
  try {
    const p = join(qqbotPluginDir(), 'package.json');
    const j = JSON.parse(readFileSync(p, 'utf8'));
    return String(j?.version ?? '').trim() || null;
  } catch {
    return null;
  }
}

/**
 * 解析版本段。
 *
 * @param {string} v
 * @returns {{major:number, minor:number, patch:number}|null}
 */
export function parseVersion(v) {
  const m = String(v ?? '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/**
 * 判断升级级别。
 *
 * @param {string} current
 * @param {string} latest
 * @returns {{action:'none'|'upgrade'|'report', level:'patch'|'minor'|'major'|'same', current, latest}}
 */
export function decideUpgrade(current, latest) {
  const c = parseVersion(current);
  const l = parseVersion(latest);
  if (!c || !l) return { action: 'none', level: 'same', current, latest };
  if (l.major === c.major && l.minor === c.minor && l.patch === c.patch) {
    return { action: 'none', level: 'same', current, latest };
  }
  if (l.major > c.major) return { action: 'report', level: 'major', current, latest };
  if (l.minor > c.minor) return { action: 'report', level: 'minor', current, latest };
  if (l.patch > c.patch) return { action: 'upgrade', level: 'patch', current, latest };
  return { action: 'none', level: 'same', current, latest };
}

/**
 * 检查上游（查版本 + 判断，不执行升级）。
 *
 * @returns {Promise<{ok:boolean, current:string|null, latest:string|null, decision:object, error?:string}>}
 */
export async function checkUpstream() {
  const current = readCurrentVersion();
  const latest = await fetchLatestVersion();
  if (!current) return { ok: false, current, latest, decision: { action: 'none', level: 'same' }, error: '读不到当前版本' };
  if (!latest) return { ok: false, current, latest, decision: { action: 'none', level: 'same' }, error: '查不到最新版本' };
  const decision = decideUpgrade(current, latest);
  return { ok: true, current, latest, decision };
}

export default { fetchLatestVersion, readCurrentVersion, parseVersion, decideUpgrade, checkUpstream };

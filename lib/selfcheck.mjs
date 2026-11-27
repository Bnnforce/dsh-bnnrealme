/**
 * selfcheck — 每日自检（跑三个脚本，解析退出码）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 三个脚本都有退出码（process.exitCode = 1 表示失败），可可靠判断。
 * 全部用 child_process + 超时，不阻塞主链。
 * ═══════════════════════════════════════════════════════════════════════════
 */
import { execFile } from 'node:child_process';
import { checkScripts } from './paths.mjs';

/** 单脚本超时（毫秒）。 */
const DEFAULT_TIMEOUT = 300_000;

/**
 * 跑一个脚本，返回结构化结果（纯 promise，永不 reject）。
 *
 * @param {string} script 绝对路径
 * @param {number} [timeoutMs]
 * @returns {Promise<{name:string, ok:boolean, code:number|null, tail:string, error?:string}>}
 */
export function runScript(script, timeoutMs = DEFAULT_TIMEOUT) {
  return new Promise((resolve) => {
    execFile('node', [script], {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      const code = err && typeof err.code === 'number' ? err.code : (err ? 1 : 0);
      const tail = String(stdout || '').trim().split('\n').slice(-5).join('\n');
      resolve({
        name: script.split('/').pop(),
        ok: code === 0,
        code,
        tail,
        error: err ? String(err.message || '').slice(0, 200) : '',
      });
    });
  });
}

/**
 * 跑全部自检。
 *
 * @returns {Promise<{ok:boolean, checks:Array<object>, summary:string}>}
 */
export async function runAllChecks(timeoutMs = DEFAULT_TIMEOUT) {
  const scripts = checkScripts();
  const checks = [];
  for (const s of [scripts.runAll, scripts.preflight, scripts.release]) {
    const r = await runScript(s, timeoutMs);
    checks.push(r);
  }
  const ok = checks.every((c) => c.ok);
  const summary = ok
    ? '全部通过'
    : `失败 ${checks.filter((c) => !c.ok).length} 项：${checks.filter((c) => !c.ok).map((c) => c.name).join(', ')}`;
  return { ok, checks, summary };
}

export default { runScript, runAllChecks };

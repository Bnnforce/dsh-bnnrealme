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
 * @returns {Promise<{name:string, ok:boolean, code:number|null, tail:string, full:string, failures:string[], rootCause:string[], error?:string}>}
 */
export function runScript(script, timeoutMs = DEFAULT_TIMEOUT) {
  return new Promise((resolve) => {
    execFile('node', [script], {
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      const code = err && typeof err.code === 'number' ? err.code : (err ? 1 : 0);
      const out = String(stdout || '').trim();
      const errOut = String(stderr || '').trim();
      const tail = out.split('\n').slice(-5).join('\n');

      // ★★ 2026-11-29 修（主人要「她能自己活着」）：
      //
      //   原来只存最后 5 行（tail）—— 她只看得到「有 5 个临时文件堆着」，
      //   看不到「原子写异常」这个**根因**。于是她只会删垃圾，下次还犯。
      //
      //   现在存三样：
      //     · full       完整输出（她可以自己读）
      //     · failures   提取出的失败行
      //     · rootCause  失败行里的「原因」部分
      const full = out + (errOut ? '\n[stderr]\n' + errOut : '');

      // 只抓真失败行：不含 ✓ 开头的（那是通过的）
      const failures = full
        .split('\n')
        .filter((l) => !/^\s*[✓√]/.test(l))
        .filter((l) => /[\u2717\u274c\u00d7]|失败|错误|error|Error|not found|Cannot/.test(l))
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 20);

      const rootCause = failures
        // 只保留真正指出问题的行（排除「N 个错误」这种汇总）
        .filter((l) => !/^结果[:：]/.test(l))
        .map((l) => {
          const m = l.match(/[（(]([^)）]{4,80})[)）]\s*$/) || l.match(/[:：]\s*(.{4,80})$/);
          return m ? m[1].trim() : l.replace(/^[\u2717\u274c\u00d7\s]+/, '').slice(0, 80);
        })
        .filter(Boolean)
        .slice(0, 10);

      resolve({
        name: script.split('/').pop(),
        ok: code === 0,
        code,
        tail,
        full,
        failures,
        rootCause,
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
  const bad = checks.filter((c) => !c.ok);
  // ★ 2026-11-29：摘要带上根因，不只点名（她需要知道「为什么」）
  const parts = bad.map((c) => {
    const rc = Array.isArray(c.rootCause) && c.rootCause.length
      ? '（' + c.rootCause.slice(0, 3).join(' / ') + '）'
      : '';
    return c.name + rc;
  });
  const summary = ok ? '全部通过' : '失败 ' + bad.length + ' 项：' + parts.join('; ');
  return { ok, checks, summary };
}

export default { runScript, runAllChecks };

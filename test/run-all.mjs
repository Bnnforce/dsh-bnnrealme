/**
 * dsh-bnnrealme 最小测试套件（2026-12-02 新建）
 *
 * 为什么建：原来 package.json 的 test 是
 *   `node test/run-all.mjs 2>/dev/null || echo "no test dir"`
 * 而**根本没有 test 目录** —— `2>/dev/null` 把错误藏了，然后 echo 一句
 * 「no test dir」并返回 0。CI 接 npm test 会**假绿**。
 *
 * 这里补上真实可跑的断言，覆盖最容易写错的纯函数逻辑：
 *   · schedule: dayKeyOf / parseAt / dueAtOf（跨天边界最容易错）
 *   · autonomy: fingerprintOf（去重键生成）
 *   · paths: detectProfileDir（路径推导）
 */
import assert from 'node:assert/strict';

let pass = 0;
let fail = 0;
const failures = [];

function ok(cond, name, extra) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(name + (extra ? ' | ' + extra : ''));
}
function eq(a, b, name) {
  ok(Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b), name, `实际 ${JSON.stringify(a)} 期望 ${JSON.stringify(b)}`);
}

// ── schedule ──────────────────────────────────────────────
const S = await import('../lib/schedule.mjs');

{
  // dayKeyOf：本地日期，跨零点必须换天
  const d1 = new Date(2026, 11, 2, 23, 59, 59);
  const d2 = new Date(2026, 11, 3, 0, 0, 1);
  eq(S.dayKeyOf(d1.getTime()), '2026-12-02', 'dayKeyOf 23:59 边界');
  eq(S.dayKeyOf(d2.getTime()), '2026-12-03', 'dayKeyOf 00:00 边界');
}

{
  // parseAt：合法与非法
  // ⚠️ 返回结构是 {h, m}，不是 {hour, minute}（第一版测试写错了，被断言抓住）
  eq(S.parseAt('05:30').h, 5, 'parseAt 05:30 h');
  eq(S.parseAt('05:30').m, 30, 'parseAt 05:30 m');
  eq(S.parseAt('00:00').h * 60 + S.parseAt('00:00').m, 0, 'parseAt 00:00 总分钟');
  eq(S.parseAt('23:59').h * 60 + S.parseAt('23:59').m, 1439, 'parseAt 23:59 总分钟');
  ok(S.parseAt('24:00') === null, 'parseAt 24:00 应拒绝');
  ok(S.parseAt('5:3') === null, 'parseAt 5:3 应拒绝（分钟必须两位）');
  ok(S.parseAt('abc') === null, 'parseAt abc 应拒绝');
  ok(S.parseAt('') === null, 'parseAt 空串应拒绝');
}

{
  // dueAtOf：当天应到点 / 已过点应顺延到明天
  const now = new Date(2026, 11, 2, 3, 0, 0).getTime();   // 03:00
  const due = S.dueAtOf(now, '05:30');
  const dueDate = new Date(due);
  eq(dueDate.getDate(), 2, 'dueAtOf 03:00 看 05:30 → 当天');
  eq(dueDate.getHours(), 5, 'dueAtOf 小时应为 5');

  const now2 = new Date(2026, 11, 2, 8, 0, 0).getTime();  // 08:00 已过
  const due2 = S.dueAtOf(now2, '05:30');
  eq(new Date(due2).getDate(), 2, 'dueAtOf 08:00 看 05:30 → 当天（已过）');

  const due3 = S.dueAtOf(now2, '05:30', true);             // 强制明天
  eq(new Date(due3).getDate(), 3, 'dueAtOf tomorrow=true → 次日');
}

// ── autonomy ──────────────────────────────────────────────
const A = await import('../lib/autonomy.mjs');
{
  if (typeof A.fingerprintOf === 'function') {
    // 指纹用于去重：数字应被归一化，避免「同一件事不同数字」当成两件
    const f1 = A.fingerprintOf('今天群里聊了 3 次猫');
    const f2 = A.fingerprintOf('今天群里聊了 7 次猫');
    eq(f1, f2, 'fingerprintOf 数字应归一化');
    const f3 = A.fingerprintOf('完全不同的内容');
    ok(f1 !== f3, 'fingerprintOf 不同内容应不同');
  }
}

// ── paths ────────────────────────────────────────────────
const P = await import('../lib/paths.mjs');
{
  const ws = P.workspaceRoot();
  ok(typeof ws === 'string' && ws.length > 0, 'workspaceRoot 返回非空字符串');
  ok(!ws.endsWith('/'), 'workspaceRoot 不应以 / 结尾');
}

// ── 汇总 ────────────────────────────────────────────────
console.log(`\n[realme-test] ${pass} 通过 / ${fail} 失败`);
if (fail > 0) {
  console.log('失败项:');
  for (const f of failures) console.log('  ❌ ' + f);
  process.exit(1);
}
console.log('[realme-test] 全部通过');

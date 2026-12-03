import { pathToFileURL } from 'node:url';
let pass = 0, fail = 0;
const ok = (c, n, x) => (c ? (pass++, console.log('  ✅', n)) : (fail++, console.log('  ❌', n, x ? '| ' + x : '')));

const m = await import(pathToFileURL('/data/data/com.dsharnessmobile.shell/files/home/.dsh/plugins/dsh-bnnrealme/lib/index.js').href);

console.log('=== L1 总开关：enabled=false 时必须停一切业务 ===');
{
  const logs = [];
  const reg = new Map([['bnnrealme-daily', {}]]);
  globalThis[Symbol.for('dsh.taskcenter.registry.v1')] = reg;

  const ctx = {
    logger: { info: (s) => logs.push(s), warn: (s) => logs.push(s) },
    fiber: { entry: { options: { id: 'bnnrealme' } } },
    on: () => {}, inject: () => {}, get: () => undefined,
  };

  const ret = m.apply(ctx, { enabled: false });
  ok(ret === undefined, 'apply 返回 undefined');
  ok(reg.size === 0, '★ 每日任务执行器已摘除', '剩余 ' + reg.size);
  ok(logs.some((s) => /L1 总开关关闭/.test(s)), '有明确的关闭日志');
  ok(logs.some((s) => /摘执行器=true/.test(s)), '日志记录摘除成功');
}

console.log('=== 面板仍然挂载（否则关了打不开 = 死锁）===');
{
  const logs = [];
  let injected = false;
  const ctx = {
    logger: { info: (s) => logs.push(s), warn: (s) => logs.push(s) },
    fiber: { entry: { options: { id: 'bnnrealme' } } },
    on: () => {},
    inject: (deps, cb) => { injected = true; /* 不执行 cb，避免真挂 */ },
    get: () => undefined,
  };
  m.apply(ctx, { enabled: false });
  ok(injected, '★ enabled=false 时仍然走了 inject（设置面板挂载路径）');
}

console.log('');
console.log('[realme-switch-test] ' + pass + ' 通过 / ' + fail + ' 失败');
if (fail > 0) process.exit(1);

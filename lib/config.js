/**
 * config — 单一 schema 出口（对照 bnnbotbox 的写法）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * A 类：dailyRun(config) 已实际读取的入参
 * B 类：safeRestart 的参数提升为可配置
 *
 * ⚠️ 早前版本没有 schema，apply(ctx, config) 只 return ctx，
 *    dailyRun 的 config 全靠命令调用时传 —— 于是设置面板里什么都看不到。
 *    这里补上，UI 才有数据源。
 * ═══════════════════════════════════════════════════════════════════════════
 */
import z from '@deepseek-ai/schemastery';

export const Config = z.object({
  // ── A 类：dailyRun 实际读取 ──────────────────────────────────────────
  enabled: z.boolean().default(true).description('总开关：关掉后自治调度整体停用（不影响 QQ 通道）'),

  autoUpgrade: z.boolean().default(false)
    .description('自动升级 qqbot 插件（仅 patch 级会自动执行，minor/major 只报告）'),

  profileDir: z.string().default('')
    .description('profile 目录（pnpm add 的执行目录）；留空 = 自动探测 DSH_HOME/profiles/<当前 profile>'),

  repoRoot: z.string().default('')
    .description('仓库根目录；升级后用它同步各仓库里的版本声明'),

  extensionPackPath: z.string().default('')
    .description('bnn-custom 扩展包路径（群聊理解任务所在）；留空 = 跳过群聊理解'),

  dataRoot: z.string().default('')
    .description('QQ 数据根目录；传给群聊理解任务'),

  dryRun: z.boolean().default(true)
    .description('升级只演练不执行（默认开启 = 安全）'),

  notes: z.string().default('')
    .description('写进日报的备注'),

  // ── B 类：safeRestart 参数提升 ───────────────────────────────────────
  backupDir: z.string().default('')
    .description('重启前的 tar cf 备份目录；留空 = 不备份（不建议）'),

  stateDir: z.string().default('')
    .description('重启意图文件 restart-intent.json 的存放目录（guard.sh 靠它判断该不该恢复）'),

  // ── 守护进程（新增能力，见 §10.2）─────────────────────────────────────
  guardEnabled: z.boolean().default(false)
    .description('⚠️ 暂未实现（需 root + 常驻进程）：当前只对 guard.sh 做 pgrep 探活，不会拉起。改它没有效果。'),

  // ── 自检级别（2026-12-01 新增）─────────────────────────────────────
  selfcheckLevel: z.union([z.const('quick'), z.const('full')]).default('quick')
    .description('每日自检级别：quick=preflight+release（约7秒，默认）；full=含139个mock（约116秒，每周/发布前用）'),

  dailyAt: z.string().default('05:30')
    .description('每日任务计划时刻（本地时区 HH:MM）'),

  // ── 自主性（2026-12-01 新增）─────────────────────────────────────────
  autonomyEnabled: z.boolean().default(true)
    .description('是否产出自主建议（写到 {dataRoot}/.qqbot-extensions/data/autonomy-inbox/，由扩展包 hooks/autonomy-inbox.mjs 消费并唤醒）'),
});

/**
 * 解析配置（补默认值，容错非法输入）。
 *
 * @param {object|undefined} raw
 * @returns {object}
 */
export function resolveConfig(raw) {
  const defaults = {
    enabled: true,
    autoUpgrade: false,
    profileDir: '',
    repoRoot: '',
    extensionPackPath: '',
    dataRoot: '',
    dryRun: true,
    notes: '',
    backupDir: '',
    stateDir: '',
    guardEnabled: false,
    selfcheckLevel: 'quick',
    dailyAt: '05:30',
    autonomyEnabled: true,
  };
  if (!raw || typeof raw !== 'object') return defaults;
  const out = { ...defaults };
  for (const k of Object.keys(defaults)) {
    if (raw[k] !== undefined && raw[k] !== null) out[k] = raw[k];
  }
  // 类型兜底
  for (const k of ['enabled','autoUpgrade','dryRun','guardEnabled','autonomyEnabled']) {
    if (typeof out[k] !== 'boolean') out[k] = defaults[k];
  }
  for (const k of ['profileDir','repoRoot','extensionPackPath','dataRoot','notes','backupDir','stateDir']) {
    out[k] = String(out[k] ?? '').trim();
  }
  return out;
}

export default { Config, resolveConfig };

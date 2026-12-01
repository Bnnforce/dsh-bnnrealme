/**
 * 自治状态 — 查看自治调度器状态
 */
import { dailyRun } from '../lib/index.js';
import { checkUpstream } from '../lib/upstream.mjs';

export default {
  name: ['自治状态', 'autopilot-status'],
  description: '查看自治调度器状态（自检 + 上游）',

  async handler() {
    const upstream = await checkUpstream();
    const lines = ['## 自治状态', ''];
    if (upstream.error) {
      lines.push(`- 上游检查：失败（${upstream.error}）`);
    } else {
      lines.push(`- qqbot 版本：${upstream.current} → 最新 ${upstream.latest}`);
      lines.push(`- 决策：${upstream.decision?.action}（${upstream.decision?.level}）`);
    }
    lines.push('');
    lines.push('运行 `/自治日报` 看完整日报，`/自治回滚` 回滚。');
    return lines.join('\n');
  },
};

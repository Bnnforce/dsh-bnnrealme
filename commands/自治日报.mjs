/**
 * 自治日报 — 生成并查看当天的自治日报
 */
import { dailyRun } from '../lib/index.js';

export default {
  name: ['自治日报', 'autopilot-report'],
  description: '生成并查看当天的自治日报',

  async handler() {
    const r = await dailyRun();
    const lines = ['## 自治日报已生成', ''];
    if (r.selfcheck?.ok) lines.push('- 自检：✅ 全部通过');
    else lines.push(`- 自检：${r.selfcheck?.summary || '有失败'}`);
    if (r.upstream?.error) lines.push(`- 上游：检查失败（${r.upstream.error}）`);
    else if (r.upstream?.decision) lines.push(`- 上游：${r.upstream.current} → ${r.upstream.latest}，决策 ${r.upstream.decision.action}`);
    if (r.report?.ok) lines.push(`- 文件：${r.report.path}`);
    else lines.push(`- 写文件失败：${r.report?.error || '未知'}`);
    return lines.join('\n');
  },
};

/**
 * 自治回滚 — 恢复到最近一次备份
 *
 * ⚠️ 回滚是危险操作，这里只给入口，实际恢复由 guard.sh 的恢复逻辑执行。
 * 命令会列出可用备份，提示用户手动确认。
 */
import { readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { botRoot } from '../lib/paths.mjs';

/** 备份根目录。 */
const BACKUP_ROOT = () => join(botRoot(), '..', '.backup');

export default {
  name: ['自治回滚', 'autopilot-rollback'],
  description: '列出可用备份（恢复需手动确认）',

  async handler() {
    const root = BACKUP_ROOT();
    const lines = ['## 可用备份', ''];
    try {
      if (!existsSync(root)) {
        lines.push('- 无备份目录');
        return lines.join('\n');
      }
      const dirs = readdirSync(root).filter((d) => {
        try { return statSync(join(root, d)).isDirectory(); } catch { return false; }
      }).sort().reverse();
      if (!dirs.length) {
        lines.push('- 无备份');
      } else {
        for (const d of dirs.slice(0, 10)) {
          lines.push(`- ${d}`);
        }
        lines.push('');
        lines.push('恢复方法：');
        lines.push(`bash ${join(root, dirs[0], 'RESTORE.sh')}`);
      }
    } catch (e) {
      lines.push(`- 读取失败：${e instanceof Error ? e.message : String(e)}`);
    }
    return lines.join('\n');
  },
};

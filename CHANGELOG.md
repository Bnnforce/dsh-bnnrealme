# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)。

## [0.6.0] - 2026-12-02

### Fixed — 设置页「读不到配置：缺少有效令牌」（与 dsh-bnnbotbox 同一个 bug）

**症状**：设置 → BnnBot 自治调度器显示「读不到配置：缺少有效令牌」，
**刷新页面才好**。触发条件：**引擎重启之后**。

**根因（两个叠加）**：

1. **口令不落盘**：`settingsToken()` 只存 `globalThis` 的 Symbol。
   引擎重启 = 新进程 = 新口令，而设置页是浏览器里已经加载好的页面，拿的还是旧口令。
2. **客户端只在口令为空时才握手**：`token()` 优先返回 `window.__DSH_BNNREALME_TOKEN__`，
   只要它有值（哪怕是过期的）就永远不握手。403 后只清 `handshaken`（本来就是空），
   `window` 旧值还在 ⇒ 一直用过期口令重试。

**修法（三层）**：

1. **口令落盘** → `{DSH_HOME}/data/dsh-bnnrealme/state/settings-token.txt`（0600）。
   同一 DSH_HOME 下永远同一个口令，引擎重启不再轮换。
2. **客户端以握手值为准**：`token()` 改成握手值优先，`window` 全局只当首屏快速路径。
3. **403 自动自愈**：`request()` 收到 403 就强制重新握手、换新口令**重试一次**。

**验证**：`node -e` 模拟重启 —— 清掉 globalThis Symbol 后口令不变；真机 curl 端到端 200。

## [0.3.2] - 2026-11-29

### 新增 DSH 设置面板 + Config schema

- 详见仓库提交记录


## [0.1.0] - 2026-11-27

### Added

- 初始版本：自治调度器骨架
- 每日自检（跑三个脚本，解析退出码）
- 上游升级检查（patch 级自动升，minor/major 只报告）
- 日报生成
- 守护脚本 guard.sh（setsid 独立运行）
- 三个命令：自治状态 / 自治日报 / 自治回滚

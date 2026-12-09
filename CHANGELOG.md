# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)。

## [0.9.1] - 2026-12-09

### 归档说明

本插件已归档，功能迁移到 [dsh-bnnbotbox](https://github.com/Bnnforce/dsh-bnnbotbox) 3.20.0 的 `lib/autopilot/`。

### 为什么归档

盘查后发现核心能力（自主编排 / 方向卡 / 自主造物）**实测零产出**：

| 能力 | 执行次数 | 实际产出 |
|---|---|---|
| 自主造物 | 184 次 | 0（55 次 no-route、48 次 no-plan） |
| 自主维护 | 58 次 | 0（只报 healthy:true） |
| 自主编排 | — | 12-05 后无产出 |

同时真正在工作的部分（日报 / 自检 / 上游检查 / 安全重启）不需要单独一个插件。

### 迁走的模块

report / selfcheck / upstream / repo-sync / restart / schedule / paths
→ `dsh-bnnbotbox/lib/autopilot/`

**没迁**：autonomy.mjs（自主编排，实测无产出，直接删）

### 行为变化

**只查不升**：旧实现 autoUpgrade=true 会自动执行升级；
迁移后只写进日报，由主人决定。

---

## [0.9.0] - 2026-12-07

### 修复 — 路径推导：优先分区布局，堵住旧路径自我强化

**症状**：`/sdcard/DSH/Bot`（旧路径）删了无数次还会自己回来。

**根因**（一条自我强化的循环）：

```
① workspaceRoot() 的「③ 常见位置」只查 {ws}/Bot
② 工作区重构后 Bot 在 {ws}/01-运行时/Bot ⇒ ③ 恒失败
③ 落到 ④ 回退 '/sdcard/DSH'
④ botRoot() 返回 /sdcard/DSH/Bot（旧路径）
⑤ 日报写进去 ⇒ 旧路径被创建
⑥ 下次探测时 {ws}/Bot 碰巧存在 ⇒ ③ 成功 ⇒ 返回旧布局
```

**每一步都「看起来正常」，合起来就是删不掉的幽灵目录。**

**修复**：

- `workspaceRoot()` 的 ③ 段先查 `{ws}/01-运行时/Bot/dshqqbot`，再查 `{ws}/Bot/dshqqbot`
- `botRoot()` 做一次归一：`workspaceRoot()/Bot` 不存在但 `/01-运行时/Bot` 存在时用后者

### 文档

- 补齐开源上架门面（LICENSE / PRIVACY / SECURITY / THIRD-PARTY / CONTRIBUTING）
- 补齐开发规范文档

---

## [0.8.0] - 2026-12-03

### Added — L1 功能总开关（按《插件开关规范》实现）

`enabled: false` 现在的语义是**停掉一切业务**，只保留设置面板。

### 关闭时做的三件事

1. **摘除任务中心执行器** —— 从 registry 删掉 `bnnrealme-daily`。
   只「不注册」是不够的：`tasks.json` 里的配置还在 ⇒ 每 tick 判定到期 ⇒ 写 `unknown-run` 日志。
2. **停掉自带定时器** —— `clearInterval(__fallbackTimer)` 并复位 `__mounted`，
   让下次打开时能重新挂（热重载场景下定时器可能已启动）。
3. **设置面板保留** —— 关掉后仍可打开面板重新启用（0.7.0 修的死锁不能回退）。

### 验证

新增 `test/r4-master-switch.mjs`（5 条断言）：
- `apply` 返回 `undefined`
- 每日任务执行器已摘除
- `enabled=false` 时仍然走 `inject`（面板挂载路径）

### 相关

- 规范文档：`Bot/文档/开发手册/插件开关规范.md`
## [0.7.0] - 2026-12-03

### Fixed — 关掉总开关后设置面板 404（真 bug，死锁）

**症状**：设置 → BnnBot 自治调度器 显示「读不到配置：HTTP 404（响应不是 JSON）」。
**触发**：主人自己把 `enabled` 关掉之后。

**根因**：`lib/index.js` 里第一行就是

```js
if (!cfg.enabled) return undefined;   // ← 提前退出
installSettingsRoute(...);            // ← 永远执行不到
```

于是形成死锁：关掉功能 ⇒ 面板端点没注册 ⇒ 404 ⇒ **没法在 UI 里再打开它**。

代码注释里其实记过一次同类事故（`return ctx` 导致插件加载失败 ⇒ 端点 404、面板不出现），
那次修的是返回值，但 `enabled` 的提前 return 又造成了同一个症状。

**修法**：**设置面板无条件挂载**，`enabled` 只挡下面的调度/自检/升级逻辑。
语义上 `enabled` 是「业务功能开关」，不是「插件存在与否」。
（对比 bnnbotbox：它的 installSettingsRoute 在 enabled 判断之前，所以从没出过这问题。）

### 验证

- 关掉 enabled → 面板仍可打开 → 能重新启用 ✅
- 端点 handshake 从 404 恢复 200 ✅
- 14 个设置项逐字段写测试全部通过 ✅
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